/**
 * Implicit Invariants Property Checks (`INV-01`..`INV-18`).
 *
 * Phase 2:
 * - All 18 invariants execute strict passing property assertions (`assert.*`) with zero counterexample hedges.
 */

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  CONCLUSION_VALUES,
  asarReadFile,
  catalogFor,
  compareInventory,
  conclusionRank,
  evaluateAdmission,
  extractEntryClaims,
  findEntryIdCollisions,
  format,
  isExactExemptionVersion,
  isExempted,
  judgeUpgradeImpact,
  mergeVerdicts,
  parseAsarArchive,
  parseInventorySnapshot,
  parsePatchYaml,
  redactEnv,
  redactPath,
  redactVerdict,
  resolveDistTagTarget,
  sanitizeOutcome,
  verdictFromAdmission,
  verdictsFromCollisions,
  verdictsFromDuplicateCopies,
  verdictsFromInventory,
  verdictsFromRowAdmission,
  type EnvFingerprint,
  type Verdict,
} from '@dsh-triage/core'
import { buildProbePlan, judgeProbe, probeVerdict, validateProbePlan, type ProbeRun } from '@dsh-triage/probe'
import { dshSoEvidence, npmEvidence, parsePackument, projectInstallVerification } from '@dsh-triage/signals'
import { allowedHosts, judgeHost } from '../../packages/plugin/dist/host-allow.js'
import { declarerDirOf, resolveRows } from '../../packages/plugin/dist/load.js'
import { buildAsarBuffer, forAll, genManifest, genSemver, genValidOutcomeCandidate } from './harness.ts'

const STAMP = '2026-12-07T00:00:00.000Z'

const baseEnv = (dsh: string | null = '0.2.1-rc.4'): EnvFingerprint => ({
  dsh,
  node: '24.15.0',
  platform: 'win32',
  arch: 'x64',
  profile: 'web',
  profileDir: 'C:/Users/test/.dsh/profiles/web',
  bundles: [],
  installed: dsh === null ? [] : [{ name: '@deepseek-ai/dsh', version: dsh }],
})

function assertVerdictShape(v: Verdict): void {
  assert.ok((CONCLUSION_VALUES as readonly string[]).includes(v.conclusion))
  assert.ok(v.evidence.length >= 1, 'evidence must be non-empty')
  for (const e of v.evidence) {
    assert.ok(e.tier.length > 0 && e.source.length > 0 && e.method.length > 0 && e.at.length > 0)
  }
  if (v.conclusion === 'blocked' || v.conclusion === 'risky') {
    assert.ok(v.remediation.length >= 1, `${v.conclusion} must have remediation`)
  }
  if (v.conclusion === 'unknown') {
    assert.ok(v.missingEvidence.length >= 1, 'unknown must have missingEvidence')
  }
  const en = catalogFor('en')
  const zh = catalogFor('zh')
  for (const r of v.reasons) {
    assert.ok(r.messageId in en.messages, `missing EN key ${r.messageId}`)
    assert.ok(r.messageId in zh.messages, `missing ZH key ${r.messageId}`)
    assert.equal(/\{\w+\}/.test(format(en.messages[r.messageId] ?? '', r.params)), false)
    assert.equal(/\{\w+\}/.test(format(zh.messages[r.messageId] ?? '', r.params)), false)
  }
  for (const rem of v.remediation) {
    if (rem.messageId !== undefined) {
      assert.ok(rem.messageId in en.messages, `missing EN remediation key ${rem.messageId}`)
      assert.ok(rem.messageId in zh.messages, `missing ZH remediation key ${rem.messageId}`)
      assert.equal(/\{\w+\}/.test(format(en.messages[rem.messageId] ?? '', rem.params)), false)
      assert.equal(/\{\w+\}/.test(format(zh.messages[rem.messageId] ?? '', rem.params)), false)
    }
  }
}

