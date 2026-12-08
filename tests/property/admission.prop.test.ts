/**
 * 1-to-1 Property Tests for Admission, Exemptions, Compat Channel, Version Drift & Upgrade.
 * Covers BUG-001 .. BUG-011 <-> PROP-001 .. PROP-011.
 */

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type * as SemverNS from 'semver'
import * as core from '@dsh-triage/core'
import {
  evaluateAdmission,
  evaluateRange,
  isAdmissionPeer,
  isExactExemptionVersion,
  isExempted,
  judgeCompatChannel,
  judgeRangeShape,
  judgeUpgradeImpact,
  judgeVersionDrift,
  parseExemptionKey,
  readProfileExemptions,
  registryFactFor,
  resolveDistTagTarget,
  upgradeTargetProblem,
  verdictsFromRowAdmission,
  type EnvFingerprint,
  type RowDeclaration,
  type UpgradeUnit,
} from '@dsh-triage/core'
import { forAll, genManifest, genSemver, genSemverRange } from './harness.ts'

const STAMP = '2026-12-07T00:00:00.000Z'

const baseEnv = (dsh: string | null): EnvFingerprint => ({
  dsh,
  node: '24.15.0',
  platform: 'win32',
  arch: 'x64',
  profile: 'web',
  profileDir: 'C:/Users/test/.dsh/profiles/web',
  bundles: [],
  installed: dsh === null ? [] : [{ name: '@deepseek-ai/dsh', version: dsh }],
})

test('PROP-001 (BUG-001): readDshPeerRequirements removed; evaluateAdmission uses explicit runtime', () => {
  assert.equal('readDshPeerRequirements' in core, false)
  forAll(
    1001,
    120,
    genSemver(true),
    (runtime) => {
      const manifest = { peerDependencies: { '@deepseek-ai/dsh': runtime } }
      const res = evaluateAdmission(manifest, runtime)
      assert.equal(res.status, 'admitted')
      assert.equal(res.unmet.length, 0)
    },
    'PROP-001',
  )
})

test('PROP-002 (BUG-002): empty / whitespace ranges are always denied as empty-range, never wildcard', () => {
  forAll(
    1002,
    80,
    genSemver(true),
    (runtime) => {
      for (const blank of ['', ' ', '   ', '\t\n']) {
        const rangeRes = evaluateRange(blank, runtime)
        assert.equal(rangeRes.satisfied, false)
        assert.equal(rangeRes.failure, 'empty-range')

        const adm = evaluateAdmission({ engines: { dsh: blank } }, runtime)
        assert.equal(adm.status, 'denied')
        assert.equal(adm.unmet[0]?.failure, 'empty-range')
      }
    },
    'PROP-002',
  )
})

test('PROP-003 (BUG-003): engines.dsh shadows peers, workspace/malformed denied, prereleases participate', () => {
  forAll(
    1003,
    250,
    {
      generate: (rng) => ({
        manifest: genManifest().generate(rng),
        runtime: rng.bool(0.15) ? null : genSemver(true).generate(rng),
      }),
    },
    ({ manifest, runtime }) => {
      const res = evaluateAdmission(manifest, runtime)
      if (runtime === null || runtime.trim() === '') {
        assert.equal(res.status, 'indeterminate')
        assert.equal(res.unmet.length, 0)
        return
      }
      assert.equal(res.unmet.length === 0, res.status !== 'denied')
      if (manifest !== null && typeof manifest === 'object' && !Array.isArray(manifest)) {
        const engines = (manifest as { engines?: unknown }).engines
        const hasEnginesKey =
          engines === null ||
          (engines !== undefined && typeof engines !== 'object') ||
          (engines !== undefined && typeof engines === 'object' && (engines as { dsh?: unknown }).dsh !== undefined)
        if (hasEnginesKey) {
          assert.equal(res.mode, 'engines')
          assert.equal(res.requirements.length, 1)
          assert.equal(res.requirements[0]?.key, 'dsh')
        } else {
          const peers = (manifest as { peerDependencies?: unknown }).peerDependencies
          const peerKeys =
            peers !== null && typeof peers === 'object'
              ? Object.keys(peers as Record<string, unknown>).filter(isAdmissionPeer)
              : []
          assert.equal(res.mode, peerKeys.length === 0 ? 'none' : 'peers')
        }
      }
    },
    'PROP-003',
  )
})

