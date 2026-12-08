/**
 * 1-to-1 Property Tests for Privacy, Redaction, Security, Host Allowlist, Serve, Fix & Host Routes.
 * Covers BUG-030 .. BUG-036 <-> PROP-030 .. PROP-036.
 */

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import {
  assertOutcomeLine,
  evaluateAdmission,
  MAX_OUTCOME_BYTES,
  redactEnv,
  redactPath,
  redactVerdict,
  sanitizeOutcome,
  scrubCardText,
  verdictFromAdmission,
  type EnvFingerprint,
} from '@dsh-triage/core'
import { buildProbePlan } from '@dsh-triage/probe'
import { allowedHosts, judgeHost } from '../../packages/plugin/dist/host-allow.js'
import { CLIENT_MARKER_HEADER, CLIENT_MARKER_VALUE, auditRequestVerdict } from '../../packages/plugin/dist/host-audit-route.js'
import { readWebServer, resolveProfileFromBaseUrl } from '../../packages/plugin/dist/host.js'
import { applyExemptionFixes, planFixes, safeStamp, undoFix } from '../../packages/plugin/dist/fix.js'
import { AUDIT_REUSE_MS, resolveArtifact, summarizeArtifact } from '../../packages/plugin/dist/serve.js'
import { forAll, genHomePath, genValidOutcomeCandidate } from './harness.ts'

const STAMP = '2026-12-07T00:00:00.000Z'

test('PROP-030 (BUG-030): redactEnv & redactVerdict scrub profileDir, kernelRoots, inferredRoots, kernelProbe.path, evidence[].source, and drop kernelManifests', () => {
  forAll(
    4030,
    100,
    genHomePath(),
    ({ root, path, user }) => {
      const env: EnvFingerprint = {
        dsh: '0.2.2-rc.1',
        node: '24.15.0',
        platform: 'win32',
        arch: 'x64',
        profile: 'desktop',
        profileDir: path,
        bundles: [],
        installed: [],
        kernelRoots: [`${root}\\app\\node_modules`],
        inferredRoots: [{ root: `${root}\\shared\\node_modules`, provenance: 'shared' }],
        kernelProbe: {
          state: 'read',
          path: `${root}\\app.asar`,
          detail: null,
          runtimeJsonVersion: null,
          disagrees: false,
        },
        kernelManifests: new Map([['@deepseek-ai/dsh', { version: '0.2.2-rc.1' }]]),
      }
      const rEnv = redactEnv(env, [root])
      assert.equal('kernelManifests' in rEnv && rEnv.kernelManifests !== undefined, false)
      const jsonEnv = JSON.stringify(rEnv)
      assert.equal(jsonEnv.includes(user), false, `user "${user}" leaked into redacted env`)

      const v = verdictFromAdmission({
        subject: { name: 'p', version: '1.0.0', kind: 'plugin' },
        env,
        admission: evaluateAdmission({ engines: { dsh: '0.2.2-rc.1' } }, '0.2.2-rc.1'),
        generatedAt: STAMP,
      })
      const rv = redactVerdict(v, [root])
      assert.equal(JSON.stringify(rv).includes(user), false)
      assert.equal(redactPath(redactPath(path, [root]), [root]), redactPath(path, [root]))
    },
    'PROP-030',
  )
})

test('PROP-031 (BUG-031): buildProbePlan slugifies basename-only (never flattening C-Users-<user>) and scrubCardText strips home shapes', () => {
  forAll(
    4031,
    80,
    genHomePath(),
    ({ root, path, user }) => {
      const candidatePath = `${path}\\my-plugin`
      const planRes = buildProbePlan({
        candidate: candidatePath,
        realDshHome: `${root}\\.dsh`,
        workRoot: process.platform === 'win32' ? 'C:\\dsht-sandbox-root' : '/tmp/dsht-sandbox-root',
      })
      assert.equal(planRes.ok, true)
      if (!planRes.ok) return
      assert.equal(basename(planRes.value.sandboxHome).toLowerCase().includes(user.toLowerCase()), false)
      assert.equal(/c-users-/i.test(planRes.value.sandboxHome), false)

      const scrubbed = scrubCardText(`profile at ${path} and ${root}`, [root])
      assert.equal(scrubbed.includes(user), false)
    },
    'PROP-031',
  )
})