test('INV-01: Admission Totality & Exception Freedom (including null-prototype and symbol values)', () => {
  forAll(
    6001,
    300,
    {
      generate: (rng) => ({
        manifest: genManifest().generate(rng),
        runtime: rng.pick([null, '', '   ', 'invalid', '0.2.1-rc.4', genSemver(true).generate(rng)]),
      }),
    },
    ({ manifest, runtime }) => {
      const res = evaluateAdmission(manifest, runtime)
      assert.ok(['admitted', 'denied', 'unconstrained', 'indeterminate'].includes(res.status))
    },
    'INV-01',
  )

  const nullProto = Object.create(null) as Record<string, unknown>
  const nullRes = evaluateAdmission({ peerDependencies: { '@deepseek-ai/dsh': nullProto } }, '0.2.1-rc.4')
  assert.equal(nullRes.status, 'denied')
  assert.equal(nullRes.unmet[0]?.failure, 'malformed-manifest')

  const symRes = evaluateAdmission({ peerDependencies: { '@deepseek-ai/dsh': Symbol('x') } }, '0.2.1-rc.4')
  assert.equal(symRes.status, 'denied')
  assert.equal(symRes.unmet[0]?.failure, 'malformed-manifest')
})

test('INV-02: Admission Precedence & Monotonicity', () => {
  forAll(
    6002,
    200,
    {
      generate: (rng) => ({
        manifest: genManifest().generate(rng),
        runtime: rng.bool(0.1) ? null : genSemver(true).generate(rng),
      }),
    },
    ({ manifest, runtime }) => {
      const res = evaluateAdmission(manifest, runtime)
      assert.equal(res.unmet.length === 0, res.status !== 'denied')
      if (
        runtime !== null &&
        runtime.trim() !== '' &&
        manifest !== null &&
        typeof manifest === 'object' &&
        !Array.isArray(manifest)
      ) {
        const eng = (manifest as { engines?: unknown }).engines
        if (eng !== null && typeof eng === 'object' && (eng as { dsh?: unknown }).dsh !== undefined) {
          assert.equal(res.mode, 'engines')
          // Replacing peerDependencies cannot change outcome when engines.dsh is present
          const cloned = { ...(manifest as Record<string, unknown>), peerDependencies: { '@deepseek-ai/dsh': '99.99.99' } }
          assert.deepEqual(evaluateAdmission(cloned, runtime), res)
        }
      }
    },
    'INV-02',
  )
})

