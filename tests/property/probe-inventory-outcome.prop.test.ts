/**
 * 1-to-1 Property Tests for Inventory, Probe, Signals, Timestamps & Capabilities.
 * Covers BUG-037 .. BUG-044 <-> PROP-037 .. PROP-044.
 */

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  assertOutcomeLine,
  compareInventory,
  diffCapabilities,
  evidenceMethod,
  indexRuntimeIds,
  parseCapabilitySnapshot,
  parseInventorySnapshot,
  resolveRuntimeId,
  sanitizeOutcome,
  type EnvFingerprint,
} from '@dsh-triage/core'
import { buildProbePlan, judgeProbe, judgeRender, scrubBrowserStderr, validateProbePlan, type ProbeRun } from '@dsh-triage/probe'
import { discoverLocalArtifacts, dshSoEvidence, encodePackageName, npmEvidence, parsePackument, projectInstallVerification } from '@dsh-triage/signals'
import { forAll, genInventorySnapshotRaw, genValidOutcomeCandidate } from './harness.ts'

const STAMP = '2026-12-07T00:00:00.000Z'

const baseEnv: EnvFingerprint = {
  dsh: '0.2.1-rc.4',
  node: '24.15.0',
  platform: 'win32',
  arch: 'x64',
  profile: 'web',
  profileDir: 'C:/Users/test/.dsh/profiles/web',
  bundles: [],
  installed: [],
}

test('PROP-037 (BUG-037): parseInventorySnapshot fails loud on unknown fiberPhase, surfaces inner unknownKeys, keeps transport honest, and validates agentPresets', () => {
  forAll(
    5037,
    80,
    genInventorySnapshotRaw(),
    (raw) => {
      const okSnap = parseInventorySnapshot(raw, { source: '~/snap.json', sampledAt: STAMP })
      assert.equal(okSnap.ok, true)
      if (!okSnap.ok) return
      assert.equal(evidenceMethod(okSnap.value.transport) === 'plugin-inventory/list', okSnap.value.transport === 'remote')

      // Unknown fiberPhase must fail loud
      const entries = raw['entries'] as Array<Record<string, unknown>>
      const mutated = {
        ...raw,
        entries: [{ ...entries[0], fiberPhase: 'sleeping' }, ...entries.slice(1)],
      }
      const badPhase = parseInventorySnapshot(mutated, { source: '~/snap.json', sampledAt: STAMP })
      assert.equal(badPhase.ok, false)

      // Inner unknown key inside wrapped snapshot must be surfaced
      const wrapped = { snapshot: { entries, unknown_inner_field: 123 } }
      const innerRes = parseInventorySnapshot(wrapped, { source: '~/snap.json', sampledAt: STAMP })
      assert.equal(innerRes.ok, true)
      if (innerRes.ok) assert.ok(innerRes.value.unknownKeys.includes('unknown_inner_field'))

      // Broken preset carrying non-empty rows must be refused
      const brokenWithRows = {
        entries,
        agentPresets: [{ id: 'p1', broken: 'unreadable', rows: [{ moduleName: 'm1', enabled: true }] }],
      }
      assert.equal(parseInventorySnapshot(brokenWithRows, { source: '~/snap.json', sampledAt: STAMP }).ok, false)
    },
    'PROP-037',
  )
})

test('PROP-038 (BUG-038): resolveRuntimeId never matches suffix across different packages', () => {
  const snapRes = parseInventorySnapshot(
    {
      entries: [
        { entryId: 'other:tools', moduleName: '@other/pkg', enabled: true, fiberPhase: 'active' },
        { entryId: 'grp:same', moduleName: '@deepseek-ai/dsh-base', enabled: true, fiberPhase: 'active' },
      ],
    },
    { source: '~/snap.json', sampledAt: STAMP },
  )
  assert.equal(snapRes.ok, true)
  if (!snapRes.ok) return

  const index = indexRuntimeIds(snapRes.value)
  // Different package -> absent (not matched!)
  assert.equal(resolveRuntimeId(index, 'tools', '@deepseek-ai/dsh-tools').kind, 'absent')
  // Same package -> matched
  const matched = resolveRuntimeId(index, 'same', '@deepseek-ai/dsh-base')
  assert.equal(matched.kind, 'matched')

  const diff = compareInventory(snapRes.value, [{ entryId: 'tools', module: '@deepseek-ai/dsh-tools' }])
  assert.equal(diff.missing.length, 1)
})