test('PROP-032 (BUG-032): sanitizeOutcome & assertOutcomeLine enforce PII whitelist, ascending arrays, +build ban, and byte cap', () => {
  forAll(
    4032,
    120,
    genValidOutcomeCandidate(),
    (candidate) => {
      const okRes = sanitizeOutcome(candidate)
      assert.equal(okRes.ok, true)
      if (!okRes.ok) return
      const line = JSON.stringify(okRes.record)
      assert.ok(Buffer.byteLength(line, 'utf8') <= MAX_OUTCOME_BYTES)
      assert.equal(assertOutcomeLine(line).ok, true)

      // 1. Unknown key -> unknown-field
      const withExtra = sanitizeOutcome({ ...candidate, extra_secret: 'abc' })
      assert.equal(withExtra.ok, false)
      if (!withExtra.ok) assert.equal(withExtra.reason, 'unknown-field')

      // 2. +build metadata -> value-shape
      const withBuild = sanitizeOutcome({ ...candidate, version: '1.0.0+secret.host' })
      assert.equal(withBuild.ok, false)

      // 3. Forbidden path / token in package or reason -> rejected
      const withPath = sanitizeOutcome({ ...candidate, package: 'C:\\Users\\alice\\pkg' })
      assert.equal(withPath.ok, false)

      // 4. Probe payload on source='check' -> rejected
      const badProbe = sanitizeOutcome({
        ...candidate,
        source: 'check',
        probe: { total_ms_bucket: 'lt5s', boot_ms_bucket: null },
      })
      assert.equal(badProbe.ok, false)

      // 5. Unsorted reason_message_ids -> rejected
      const unsorted = sanitizeOutcome({
        ...candidate,
        reason_message_ids: ['runtime.fiber-failed', 'admission.admitted'],
      })
      assert.equal(unsorted.ok, false)
    },
    'PROP-032',
  )
})

test('PROP-033 (BUG-033): judgeHost accepts loopback & port-80 omitted host, rejects evil subdomains & wrong ports', () => {
  forAll(
    4033,
    100,
    {
      generate: (rng) => ({
        port: rng.pick([80, 3000, 51701, 62000]),
        boundHost: rng.pick(['127.0.0.1', '0.0.0.0', '::1', '::']),
        allowHosts: rng.bool(0.5) ? ['panel.local', 'proxy.internal:8080'] : [],
      }),
    },
    ({ port, boundHost, allowHosts }) => {
      assert.equal(judgeHost({ host: `127.0.0.1:${port}`, boundHost, port, allowHosts }).ok, true)
      assert.equal(judgeHost({ host: `localhost:${port}`, boundHost, port, allowHosts }).ok, true)
      assert.equal(judgeHost({ host: `[::1]:${port}`, boundHost, port, allowHosts }).ok, true)
      assert.equal(judgeHost({ host: 'localhost', boundHost, port, allowHosts }).ok, port === 80)
      assert.equal(judgeHost({ host: `127.0.0.1.evil.com:${port}`, boundHost, port, allowHosts }).ok, false)
      assert.equal(judgeHost({ host: undefined, boundHost, port, allowHosts }).ok, false)
      const list = allowedHosts({ boundHost, port, allowHosts })
      assert.equal(list.some((h) => h.startsWith('0.0.0.0:') || h.startsWith('[::]:')), false)
    },
    'PROP-033',
  )
})