test('INV-03: Verdict Contract Completeness', () => {
  // Core admission, collision, duplicate, and inventory verdicts satisfy contract shape
  forAll(
    6003,
    150,
    {
      generate: (rng) => ({
        manifest: genManifest().generate(rng),
        runtime: rng.bool(0.15) ? null : genSemver(true).generate(rng),
      }),
    },
    ({ manifest, runtime }) => {
      const v = verdictFromAdmission({
        subject: { name: 'p', version: '1.0.0', kind: 'plugin' },
        env: baseEnv(runtime),
        admission: evaluateAdmission(manifest, runtime),
        manifest,
        generatedAt: STAMP,
      })
      assertVerdictShape(v)
    },
    'INV-03-core',
  )

  for (const v of verdictsFromCollisions({
    env: baseEnv(),
    collisions: [{ id: 'c1', kind: 'conflicting-definitions', owners: ['a', 'b'], count: 2, names: ['x', 'y'] }],
    generatedAt: STAMP,
  })) {
    assertVerdictShape(v)
  }

  for (const v of verdictsFromDuplicateCopies({
    env: baseEnv(),
    duplicates: [
      {
        name: '@deepseek-ai/dsh-tools',
        kind: 'different-versions',
        surface: true,
        copies: [
          { path: 'a', version: '0.2.1', scope: 'profile' },
          { path: 'b', version: '0.2.2', scope: 'shared' },
        ],
      },
    ],
    generatedAt: STAMP,
  })) {
    assertVerdictShape(v)
  }

  // Unverifiable row emits missing.cross-runtime-manifest present in catalog and satisfies full verdict contract
  const unv = verdictsFromRowAdmission({
    env: baseEnv('0.2.2-rc.1'),
    rows: [{ rowId: 'r1', module: '@deepseek-ai/dsh-x', source: 'patch:profile', manifest: null, version: null, unverifiable: true }],
    generatedAt: STAMP,
  })[0]
  assert.ok(unv !== undefined)
  assert.equal(unv.missingEvidence[0], 'missing.cross-runtime-manifest')
  assertVerdictShape(unv)

  // Probe: runtimeStep failed -> blocked with non-empty remediation[]
  const baseProbeRun: ProbeRun = {
    candidate: { spec: 'p@1.0.0', package: 'p' },
    dshMain: '/dsh',
    sandboxHome: '/tmp/sbx',
    profileOrigin: 'template',
    profileSourceDir: null,
    port: 53100,
    runtimeVersion: null,
    steps: [{ id: 'runtime', status: 'failed', ms: 5, detail: 'missing dsh', exitCode: 1 }],
    timings: { installMs: null, bootToSampleMs: null, bootToFinalSampleMs: null, httpMs: null, renderMs: null, cleanupMs: 0, bootSegments: null },
    sample: null,
    sampleReplacement: null,
    http: null,
    readiness: null,
    render: null,
    renderSkipped: null,
    cleanup: { removed: true, portClosed: true, detail: 'ok' },
    installDiagnosis: null,
    profileCopy: null,
    abortedAt: 'runtime',
    firstLine: null,
    errorTail: null,
    startupFailed: false,
    bindFailedPorts: [],
    urlPrinted: false,
    installAuthUsed: null,
    installIgnoredPackages: [],
    installBuildRefusedProfileOnly: false,
    nodeLayout: null,
    candidateRegistered: null,
    bootSetupError: null,
    bootScratchCleanupError: null,
  }
  const jBlocked = judgeProbe({ run: baseProbeRun, at: STAMP })
  assert.equal(jBlocked.conclusion, 'blocked')
  assert.ok(jBlocked.remediation.length >= 1)
  assertVerdictShape(probeVerdict({ run: baseProbeRun, judgement: jBlocked, env: baseEnv('0.2.1-rc.4'), at: STAMP }))

  // Probe: cleanup incomplete -> risky with non-empty remediation[]
  const cleanupRun: ProbeRun = {
    ...baseProbeRun,
    runtimeVersion: '0.2.1-rc.4',
    steps: [
      { id: 'runtime', status: 'passed', ms: 5, detail: null, exitCode: 0 },
      { id: 'install', status: 'passed', ms: 10, detail: null, exitCode: 0 },
      { id: 'boot', status: 'passed', ms: 50, detail: null, exitCode: 0 },
      { id: 'http', status: 'passed', ms: 5, detail: null, exitCode: 0 },
      { id: 'cleanup', status: 'failed', ms: 5, detail: 'EBUSY', exitCode: null },
    ],
    sample: {
      transport: 'in-process-projection',
      entries: 1,
      waitMs: 50,
      error: null,
      errorCode: null,
      settled: true,
      attempts: 1,
      applies: 1,
      provisional: false,
      candidateRows: [{ entryId: 'r1', moduleName: 'p', phase: 'active' }],
      excluded: [],
    },
    http: { status: 200, detail: 'ok' },
    cleanup: { removed: false, portClosed: true, detail: 'EBUSY' },
    abortedAt: null,
  }
  const jRisky = judgeProbe({ run: cleanupRun, at: STAMP })
  assert.equal(jRisky.conclusion, 'risky')
  assert.ok(jRisky.remediation.length >= 1)
  assertVerdictShape(probeVerdict({ run: cleanupRun, judgement: jRisky, env: baseEnv('0.2.1-rc.4'), at: STAMP }))

  // Probe: render inconclusive -> unknown with missing.render in catalog
  const incRun: ProbeRun = {
    ...cleanupRun,
    cleanup: { removed: true, portClosed: true, detail: 'ok' },
    render: { state: 'inconclusive', detail: 'no browser', ms: 100, signals: null, browserStderr: null, browserExit: null },
  }
  const jInc = judgeProbe({ run: incRun, at: STAMP })
  assert.equal(jInc.conclusion, 'unknown')
  assert.ok(jInc.missingEvidence.includes('missing.render'))
  assertVerdictShape(probeVerdict({ run: incRun, judgement: jInc, env: baseEnv('0.2.1-rc.4'), at: STAMP }))
})

