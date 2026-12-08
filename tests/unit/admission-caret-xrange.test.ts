import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluateAdmission, evaluateRange } from '@dsh-triage/core'
import { clearAdmissionCache } from '../../packages/core/dist/admission.js'

test('caret partial and x-range versions with major >= 1 allow higher minors within same major (semver parity)', () => {
  const cases: readonly { range: string; runtime: string; expected: boolean }[] = [
    // ^1.0 / ^1.0.x == >=1.0.0-0 <2.0.0-0 under includePrerelease: true
    { range: '^1.0', runtime: '0.9.9', expected: false },
    { range: '^1.0', runtime: '1.0.0-rc.1', expected: true },
    { range: '^1.0', runtime: '1.0.0', expected: true },
    { range: '^1.0', runtime: '1.2.0-rc.1', expected: true },
    { range: '^1.0', runtime: '1.2.0', expected: true },
    { range: '^1.0', runtime: '2.0.0-0', expected: false },
    { range: '^1.0.x', runtime: '1.2.0-rc.1', expected: true },
    { range: '^1.0.X', runtime: '1.2.0', expected: true },
    { range: '^1.0.*', runtime: '1.5.0', expected: true },
    // ^1.2 / ^1.2.x == >=1.2.0-0 <2.0.0-0 under includePrerelease: true
    { range: '^1.2', runtime: '1.1.9', expected: false },
    { range: '^1.2', runtime: '1.2.0-rc.1', expected: true },
    { range: '^1.2', runtime: '1.5.0', expected: true },
    { range: '^1.2.x', runtime: '1.1.9', expected: false },
    { range: '^1.2.x', runtime: '1.5.0', expected: true },
    { range: '^1.2.x', runtime: '2.0.0-rc.1', expected: false },
    // Compound OR expression with caret x-range
    { range: '0.x ~2.x || ^1.0.x', runtime: '1.2.3-rc.1', expected: true },
    { range: '0.x ~2.x || ^1.0.x', runtime: '1.2.3', expected: true },
    // 0.x caret partial/x-ranges remain bounded to same minor
    { range: '^0.2.x', runtime: '0.2.5', expected: true },
    { range: '^0.2.x', runtime: '0.3.0', expected: false },
    { range: '^0.0.x', runtime: '0.0.5', expected: true },
    { range: '^0.0.x', runtime: '0.1.0', expected: false },
    // Tilde partial/x-ranges remain bounded to same minor
    { range: '~1.0.x', runtime: '1.0.5', expected: true },
    { range: '~1.0.x', runtime: '1.2.0', expected: false },
  ]

  for (const { range, runtime, expected } of cases) {
    clearAdmissionCache()
    const rangeRes = evaluateRange(range, runtime)
    assert.equal(
      rangeRes.satisfied,
      expected,
      `evaluateRange(${JSON.stringify(range)}, ${JSON.stringify(runtime)}) expected ${String(expected)}`,
    )
    const admRes = evaluateAdmission({ engines: { dsh: range } }, runtime)
    assert.equal(
      admRes.status,
      expected ? 'admitted' : 'denied',
      `evaluateAdmission(${JSON.stringify(range)}, ${JSON.stringify(runtime)})`,
    )
  }
})