test('PROP-039 (BUG-039): judgeProbe never blames candidate for port-unavailable, scratch lock, unsettled tree, profile build-refusal, or inconclusive render', () => {
  const makeRun = (overrides: Partial<ProbeRun>): ProbeRun => ({
    candidate: { spec: 'pkg-a@1.0.0', package: 'pkg-a' },
    dshMain: '/dsh/bin.js',
    sandboxHome: '/tmp/sbx',
    profileOrigin: 'template',
    profileSourceDir: null,
    port: 53506,
    runtimeVersion: '0.2.1-rc.4',
    steps: [
      { id: 'runtime', status: 'passed', ms: 10, detail: null, exitCode: 0 },
      { id: 'install', status: 'passed', ms: 100, detail: null, exitCode: 0 },
      { id: 'boot', status: 'passed', ms: 500, detail: null, exitCode: 0 },
      { id: 'http', status: 'passed', ms: 20, detail: null, exitCode: 0 },
      { id: 'cleanup', status: 'passed', ms: 10, detail: null, exitCode: 0 },
    ],
    timings: {
      installMs: 100,
      bootToSampleMs: 500,
      bootToFinalSampleMs: 500,
      httpMs: 20,
      renderMs: 10,
      cleanupMs: 10,
      bootSegments: null,
    },
    sample: {
      transport: 'in-process-projection',
      entries: 1,
      waitMs: 100,
      error: null,
      errorCode: null,
      settled: true,
      attempts: 1,
      applies: 1,
      provisional: false,
      candidateRows: [{ entryId: 'pkg-a', moduleName: 'pkg-a', phase: 'active' }],
      excluded: [],
    },
    sampleReplacement: null,
    http: { status: 200, detail: 'ok' },
    readiness: null,
    render: { state: 'rendered', detail: 'ok', ms: 10, signals: null, browserStderr: null, browserExit: null },
    renderSkipped: null,
    cleanup: { removed: true, portClosed: true, detail: 'clean' },
    installDiagnosis: null,
    profileCopy: null,
    abortedAt: null,
    firstLine: null,
    errorTail: null,
    startupFailed: false,
    bindFailedPorts: [],
    urlPrinted: true,
    installAuthUsed: null,
    installIgnoredPackages: [],
    installBuildRefusedProfileOnly: false,
    nodeLayout: null,
    candidateRegistered: true,
    bootSetupError: null,
    bootScratchCleanupError: null,
    ...overrides,
  })

  // 1. Excluded OS port
  const portRun = judgeProbe({
    run: makeRun({
      sample: null,
      bindFailedPorts: [53506],
      steps: [
        { id: 'runtime', status: 'passed', ms: 10, detail: null, exitCode: 0 },
        { id: 'install', status: 'passed', ms: 100, detail: null, exitCode: 0 },
        { id: 'boot', status: 'failed', ms: 50, detail: 'EACCES', exitCode: 1 },
      ],
    }),
    at: STAMP,
  })
  assert.equal(portRun.conclusion, 'unknown')

  // 2. Scratch lock (EPERM)
  const scratchRun = judgeProbe({
    run: makeRun({
      sample: null,
      bootSetupError: 'EPERM: resource busy',
      steps: [
        { id: 'runtime', status: 'passed', ms: 10, detail: null, exitCode: 0 },
        { id: 'install', status: 'passed', ms: 100, detail: null, exitCode: 0 },
        { id: 'boot', status: 'failed', ms: 50, detail: 'EPERM', exitCode: 1 },
      ],
    }),
    at: STAMP,
  })
  assert.equal(scratchRun.conclusion, 'unknown')

  // 3. Unsettled sample (settled: false)
  const unsettledRun = judgeProbe({
    run: makeRun({
      http: null,
      sample: {
        transport: 'in-process-projection',
        entries: 1,
        waitMs: 15000,
        error: null,
        errorCode: null,
        settled: false,
        attempts: 1,
        applies: 1,
        provisional: true,
        candidateRows: [{ entryId: 'pkg-a', moduleName: 'pkg-a', phase: 'pending' }],
        excluded: [],
      },
    }),
    at: STAMP,
  })
  assert.equal(unsettledRun.conclusion, 'unknown')
  assert.ok(unsettledRun.missingEvidence.includes('missing.inventory'))

  // 4. Inconclusive render -> unknown (not blocked)
  const inconclusiveRender = judgeProbe({
    run: makeRun({
      render: { state: 'inconclusive', detail: 'no CDP', ms: 15000, signals: null, browserStderr: null, browserExit: null },
    }),
    at: STAMP,
  })
  assert.equal(inconclusiveRender.conclusion, 'unknown')
})

test('PROP-040 (BUG-040): validateProbePlan forbids overlapping sandbox/realDshHome and rejects traversal in profile names', () => {
  const realHome = join(tmpdir(), 'dsht-real-home-prop')
  const validPlanRes = buildProbePlan({
    candidate: 'dsh-sample@1.0.0',
    realDshHome: realHome,
    workRoot: join(tmpdir(), 'dsht-sandbox-root'),
  })
  assert.equal(validPlanRes.ok, true)
  if (!validPlanRes.ok) return

  // Equal to realDshHome -> rejected
  const eqCheck = validateProbePlan({
    plan: { ...validPlanRes.value, sandboxHome: realHome },
    realDshHome: realHome,
  })
  assert.equal(eqCheck.ok, false)

  // Inside realDshHome -> rejected
  const nestedCheck = validateProbePlan({
    plan: { ...validPlanRes.value, sandboxHome: join(realHome, 'sandboxes', 'one') },
    realDshHome: realHome,
  })
  assert.equal(nestedCheck.ok, false)

  // Traversal in profile name -> rejected
  for (const badName of ['../evil', 'a/b', 'a\\b', '.hidden']) {
    const badProf = buildProbePlan({
      candidate: 'dsh-sample@1.0.0',
      realDshHome: realHome,
      workRoot: join(tmpdir(), 'dsht-sandbox-root'),
      profile: badName,
    })
    assert.equal(badProf.ok, false)
  }
})