test('INV-04: Merge & Rank Monotonicity', () => {
  const goV = verdictFromAdmission({
    subject: { name: 'p', version: '1.0.0', kind: 'plugin' },
    env: baseEnv('0.2.1-rc.4'),
    admission: evaluateAdmission({ engines: { dsh: '0.2.1-rc.4' } }, '0.2.1-rc.4'),
    generatedAt: STAMP,
  })
  const unkV = verdictFromAdmission({
    subject: { name: 'p', version: '1.0.0', kind: 'plugin' },
    env: baseEnv('0.2.1-rc.4'),
    admission: evaluateAdmission({}, '0.2.1-rc.4'),
    generatedAt: STAMP,
  })
  assert.ok(conclusionRank('unknown') > conclusionRank('go'))
  assert.ok(conclusionRank('risky') > conclusionRank('unknown'))
  assert.ok(conclusionRank('blocked') > conclusionRank('risky'))
  const m1 = mergeVerdicts([goV, unkV])
  const m2 = mergeVerdicts([unkV, goV])
  assert.equal(m1.conclusion, 'unknown')
  assert.equal(m2.conclusion, 'unknown')
  assert.ok(m1.missingEvidence.length >= 1)
})

test('INV-05: Upgrade Partition & Annotation Non-Interference', () => {
  forAll(
    6005,
    100,
    {
      generate: (rng) => ({
        target: genSemver(true).generate(rng),
        bundles: Array.from({ length: rng.int(0, 4) }, (_, i) => ({
          name: `b-${i}`,
          version: '1.0.0',
          manifest: rng.bool(0.2) ? null : genManifest().generate(rng),
        })),
        rows: Array.from({ length: rng.int(0, 4) }, (_, i) => ({
          rowId: `r-${i}`,
          module: `m-${i}`,
          source: 'patch:profile',
          manifest: rng.bool(0.2) ? null : genManifest().generate(rng),
          version: '1.0.0',
        })),
      }),
    },
    ({ target, bundles, rows }) => {
      const res = judgeUpgradeImpact({
        env: baseEnv('0.2.1-rc.4'),
        target,
        bundles,
        rows,
        generatedAt: STAMP,
      })
      assert.equal(res.ok, true)
      if (!res.ok) return
      const { counts, units } = res.impact
      assert.equal(counts.total, units.length)
      assert.equal(counts.bundles + counts.rows, counts.total)
      assert.equal(
        counts.would_be_denied + counts.cannot_tell + counts.improved + counts.likely_fine,
        counts.total,
      )
    },
    'INV-05',
  )
})

test('INV-06: Determinism & ICU Independence', () => {
  // Check runtime determinism under array permutation
  forAll(
    6006,
    60,
    {
      generate: (rng) => {
        const claims = [
          { id: 'a', name: 'pkg-a', disabled: false, group: false, source: 'patch:profile', depth: 0 },
          { id: 'b', name: 'pkg-b', disabled: false, group: false, source: 'patch:home', depth: 0 },
        ]
        return { claims, shuffled: rng.shuffle(claims) }
      },
    },
    ({ claims, shuffled }) => {
      assert.deepEqual(findEntryIdCollisions(claims), findEntryIdCollisions(shuffled))
    },
    'INV-06',
  )

  // Static audit: zero localeCompare calls across packages/*/src
  const hits: string[] = []
  for (const pkg of ['core', 'signals', 'probe', 'plugin']) {
    const dir = join(process.cwd(), 'packages', pkg, 'src')
    for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (f.endsWith('.ts') && readFileSync(join(dir, f), 'utf8').includes('localeCompare')) {
        hits.push(`${pkg}/${f}`)
      }
    }
  }
  assert.deepEqual(hits, [])
})