test('PROP-004 (BUG-004): compatibility.json exact-triple exemptions & unreadable rewritable=false', () => {
  forAll(
    1004,
    100,
    genSemver(true),
    (runtime) => {
      const exemptions = { 'demo-plugin@1.0.0': [runtime] }
      assert.equal(isExempted(exemptions, 'demo-plugin', '1.0.0', runtime), true)
      assert.equal(isExempted(exemptions, 'demo-plugin', '1.0.1', runtime), false)
      assert.equal(isExempted(exemptions, 'demo-plugin', '1.0.0', '9.9.9'), false)
      assert.equal(isExempted({ 'demo-plugin@^1.0.0': [runtime] }, 'demo-plugin', '1.0.0', runtime), false)
      assert.equal(parseExemptionKey('demo-plugin@^1.0.0'), null)
      assert.equal(isExactExemptionVersion('^1.0.0'), false)
      assert.equal(isExactExemptionVersion(runtime), true)

      const row: RowDeclaration = {
        rowId: 'r1',
        module: 'demo-plugin',
        source: 'patch:profile',
        manifest: { engines: { dsh: '99.0.0' } },
        version: '1.0.0',
      }
      const withoutExemption = verdictsFromRowAdmission({ env: baseEnv(runtime), rows: [row], generatedAt: STAMP })
      assert.equal(withoutExemption[0]?.conclusion, 'blocked')

      const withExemption = verdictsFromRowAdmission({
        env: baseEnv(runtime),
        rows: [row],
        exemptions,
        generatedAt: STAMP,
      })
      assert.equal(withExemption[0]?.conclusion, 'go')
      assert.ok(withExemption[0]?.reasons.some((r) => r.messageId === 'admission.exempted'))
    },
    'PROP-004',
  )

  const tempDir = mkdtempSync(join(tmpdir(), 'dsht-prop-exempt-'))
  try {
    writeFileSync(join(tempDir, 'compatibility.json'), '{broken json', 'utf8')
    const corrupt = readProfileExemptions(tempDir)
    assert.equal(corrupt.rewritable, false)
    assert.deepEqual(corrupt.exemptions, {})

    writeFileSync(join(tempDir, 'compatibility.json'), JSON.stringify({ 'pkg@^1.0.0': ['0.2.1'] }), 'utf8')
    const rangeKey = readProfileExemptions(tempDir)
    assert.equal(rangeKey.rewritable, false)
    assert.deepEqual(rangeKey.exemptions, {})
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
})

test('PROP-005 (BUG-005): dshReleases normalization prevents v-prefix/whitespace fallthrough to broad dsh:*', () => {
  forAll(
    1005,
    100,
    genSemver(true),
    (runtime) => {
      const manifest = {
        dsh: {
          compatibility: {
            dsh: '*',
            dshReleases: { [` v${runtime} `]: 'incompatible' },
          },
        },
      }
      const reading = judgeCompatChannel(manifest, runtime)
      assert.ok(reading !== null)
      assert.equal(reading.standing, 'mismatch')
    },
    'PROP-005',
  )
})

test('PROP-006 (BUG-006): judgeRangeShape classifies =x.y.z and exact versions as bounded/exact, never unbounded', () => {
  forAll(
    1006,
    120,
    genSemver(true),
    (version) => {
      assert.equal(judgeRangeShape(version).shape, 'exact')
      assert.equal(judgeRangeShape(`=${version}`).shape, 'exact')
      assert.equal(judgeRangeShape(`^${version}`).shape, 'bounded')
      assert.equal(judgeRangeShape(`~${version}`).shape, 'bounded')
      assert.equal(judgeRangeShape(`>=${version}`).shape, 'unbounded')
      assert.equal(judgeRangeShape('*').shape, 'unbounded')
      assert.equal(judgeRangeShape('workspace:*').shape, 'unusable')
      assert.equal(judgeRangeShape('').shape, 'absent')
    },
    'PROP-006',
  )
})

test('PROP-007 (BUG-007): judgeVersionDrift catches unpublished/deprecated latest & allows prerelease-ahead', () => {
  forAll(
    1007,
    100,
    genSemver(false),
    (stable) => {
      const unpub = judgeVersionDrift({ latest: '9.9.9', next: null, versions: [stable] })
      assert.equal(unpub.standing, 'latest-unpublished')

      const depr = judgeVersionDrift({
        latest: stable,
        next: null,
        versions: [stable, '99.0.0'],
        deprecated: [stable],
      })
      assert.equal(depr.standing, 'latest-deprecated')

      const pre = `${stable.split('.')[0]}.9.0-rc.1`
      const preAhead = judgeVersionDrift({ latest: stable, next: pre, versions: [stable, pre] })
      assert.equal(preAhead.standing, 'prerelease-ahead')
    },
    'PROP-007',
  )
})

test('PROP-008 (BUG-008): upgradeTargetProblem rejects non-exact targets before any profile/unit judgement', () => {
  forAll(
    1008,
    150,
    genSemverRange(),
    (range) => {
      const res = judgeUpgradeImpact({
        env: baseEnv('0.2.1-rc.4'),
        target: range,
        bundles: [{ name: 'b1', version: '1.0.0', manifest: { engines: { dsh: '*' } } }],
        rows: [],
        generatedAt: STAMP,
      })
      const problem = upgradeTargetProblem(range)
      if (problem !== null) {
        assert.equal(res.ok, false)
        if (!res.ok) assert.equal(res.code, 'invalid-target')
      } else {
        assert.equal(res.ok, true)
      }
    },
    'PROP-008',
  )
})

test('PROP-009 (BUG-009): resolveDistTagTarget refuses v-prefix normalization and non-next/latest tags', () => {
  forAll(
    1009,
    120,
    genSemver(true),
    (version) => {
      const okRes = resolveDistTagTarget({ requested: 'next', distTags: { next: version, latest: version } })
      assert.equal(okRes.ok, true)
      if (okRes.ok) assert.equal(okRes.version, version)

      const prefixed = resolveDistTagTarget({ requested: 'next', distTags: { next: `v${version}` } })
      assert.equal(prefixed.ok, false)
      if (!prefixed.ok) assert.equal(prefixed.code, 'tag-not-exact')

      const rangeTag = resolveDistTagTarget({ requested: 'latest', distTags: { latest: `^${version}` } })
      assert.equal(rangeTag.ok, false)
      if (!rangeTag.ok) assert.equal(rangeTag.code, 'tag-not-exact')

      const wrongTag = resolveDistTagTarget({ requested: 'canary', distTags: { canary: version } })
      assert.equal(wrongTag.ok, false)
      if (!wrongTag.ok) assert.equal(wrongTag.code, 'not-a-tag')
    },
    'PROP-009',
  )
})

test('PROP-010 (BUG-010): judgeUpgradeImpact produces total deterministic order independent of input array permutation', () => {
  forAll(
    1010,
    80,
    {
      generate: (rng) => {
        const target = genSemver(true).generate(rng)
        const bundles = Array.from({ length: rng.int(1, 5) }, (_, i) => ({
          name: `bundle-${i}`,
          version: genSemver(true).generate(rng),
          manifest: genManifest().generate(rng),
        }))
        const rows: RowDeclaration[] = Array.from({ length: rng.int(1, 5) }, (_, i) => ({
          rowId: `row-${i}`,
          module: `mod-${i}`,
          source: 'patch:profile',
          manifest: genManifest().generate(rng),
          version: '1.0.0',
        }))
        return {
          target,
          bundles,
          rows,
          shuffledBundles: rng.shuffle(bundles),
          shuffledRows: rng.shuffle(rows),
        }
      },
    },
    ({ target, bundles, rows, shuffledBundles, shuffledRows }) => {
      const env = baseEnv('0.2.1-rc.4')
      const a = judgeUpgradeImpact({ env, target, bundles, rows, generatedAt: STAMP })
      const b = judgeUpgradeImpact({
        env,
        target,
        bundles: shuffledBundles,
        rows: shuffledRows,
        generatedAt: STAMP,
      })
      assert.deepEqual(a, b)
    },
    'PROP-010',
  )
})

test('PROP-011 (BUG-011): unusable declarations never land in improved and registry facts never alter buckets', () => {
  forAll(
    1011,
    100,
    genSemver(true),
    (target) => {
      const env = baseEnv('0.2.1-rc.4')
      const rows: RowDeclaration[] = [
        { rowId: 'empty', module: 'pkg-empty', source: 'patch:profile', manifest: { engines: { dsh: '' } }, version: '1.0.0' },
        { rowId: 'ws', module: 'pkg-ws', source: 'patch:profile', manifest: { engines: { dsh: 'workspace:*' } }, version: '1.0.0' },
        { rowId: 'bad', module: 'pkg-bad', source: 'patch:profile', manifest: { engines: { dsh: 'not-semver' } }, version: '1.0.0' },
        {
          rowId: 'pin',
          module: 'pkg-pin',
          source: 'patch:profile',
          manifest: { engines: { dsh: target } },
          version: '1.0.0',
        },
      ]
      const offline = judgeUpgradeImpact({ env, target, bundles: [], rows, generatedAt: STAMP })
      assert.equal(offline.ok, true)
      if (!offline.ok) return

      for (const id of ['row:empty', 'row:ws', 'row:bad']) {
        const foundUnit: UpgradeUnit | undefined = offline.impact.units.find((u: UpgradeUnit) => u.id === id)
        assert.equal(foundUnit?.bucket, 'would-be-denied')
        assert.equal(foundUnit?.cause, 'unusable-declaration')
      }

      const versions = new Map<string, unknown>([['2.0.0', { engines: { dsh: target } }]])
      const facts = ['pkg-empty', 'pkg-ws', 'pkg-bad', 'pkg-pin']
        .map((packageName) => registryFactFor({ packageName, versions, target }))
        .filter((f): f is NonNullable<typeof f> => f !== null)

      const withRegistry = judgeUpgradeImpact({
        env,
        target,
        bundles: [],
        rows,
        registry: facts,
        generatedAt: STAMP,
      })
      assert.equal(withRegistry.ok, true)
      if (!withRegistry.ok) return
      assert.deepEqual(withRegistry.impact.counts, offline.impact.counts)
      assert.deepEqual(
        withRegistry.impact.units.map((u) => [u.id, u.bucket, u.cause]),
        offline.impact.units.map((u) => [u.id, u.bucket, u.cause]),
      )
    },
    'PROP-011',
  )
})

const semver = createRequire(import.meta.url)('../../packages/core/node_modules/semver/index.js') as typeof SemverNS

test('PROP-012-parity: partial-caret/tilde/x-range and "*" on invalid-runtime match node-semver', () => {
  const ranges = [
    '^1.0',
    '^1.0.x',
    '^1.2',
    '^1.2.x',
    '^1',
    '^1.x',
    '^0.2',
    '^0.2.x',
    '^0.0.x',
    '~1.0',
    '~1.0.x',
    '~1.2',
    '~1.2.x',
    '1.2',
    '1.2.x',
    '=1.2.x',
    '>=1.2',
    '>1.2',
    '<=1.2',
    '<1.2',
    '0.x ~2.x || ^1.0.x',
    '^1.2 <1.5.0',
  ]
  const fixedRuntimes = [
    '0.0.0',
    '0.0.5',
    '0.1.0',
    '0.2.0-rc.1',
    '0.2.5',
    '0.3.0',
    '0.9.9',
    '1.0.0-0',
    '1.0.0-rc.1',
    '1.0.0',
    '1.1.9',
    '1.2.0-rc.1',
    '1.2.0',
    '1.2.5',
    '1.3.0',
    '1.5.0',
    '2.0.0-0',
    '2.0.0',
  ]
  for (const range of ranges) {
    for (const runtime of fixedRuntimes) {
      core.clearAdmissionCache()
      const expected = semver.satisfies(runtime, range, { includePrerelease: true })
      const res = evaluateRange(range, runtime)
      assert.equal(res.failure, null)
      assert.equal(res.satisfied, expected, `range=${range} runtime=${runtime}`)
    }
  }

  forAll(
    1012,
    120,
    genSemver(true),
    (runtime) => {
      for (const range of ['^1.2', '^1.2.x', '^1.0', '^0.2.x', '~1.2.x', '>=1.2']) {
        core.clearAdmissionCache()
        const expected = semver.satisfies(runtime, range, { includePrerelease: true })
        assert.equal(evaluateRange(range, runtime).satisfied, expected, `range=${range} runtime=${runtime}`)
      }
    },
    'PROP-012-parity',
  )

  for (const invalidRt of ['invalid-runtime', 'not-semver', '1.2', 'v1.2', '', '   ']) {
    core.clearAdmissionCache()
    const expected = semver.satisfies(invalidRt, '*', { includePrerelease: true })
    assert.equal(expected, false)
    const ev = evaluateRange('*', invalidRt)
    assert.equal(ev.satisfied, false)
    assert.equal(ev.failure, null)
    const adm = evaluateAdmission({ engines: { dsh: '*' } }, invalidRt)
    assert.equal(adm.status, invalidRt.trim() === '' ? 'indeterminate' : 'denied')
  }
})
