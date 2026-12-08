/**
 * R101 · M14/M15 acceptance: the desktop profile must stop misreporting installed plugins, and the
 * one-screen answer must not count "never declared a range" as an anomaly.
 *
 * The three readings this file pins were taken on the maintainer's machine on 2026-11-12:
 *   before: 202 rows / 20 judged / 0 go / 8 blocked / 12 unknown / 1 collision, "检测到 9 项兼容异常"
 *   after : 202 rows / 55 judged / 0 go / 0 blocked / 55 unknown / 1 collision, "检测到 1 项兼容异常"
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { runtimeLabel } from '../../packages/plugin/dist/summary.js'
import { buildProfileSummary } from '../../packages/plugin/dist/summary.js'
import { evaluateAdmission } from '../../packages/core/dist/admission.js'
import { loadEnv } from '../../packages/core/dist/env.js'
import { loadAuditData } from '../../packages/plugin/dist/audit-data.js'

const dshHome = `${process.env['USERPROFILE'] ?? process.env['HOME']}/.dsh`

async function summaryFor(profile: string) {
  const env = await loadEnv({ dshHome, profile })
  if (env.ok === false) return null
  const loaded = await loadAuditData({
    env: env.value,
    dshHome,
    stamp: '2026-11-12T17:00:00.000Z',
    snapshotPath: null,
    noRedact: false,
  })
  if (loaded.ok === false) return null
  return buildProfileSummary(loaded.data, { locale: 'zh', limit: 8 })
}

test('M14-C2: a kernel-asar fingerprint is labelled as such, not as "inferred"', () => {
  assert.equal(runtimeLabel({ dsh: '0.2.2-rc.1', dshSource: 'kernel-asar' }), '0.2.2-rc.1 (kernel-asar)')
  // M11 labels must keep working unchanged.
  assert.equal(runtimeLabel({ dsh: '0.2.2-rc.1', dshSource: 'kernel' }), '0.2.2-rc.1 (kernel)')
  assert.equal(runtimeLabel({ dsh: '0.1.0-rc.6', dshSource: 'inferred' }), '0.1.0-rc.6 (inferred)')
  // An unlabelled fingerprint renders exactly as before.
  assert.equal(runtimeLabel({ dsh: '0.2.2-rc.1' }), '0.2.2-rc.1')
})

test('M14-N1/N4: on a desktop install the runtime is the archive version and nothing is denied', async (t) => {
  const env = await loadEnv({ dshHome, profile: 'desktop' })
  if (env.ok === false) {
    t.skip('no desktop profile / archive on this machine: this is a measurement, not a rule')
    return
  }
  const loaded = await loadAuditData({
    env: env.value,
    dshHome,
    stamp: '2026-11-12T17:00:00.000Z',
    snapshotPath: null,
    noRedact: false,
  })
  if (loaded.ok === false) {
    t.skip('no desktop profile / archive on this machine: this is a measurement, not a rule')
    return
  }
  if (env.value.dshSource !== 'kernel-asar') {
    t.skip('the desktop profile here has no archive-backed runtime, so M14 has nothing to measure')
    return
  }

  const summary = buildProfileSummary(loaded.data, { locale: 'zh', limit: 8 })
  assert.equal(env.value.dshSource, 'kernel-asar')
  assert.ok(summary.counts.judged >= 50, `the archive must let rows be judged, got ${summary.counts.judged}`)
  const admittedRows = loaded.data.rows.filter(
    (r) => r.manifest !== null && evaluateAdmission(r.manifest, env.value.dsh).status === 'admitted',
  )
  assert.ok(admittedRows.length > 0, 'at least one desktop row must be admitted against kernel-asar')
  const blockedModules = new Set(
    loaded.data.rowVerdicts.filter((v) => v.conclusion === 'blocked').map((v) => v.subject.name),
  )
  for (const row of admittedRows) {
    assert.equal(blockedModules.has(row.module), false, `admitted desktop module ${row.module} must not be denied`)
  }
  for (const b of loaded.data.bundles) {
    if (b.manifest !== null && evaluateAdmission(b.manifest, env.value.dsh).status === 'admitted') {
      assert.equal(blockedModules.has(b.name), false, `admitted desktop bundle ${b.name} must not be denied`)
    }
  }
})

test('M15-N8: nothing actionable means the one-screen answer says zero, not "an anomaly"', async (t) => {
  const env = await loadEnv({ dshHome, profile: 'web' })
  const summary = await summaryFor('web')
  if (env.ok === false || summary === null) {
    t.skip('no `web` profile on this machine: the reading needs the maintainer home')
    return
  }
  assert.equal(summary.counts.collisions, 0)
  assert.equal(summary.counts.denied, 0)
  assert.equal(
    summary.headline.includes('异常'),
    false,
    'the headline must not use the word anomaly when nothing is actionable',
  )
  if (summary.counts.unjudged > 0) {
    assert.ok(
      summary.headline.includes('0 项需要处理'),
      `an all-unknown profile must say "0 need you", got: ${summary.headline}`,
    )
    assert.equal(summary.tone, 'attention', 'unknown-only is attention, never broken')
  } else {
    assert.equal(summary.counts.actionable, 0)
    assert.equal(summary.tone, 'ok', 'an all-admitted profile with 0 unjudged must be ok')
    const unknownOnly = buildProfileSummary(
      {
        claims: [{ entryId: 'a', module: 'a' }, { entryId: 'b', module: 'b' }],
        rowVerdicts: [
          {
            conclusion: 'unknown',
            subject: { name: 'a', version: '1.0.0', kind: 'entry' },
            reasons: [],
            remediation: [],
            evidence: [],
            missingEvidence: [],
          },
          {
            conclusion: 'unknown',
            subject: { name: 'b', version: '1.0.0', kind: 'entry' },
            reasons: [],
            remediation: [],
            evidence: [],
            missingEvidence: [],
          },
        ],
        collisions: [],
        duplicateFindings: [],
        errors: [],
      } as never,
      { locale: 'zh', limit: 8 },
    )
    assert.ok(unknownOnly.headline.includes('0 项需要处理'), `got: ${unknownOnly.headline}`)
    assert.equal(unknownOnly.headline.includes('异常'), false)
    assert.equal(unknownOnly.tone, 'attention')
  }
})

test('M15: counts expose actionable and unjudged separately', async (t) => {
  const summary = await summaryFor('desktop')
  if (summary === null) {
    t.skip('no desktop profile on this machine: the reading needs the maintainer home')
    return
  }
  assert.equal(
    summary.counts.actionable,
    summary.counts.denied + summary.counts.collisions + summary.counts.duplicateCopies + summary.counts.errors,
    'actionable is a named sum, not a hand-tallied number',
  )
  assert.equal(summary.counts.unjudged, summary.counts.unknown)
})

test('M15 negative control: a denial still reads as an anomaly', async () => {
  // Build a synthetic summary input rather than mutating the machine: one denied verdict must still say so.
  const fakeData = {
    claims: [{ entryId: 'x', module: 'x' }],
    rowVerdicts: [
      {
        conclusion: 'blocked',
        subject: { name: 'broken-plugin', version: '1.0.0', kind: 'entry' },
        reasons: [{ code: 'c', severity: 'block', messageId: 'admission.unmet.peer', params: { key: 'dsh', range: '>=9', runtime: '1' } }],
        remediation: [],
        evidence: [],
        missingEvidence: [],
      },
    ],
    collisions: [],
    duplicateFindings: [],
    errors: [],
  }
  const summary = buildProfileSummary(fakeData as never, { locale: 'zh', limit: 4 })
  assert.equal(summary.tone, 'broken')
  assert.ok(summary.headline.includes('异常'), 'a real denial must still be called an anomaly')
  assert.equal(summary.counts.actionable, 1)
})