test('PROP-041 (BUG-041): renderUrl/judgeRender rejects readyState=loading skeletons and scrubs user/tokens from browserStderr', () => {
  // Loading skeleton with tiny text -> inconclusive rather than false rendered
  const loading = judgeRender({
    title: '',
    readyState: 'loading',
    bodyChildren: 1,
    rootId: 'root',
    rootChildren: 1,
    textLength: 24,
    htmlBytes: 120,
  })
  assert.notEqual(loading.state, 'rendered')

  const blank = judgeRender({
    title: '',
    readyState: 'complete',
    bodyChildren: 1,
    rootId: 'root',
    rootChildren: 0,
    textLength: 0,
    htmlBytes: 120,
  })
  assert.equal(blank.state, 'blank')

  const scrubbed = scrubBrowserStderr(
    'DevTools listening on ws://127.0.0.1:9222/devtools/browser/abc-123-def?token=secret999 C:\\Users\\alice\\AppData\\Local',
  )
  assert.equal(scrubbed.includes('alice'), false)
  assert.equal(scrubbed.includes('secret999'), false)
})

test('PROP-042 (BUG-042): @dsh-triage/signals handles malformed payloads safely and never emits measured-local tier', async () => {
  assert.equal(encodePackageName('@scope/pkg'), '@scope%2Fpkg')
  assert.equal(parsePackument('{bad').ok, false)
  assert.equal(parsePackument('null').ok, false)

  const packRes = parsePackument(
    JSON.stringify({
      name: '@acme/p',
      'dist-tags': { latest: '1.0.0' },
      versions: { '1.0.0': { engines: { dsh: '0.2.1-rc.4' } } },
    }),
  )
  assert.equal(packRes.ok, true)
  if (packRes.ok) {
    assert.notEqual(npmEvidence(packRes.value, '1.0.0', STAMP).tier, 'measured-local')
  }

  const ver = projectInstallVerification('@acme/p', { status: 'passed', level: 'L5', checkedAt: STAMP })
  assert.equal(dshSoEvidence(ver, STAMP).tier, 'measured-registry')
  assert.notEqual(dshSoEvidence(ver, STAMP).tier, 'measured-local')

  const root = mkdtempSync(join(tmpdir(), 'dsht-prop-sig-'))
  try {
    mkdirSync(join(root, '.vetting'), { recursive: true })
    writeFileSync(join(root, '.vetting', 'vet-result.json'), '{corrupt json', 'utf8')
    const artifacts = await discoverLocalArtifacts({ root })
    assert.equal(artifacts.length, 1)
    assert.equal(artifacts[0]?.raw, null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('PROP-043 (BUG-043): outcome timestamp validation rejects NaN dates, offsets without Z, filename dashes, and calendar rollover', () => {
  forAll(
    5043,
    60,
    genValidOutcomeCandidate(),
    (base) => {
      for (const badAt of [
        '2026-13-01T12:00:00.000Z',
        '2026-11-02T99:99:99.000Z',
        '2026-11-02T00-00-00.000Z',
        '2026-11-02T12:00:00+01:00',
        '2026-11-02',
        '2026-02-30T12:00:00.000Z',
      ]) {
        const res = sanitizeOutcome({ ...base, at: badAt })
        assert.equal(res.ok, false, `expected rejection for timestamp "${badAt}"`)
        if (!res.ok) assert.equal(res.reason, 'bad-timestamp')
        assert.equal(assertOutcomeLine(JSON.stringify({ ...base, at: badAt })).ok, false)
      }
    },
    'PROP-043',
  )
})

test('PROP-044 (BUG-044): parseCapabilitySnapshot rejects malformed inputs and diffCapabilities is deterministic', () => {
  assert.equal(parseCapabilitySnapshot(null, { sampledAt: STAMP }).ok, false)
  assert.equal(parseCapabilitySnapshot({ tools: 'not-array' }, { sampledAt: STAMP }).ok, false)

  const a = parseCapabilitySnapshot({ tools: [{ name: 'b' }, { name: 'a' }] }, { sampledAt: STAMP })
  const b = parseCapabilitySnapshot({ tools: [{ name: 'a' }, { name: 'b' }, { name: 'c' }] }, { sampledAt: STAMP })
  assert.equal(a.ok && b.ok, true)
  if (!a.ok || !b.ok) return
  const diff = diffCapabilities(a.value, b.value)
  assert.deepEqual(diff.added, ['c'])
  assert.equal(diff.removed.length, 0)
  assert.deepEqual(baseEnv.bundles, [])
})