test('PROP-034 (BUG-034): serve enforces AUDIT_REUSE_MS=1000, >2MB cap, path containment, and conclusion normalization', () => {
  assert.equal(AUDIT_REUSE_MS, 1000)
  const dir = mkdtempSync(join(tmpdir(), 'dsht-prop-serve-'))
  try {
    writeFileSync(join(dir, 'ok-flag.json'), JSON.stringify({ passed: true, generated_at: STAMP }))
    writeFileSync(join(dir, 'gate-flag.json'), JSON.stringify({ ok: false, generated_at: STAMP }))
    writeFileSync(join(dir, 'big.json'), Buffer.alloc(2 * 1024 * 1024 + 10, ' '))

    assert.equal(summarizeArtifact(dir, 'ok-flag.json').conclusion, 'passed')
    assert.equal(summarizeArtifact(dir, 'gate-flag.json').conclusion, 'failed')
    assert.equal(summarizeArtifact(dir, 'big.json').conclusion, null)

    assert.equal(resolveArtifact(dir, 'big.json'), null)
    assert.equal(resolveArtifact(dir, '../escape.json'), null)
    assert.ok(resolveArtifact(dir, 'ok-flag.json') !== null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('PROP-035 (BUG-035): fix safeStamp strips colons, same-second double apply keeps original backup for undoFix', () => {
  assert.equal(safeStamp(STAMP).includes(':'), false)

  const root = mkdtempSync(join(tmpdir(), 'dsht-prop-fix-'))
  try {
    const profileDir = join(root, 'profiles', 'web')
    mkdirSync(profileDir, { recursive: true })
    const compatPath = join(profileDir, 'compatibility.json')
    const initial = JSON.stringify({ 'existing-pkg@1.0.0': ['0.2.1-rc.4'] }, null, 2) + '\n'
    writeFileSync(compatPath, initial, 'utf8')

    const makePlan = (pkg: string) => ({
      profileDir,
      runtime: '0.2.2-rc.1',
      exemptionSupport: true,
      applicable: 1,
      items: [
        {
          id: pkg,
          action: 'exemption' as const,
          status: 'ready' as const,
          detail: 'ready',
          packageVersion: `${pkg}@1.0.0`,
          command: null,
        },
      ],
    })

    const run1 = applyExemptionFixes(makePlan('pkg-one'), { stamp: STAMP, dryRun: false })
    const run2 = applyExemptionFixes(makePlan('pkg-two'), { stamp: STAMP, dryRun: false })
    assert.notEqual(run1.journal, run2.journal)

    undoFix(run2.journal)
    undoFix(run1.journal)
    assert.equal(readFileSync(compatPath, 'utf8'), initial)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('PROP-036 (BUG-036): host reads ctx.webServer property-first, resolves directory/file baseUrl, and honours settings-tab marker only when standard headers absent', () => {
  // Property-first readWebServer
  const fakeSrv = { register: () => () => {} }
  assert.equal(readWebServer({ webServer: fakeSrv, get: () => undefined }), fakeSrv)
  assert.equal(readWebServer({ get: (k) => (k === 'webServer' ? fakeSrv : undefined) }), fakeSrv)

  // Directory vs file baseUrl
  const profileBase = join(tmpdir(), 'dsh-home', 'profiles', 'web')
  const dirUrl = pathToFileURL(`${profileBase}/`)
  const fileUrl = pathToFileURL(join(profileBase, 'cordis.yml'))
  assert.deepEqual(resolveProfileFromBaseUrl(dirUrl), resolveProfileFromBaseUrl(fileUrl))
  assert.equal(resolveProfileFromBaseUrl(dirUrl)?.profile, 'web')

  // Desktop bridge marker vs standard headers
  assert.equal(
    auditRequestVerdict({
      method: 'GET',
      origin: undefined,
      secFetchSite: undefined,
      host: undefined,
      clientMarker: CLIENT_MARKER_VALUE,
    }).ok,
    true,
  )
  assert.equal(
    auditRequestVerdict({
      method: 'GET',
      origin: 'https://evil.example',
      secFetchSite: undefined,
      host: '127.0.0.1:51701',
      clientMarker: CLIENT_MARKER_VALUE,
    }).ok,
    false,
  )
  assert.equal(
    auditRequestVerdict({
      method: 'GET',
      origin: undefined,
      secFetchSite: 'cross-site',
      host: '127.0.0.1:51701',
      clientMarker: CLIENT_MARKER_VALUE,
    }).ok,
    false,
  )
  assert.equal(CLIENT_MARKER_HEADER, 'x-dsh-triage-client')
})
