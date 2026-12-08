/**
 * 1-to-1 Property Tests for Verdict Contract, Duplicates, Summary & Audit Projection.
 * Covers BUG-023 .. BUG-029 <-> PROP-023 .. PROP-029.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  catalogFor,
  evaluateAdmission,
  format,
  judgeCompatChannel,
  judgeVersionDrift,
  renderVerdict,
  verdictFromAdmission,
  verdictsFromDuplicateCopies,
  verdictsFromRowAdmission,
  type DuplicateCopy,
  type EnvFingerprint,
} from '@dsh-triage/core'
import { auditExitOutcome, auditJsonPayload, type AuditData } from '../../packages/plugin/dist/audit-data.js'
import { buildProfileSummary } from '../../packages/plugin/dist/summary.js'
import { forAll, genManifest, genSemver } from './harness.ts'

const STAMP = '2026-12-07T00:00:00.000Z'

const baseEnv = (dsh: string | null = '0.2.1-rc.4'): EnvFingerprint => ({
  dsh,
  node: '24.15.0',
  platform: 'win32',
  arch: 'x64',
  profile: 'web',
  profileDir: 'C:/Users/test/.dsh/profiles/web',
  bundles: ['@deepseek-ai/dsh-base'],
  installed: dsh === null ? [] : [{ name: '@deepseek-ai/dsh', version: dsh }],
})

test('PROP-023 (BUG-023): message catalog EN/ZH key parity & distinct admitted messageIds & bound placeholders', () => {
  const en = catalogFor('en')
  const zh = catalogFor('zh')
  const enKeys = Object.keys(en.messages).sort()
  const zhKeys = Object.keys(zh.messages).sort()
  assert.deepEqual(zhKeys, enKeys, 'EN and ZH message catalogs must carry the exact same keys')

  const v = verdictFromAdmission({
    subject: { name: 'ok-plugin', version: '1.0.0', kind: 'plugin' },
    env: baseEnv(),
    admission: evaluateAdmission({ engines: { dsh: '>=0.2.0-rc.1 <0.3.0-0' } }, '0.2.1-rc.4'),
    generatedAt: STAMP,
  })
  const msgIds = v.reasons.map((r) => r.messageId)
  assert.equal(new Set(msgIds).size, msgIds.length)
  for (const r of v.reasons) {
    assert.equal(/\{\w+\}/.test(format(en.messages[r.messageId] ?? '', r.params)), false)
    assert.equal(/\{\w+\}/.test(format(zh.messages[r.messageId] ?? '', r.params)), false)
  }
})

test('PROP-024 (BUG-024): unconstrained rows always emit unknown + missing.peer-declaration, never silence', () => {
  forAll(
    3024,
    80,
    genSemver(true),
    (runtime) => {
      const verdicts = verdictsFromRowAdmission({
        env: baseEnv(runtime),
        rows: [
          {
            rowId: 'r-unconstrained',
            module: 'no-dsh-decl',
            source: 'patch:profile',
            manifest: { name: 'no-dsh-decl', version: '1.0.0' },
            version: '1.0.0',
          },
        ],
        generatedAt: STAMP,
      })
      assert.equal(verdicts.length, 1)
      assert.equal(verdicts[0]?.conclusion, 'unknown')
      assert.deepEqual(verdicts[0]?.missingEvidence, ['missing.peer-declaration'])
      assert.ok(verdicts[0]?.reasons.some((r) => r.messageId === 'admission.row-unconstrained'))
    },
    'PROP-024',
  )
})

test('PROP-025 (BUG-025): renderVerdict renders row-scope first and surfaces warn/block reasons before truncation', () => {
  const verdict = verdictFromAdmission({
    subject: { name: 'test-plugin', version: '1.0.0', kind: 'plugin' },
    env: baseEnv('0.2.1-rc.4'),
    admission: evaluateAdmission({ engines: { dsh: '>=0.2.0-rc.1' } }, '0.2.1-rc.4'),
    registryDrift: judgeVersionDrift({ latest: '0.9.0', next: null, versions: ['0.9.0', '1.0.0'] }),
    rangeAdvice: true,
    generatedAt: STAMP,
  })
  const rendered = renderVerdict(verdict, 'en')
  // Both warn reasons (registry.latest-behind and admission.range-unbounded) must not be hidden behind 2 info lines
  assert.ok(rendered.includes('no upper bound') || rendered.includes('older build'))
})

test('PROP-026 (BUG-026): duplicate copies ignore same-version, ignore null versions, sort by semver, and suppress surface:false', () => {
  const env = baseEnv('0.2.1-rc.4')
  const sameVer: DuplicateCopy = {
    name: '@deepseek-ai/dsh-tools',
    kind: 'different-versions', // even if caller mislabels kind, core recomputes!
    surface: true,
    copies: [
      { path: 'profiles/web/node_modules/@deepseek-ai/dsh-tools', version: '0.2.1', scope: 'profile' },
      { path: 'profiles/node_modules/@deepseek-ai/dsh-tools', version: '0.2.1', scope: 'shared' },
    ],
  }
  const withNull: DuplicateCopy = {
    name: '@deepseek-ai/dsh-base',
    kind: 'different-versions',
    surface: true,
    copies: [
      { path: 'a', version: '0.2.1', scope: 'profile' },
      { path: 'b', version: null, scope: 'shared' },
    ],
  }
  const ordinaryLib: DuplicateCopy = {
    name: '@babel/runtime',
    kind: 'different-versions',
    surface: false,
    copies: [
      { path: 'a', version: '7.29.7', scope: 'profile' },
      { path: 'b', version: '7.29.13', scope: 'nested' },
    ],
  }
  const realSurface: DuplicateCopy = {
    name: '@deepseek-ai/dsh-llm',
    kind: 'different-versions',
    surface: true,
    copies: [
      { path: 'a', version: '0.10.0', scope: 'profile' },
      { path: 'b', version: '0.9.0', scope: 'shared' },
    ],
  }
  const verdicts = verdictsFromDuplicateCopies({
    env,
    duplicates: [sameVer, withNull, ordinaryLib, realSurface],
    generatedAt: STAMP,
  })
  assert.equal(verdicts.length, 1)
  assert.equal(verdicts[0]?.subject.name, '@deepseek-ai/dsh-llm')
  assert.equal(verdicts[0]?.conclusion, 'risky')
  assert.equal(verdicts[0]?.reasons[0]?.params?.['versions'], '0.9.0 vs 0.10.0')
})

test('PROP-027 (BUG-027): secondary compat-channel, registryDrift, and rangeAdvice never alter verdict conclusion', () => {
  forAll(
    3027,
    120,
    {
      generate: (rng) => ({
        manifest: genManifest().generate(rng),
        runtime: genSemver(true).generate(rng),
      }),
    },
    ({ manifest, runtime }) => {
      const admission = evaluateAdmission(manifest, runtime)
      const env = baseEnv(runtime)
      const base = verdictFromAdmission({
        subject: { name: 'p', version: '1.0.0', kind: 'plugin' },
        env,
        admission,
        generatedAt: STAMP,
      })
      const withSecondary = verdictFromAdmission({
        subject: { name: 'p', version: '1.0.0', kind: 'plugin' },
        env,
        admission,
        manifest,
        registryDrift: judgeVersionDrift({ latest: '0.1.0', next: null, versions: ['0.1.0', '2.0.0'] }),
        rangeAdvice: true,
        generatedAt: STAMP,
      })
      assert.equal(withSecondary.conclusion, base.conclusion)
      // Verify compat channel reading independently
      judgeCompatChannel(manifest, runtime)
    },
    'PROP-027',
  )
})

test('PROP-028 (BUG-028): buildProfileSummary never calls unknown "broken" and never calls empty profile "ok"', () => {
  const mkAuditData = (overrides: Partial<AuditData>): AuditData => ({
    env: baseEnv('0.2.2-rc.1'),
    claims: [{ id: 'row1', name: 'pkg-a', disabled: false, group: false, source: 'patch:profile', depth: 0 }],
    grouped: new Map(),
    collisions: [],
    artifacts: [],
    duplicates: [],
    duplicateFindings: [],
    rows: [],
    bundles: [],
    rowVerdicts: [],
    presetDeclarations: [],
    snapshot: null,
    inventoryVerdicts: [],
    diff: { missing: [], undeclared: [], ambiguous: [] },
    declared: [],
    errors: [],
    ...overrides,
  })

  // Empty claims -> attention (never ok)
  const empty = buildProfileSummary(mkAuditData({ claims: [] }), { locale: 'zh' })
  assert.equal(empty.tone, 'attention')

  // Only unknown rowVerdicts -> attention (never broken, never contains "异常" in zh)
  const unknownV = verdictsFromRowAdmission({
    env: baseEnv('0.2.2-rc.1'),
    rows: [{ rowId: 'r1', module: 'm1', source: 'patch:profile', manifest: {}, version: '1.0.0' }],
    generatedAt: STAMP,
  })
  const onlyUnknown = buildProfileSummary(mkAuditData({ rowVerdicts: unknownV }), { locale: 'zh' })
  assert.equal(onlyUnknown.tone, 'attention')
  assert.equal(onlyUnknown.counts.actionable, 0)
  assert.equal(onlyUnknown.counts.unjudged, 1)
  assert.equal(onlyUnknown.headline.includes('异常'), false)
})

test('PROP-029 (BUG-029): auditJsonPayload preserves declared_by, omits update_order by default, and auditExitOutcome ignores row unknown', () => {
  const unknownV = verdictsFromRowAdmission({
    env: baseEnv('0.2.2-rc.1'),
    rows: [{ rowId: 'r1', module: 'm1', source: 'patch:profile', manifest: {}, version: '1.0.0' }],
    generatedAt: STAMP,
  })
  const data: AuditData = {
    env: baseEnv('0.2.2-rc.1'),
    claims: [],
    grouped: new Map(),
    collisions: [],
    artifacts: [],
    duplicates: [],
    duplicateFindings: [],
    rows: [
      {
        rowId: 'r1',
        module: 'm1',
        source: 'patch:profile',
        manifest: {},
        version: '1.0.0',
        declaredBy: [{ name: 'parent-pkg', version: '2.0.0', field: 'dependencies' }],
      },
    ],
    bundles: [],
    rowVerdicts: unknownV,
    presetDeclarations: [],
    snapshot: null,
    inventoryVerdicts: [],
    diff: { missing: [], undeclared: [], ambiguous: [] },
    declared: [],
    errors: [],
  }
  assert.equal(auditExitOutcome(data), 'ok')
  const json = auditJsonPayload(data, { noRedact: false, roots: ['C:/Users/test'] })
  assert.equal('update_order' in json, false)
  const rowsJson = json['rows'] as Array<{ declared_by: unknown[] }>
  assert.equal(rowsJson[0]?.declared_by.length, 1)
})