test('INV-07: ASAR Bounds, 0-Byte Validity & Negative-Offset Fail-Safe', () => {
  const img = buildAsarBuffer([{ path: ['empty.json'], content: Buffer.alloc(0) }])
  const parsed = parseAsarArchive(img)
  assert.equal('code' in parsed, false)
  if ('code' in parsed) return
  const entry = asarReadFile(parsed, ['empty.json'])
  assert.ok(Buffer.isBuffer(entry) && entry.length === 0)

  const malHeader = JSON.stringify({ files: { 'neg.bin': { size: 4, offset: '-10' } } })
  const hBuf = Buffer.from(malHeader, 'utf8')
  const aligned = Math.ceil((16 + hBuf.length) / 4) * 4
  const malImg = Buffer.alloc(aligned + 8)
  malImg.writeUInt32LE(hBuf.length, 12)
  hBuf.copy(malImg, 16)
  const malParsed = parseAsarArchive(malImg)
  assert.equal('code' in malParsed, false)
  if (!('code' in malParsed)) {
    assert.equal(asarReadFile(malParsed, ['neg.bin']), null)
  }
})

test('INV-08: Same-Source Provenance Conservation (archive dir="" never calls realpath(""))', async () => {
  assert.equal(declarerDirOf('bundle:b', [{ name: 'b', dir: '' }]), null)

  const root = mkdtempSync(join(tmpdir(), 'dsht-inv08-'))
  try {
    const profileDir = join(root, 'profiles', 'desktop')
    const staleShared = join(root, 'profiles', 'node_modules', '@deepseek-ai')
    mkdirSync(join(staleShared, 'dsh-tools'), { recursive: true })
    mkdirSync(join(staleShared, 'dsh-absent'), { recursive: true })
    mkdirSync(profileDir, { recursive: true })

    writeFileSync(join(staleShared, 'dsh-tools', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-tools', version: '0.1.0-stale' }))
    writeFileSync(join(staleShared, 'dsh-absent', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-absent', version: '0.1.0-stale' }))

    const env: EnvFingerprint = {
      ...baseEnv('0.2.2-rc.1'),
      profile: 'desktop',
      profileDir,
      dshSource: 'kernel-asar',
      kernelManifests: new Map([['@deepseek-ai/dsh-tools', { name: '@deepseek-ai/dsh-tools', version: '0.2.2-rc.1' }]]),
    }

    const rows = await resolveRows(
      env,
      [
        { rowId: 'r-present', module: '@deepseek-ai/dsh-tools', source: 'bundle:b' },
        { rowId: 'r-absent', module: '@deepseek-ai/dsh-absent', source: 'bundle:b' },
      ],
      { layers: [{ name: 'b', dir: '' }] },
    )

    const present = rows.find((r) => r.rowId === 'r-present')
    assert.equal(present?.version, '0.2.2-rc.1')
    assert.equal(present?.unverifiable, undefined)

    const absent = rows.find((r) => r.rowId === 'r-absent')
    assert.equal(absent?.manifest, null)
    assert.equal(absent?.version, null)
    assert.equal(absent?.unverifiable, true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('INV-09: Redaction Idempotence & Non-Leakage', () => {
  const winPath = 'C:\\Users\\alice\\.dsh\\profiles\\web'
  const posixRoot = 'C:/Users/alice'
  const redacted = redactPath(winPath, [posixRoot])
  assert.equal(redacted, '~\\.dsh\\profiles\\web')
  assert.equal(redacted.includes('alice'), false)

  // Empty roots preserves path untouched
  assert.equal(redactPath('C:\\Users\\alice\\.dsh\\profiles\\p', []), 'C:\\Users\\alice\\.dsh\\profiles\\p')

  // Idempotence and nested field redaction (reasons[].params, evidence[].detail, remediation[].note/command)
  const matched = redactPath(winPath, ['C:\\Users\\alice'])
  assert.equal(redactPath(matched, ['C:\\Users\\alice']), matched)
  const env = baseEnv('0.2.1-rc.4')
  const r1 = redactEnv(env, ['C:/Users/test'])
  const r2 = redactEnv(r1, ['C:/Users/test'])
  assert.deepEqual(r1, r2)

  const vBase = verdictFromAdmission({
    subject: { name: 'p', version: '1.0.0', kind: 'plugin' },
    env: { ...env, profileDir: winPath },
    admission: evaluateAdmission({ engines: { dsh: '99.0.0' } }, '0.2.1-rc.4'),
    generatedAt: STAMP,
  })
  const vLeaky: Verdict = {
    ...vBase,
    reasons: [{ code: 'c', severity: 'warn', messageId: 'admission.row-scope', params: { rows: 'r1', module: 'p', source: winPath } }],
    evidence: [{ id: 'ev1', tier: 'scanned', source: winPath, method: 'scan', at: STAMP, detail: `loaded from ${posixRoot}/.dsh/pkg` }],
    remediation: [{ kind: 'report', note: `inspect ${winPath}`, command: `cd ${posixRoot}` }],
  }
  const rv = redactVerdict(vLeaky, [posixRoot])
  assert.equal(JSON.stringify(rv).includes('alice'), false)
  assert.deepEqual(redactVerdict(rv, [posixRoot]), rv)
})

test('INV-10: Outcome Privacy Whitelist, Calendar-Instant Validity & Zero Network', () => {
  const outcomeSrc = readFileSync(join(process.cwd(), 'packages', 'core', 'src', 'outcome.ts'), 'utf8')
  assert.equal(/node:http|node:https|fetch\(|XMLHttpRequest/.test(outcomeSrc), false)
  forAll(
    6010,
    80,
    genValidOutcomeCandidate(),
    (cand) => {
      assert.equal(sanitizeOutcome(cand).ok, true)
      assert.equal(sanitizeOutcome({ ...cand, secret: 'x' }).ok, false)
      assert.equal(sanitizeOutcome({ ...cand, at: '2026-02-30T12:00:00.000Z' }).ok, false)
    },
    'INV-10',
  )
})

test('INV-11: Sandbox Isolation Safety', () => {
  const realHome = join(tmpdir(), 'dsht-inv11-real')
  const planRes = buildProbePlan({
    candidate: 'dsh-sample@1.0.0',
    realDshHome: realHome,
    workRoot: join(tmpdir(), 'dsht-inv11-sbx'),
  })
  assert.equal(planRes.ok, true)
  if (!planRes.ok) return
  assert.equal(validateProbePlan({ plan: { ...planRes.value, sandboxHome: realHome }, realDshHome: realHome }).ok, false)
  assert.equal(
    validateProbePlan({ plan: { ...planRes.value, sandboxHome: join(realHome, 'sub') }, realDshHome: realHome }).ok,
    false,
  )
})

test('INV-12: Host Header Allowlist Soundness', () => {
  assert.equal(judgeHost({ host: 'evil.com:51701', port: 51701 }).ok, false)
  assert.equal(judgeHost({ host: '127.0.0.1:51701', port: 51701 }).ok, true)
  assert.equal(judgeHost({ host: 'localhost:51701\r\n', port: 51701 }).ok, false)
  assert.equal(judgeHost({ host: ' localhost:51701', port: 51701 }).ok, false)
  assert.equal(judgeHost({ host: 'localhost:51701\0', port: 51701 }).ok, false)
  assert.equal(allowedHosts({ port: 51701, allowHosts: ['evil.local\r\n'] }).includes('evil.local:51701'), false)
})

test('INV-13: Inventory Schema Fail-Loud on unknown fiberPhase', () => {
  const res = parseInventorySnapshot(
    { entries: [{ entryId: 'e1', moduleName: 'm1', enabled: true, fiberPhase: 'bogus-phase' }] },
    { source: '~/s.json', sampledAt: STAMP },
  )
  assert.equal(res.ok, false)
  if (!res.ok) assert.equal(res.error.code, 'inventory-invalid')

  const snapOk = parseInventorySnapshot(
    { entries: [{ entryId: 'e1', moduleName: 'm1', enabled: true, fiberPhase: 'failed' }] },
    { source: '~/s.json', sampledAt: STAMP },
  )
  assert.equal(snapOk.ok, true)
  if (snapOk.ok) {
    assert.equal(verdictsFromInventory({ env: baseEnv(), snapshot: snapOk.value, declared: [], generatedAt: STAMP })[0]?.conclusion, 'blocked')
  }
})

test('INV-14: CLI Exit-Code & Strict Semantics', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsht-inv14-'))
  try {
    const profileDir = join(root, 'profiles', 'web')
    // Empty/unconstrained profile: why exits 0 without --strict, 1 with --strict
    mkdirSync(join(profileDir, 'node_modules', '@deepseek-ai', 'dsh'), { recursive: true })
    writeFileSync(join(profileDir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.1-rc.4' }))
    writeFileSync(join(profileDir, 'package.json'), JSON.stringify({ name: 'web', dsh: { profile: { bundles: [] } } }))
    writeFileSync(join(profileDir, 'cordis.patch.yml'), '- id: row1\n  name: missing-mod\n')

    const cli = join(process.cwd(), 'packages', 'plugin', 'dist', 'cli.js')
    const runCli = (args: string[], profile = 'web'): number => {
      try {
        execFileSync(process.execPath, [cli, ...args, '--dsh-home', root, '--profile', profile], { stdio: 'pipe' })
        return 0
      } catch (err) {
        return (err as { status?: number }).status ?? 1
      }
    }

    assert.equal(runCli(['why']), 0)
    assert.equal(runCli(['why', '--strict']), 1)
    assert.equal(runCli(['unknown-command']), 2)
    assert.equal(runCli(['why'], 'does-not-exist'), 3)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('INV-15: Exemption Exactness (only exact runtime/module/version triples)', () => {
  forAll(
    6015,
    100,
    genSemver(true),
    (ver) => {
      assert.equal(isExactExemptionVersion(ver), true)
      assert.equal(isExactExemptionVersion(`^${ver}`), false)
      assert.equal(isExactExemptionVersion(`~${ver}`), false)
      assert.equal(isExactExemptionVersion(`>=${ver}`), false)
      assert.equal(isExactExemptionVersion('*'), false)
      assert.equal(isExempted({ [`pkg@${ver}`]: [ver] }, 'pkg', ver, ver), true)
      assert.equal(isExempted({ [`pkg@^${ver}`]: [ver] }, 'pkg', ver, ver), false)
    },
    'INV-15',
  )
})

test('INV-16: Bundle Patch & Preset Layer Separation', () => {
  const doc = [
    {
      id: 'preset-row',
      name: '@deepseek-ai/dsh-agent-preset',
      config: { id: 'std', plugins: [{ id: 'hmr', name: 'dsh-hmr' }] },
    },
    { id: 'hmr', name: 'dsh-hmr' },
  ]
  const parsed = parsePatchYaml(JSON.stringify(doc))
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const claims = extractEntryClaims(parsed.value, 'bundle:dsh-web-app/presets/std.yml')
  assert.equal(claims.length, 2)
  assert.equal(findEntryIdCollisions(claims).length, 0)
})

test('INV-17: Signal Tier Discipline (never measured-local from @dsh-triage/signals)', () => {
  const pack = parsePackument(JSON.stringify({ name: 'p', 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} } }))
  assert.equal(pack.ok, true)
  if (pack.ok) assert.notEqual(npmEvidence(pack.value, '1.0.0', STAMP).tier, 'measured-local')
  const v = projectInstallVerification('p', { status: 'passed', level: 'L5' })
  assert.notEqual(dshSoEvidence(v, STAMP).tier, 'measured-local')
})

test('INV-18: Dist-Tag Exactness & Verbatim Non-Normalization', () => {
  forAll(
    6018,
    80,
    genSemver(true),
    (ver) => {
      const okRes = resolveDistTagTarget({ requested: 'latest', distTags: { latest: ver } })
      assert.equal(okRes.ok, true)
      if (okRes.ok) assert.equal(okRes.version, ver)
      assert.equal(resolveDistTagTarget({ requested: 'latest', distTags: { latest: `v${ver}` } }).ok, false)
    },
    'INV-18',
  )
})
