/**
 * Repository structural counts & npm page badge check (unfrozen R2 version).
 *
 * Replaces the hand-synced `| 规模 |` row and `.agents/{roles,prompts}` / `step_reviews.json`
 * prose locks with live machine checks against `data/gold/`, `scripts/`, and `packages/plugin/README.md`.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const list = (path: string) => readdirSync(new URL(`../../${path}`, import.meta.url))

const testCount = () => {
  const match = /badge\/tests-(\d+)/.exec(read('README.md'))
  return match === null ? Number.NaN : Number(match[1])
}

test('the README test badge is parseable', () => {
  const count = testCount()
  assert.ok(Number.isInteger(count) && count > 0, `README.md must carry a "badge/tests-<n>" badge (read ${String(count)})`)
})

test('core machine ledgers and fixtures remain non-empty', () => {
  const gold = JSON.parse(read('data/gold/admission-cases.json')) as { cases: unknown[] }
  assert.equal(gold.cases.length, 27, 'admission gold cases must remain at 27')
  const gates = list('scripts').filter((name) => /^gate_.*\.mjs$/.test(name))
  assert.ok(gates.length >= 9, `expected >= 9 active gate scripts, got ${gates.length}`)
  const cases = list('data/cases').filter((name) => name.startsWith('CASE-'))
  assert.ok(cases.length >= 10, `expected >= 10 real cases, got ${cases.length}`)
  const results = list('data/results').filter((name) => name.endsWith('.json'))
  assert.ok(results.length >= 1, 'expected at least 1 SSOT artifact in data/results')
})

test('the npm page (`packages/plugin/README.md`) stays aligned with the root README badge', () => {
  const checker = read('scripts/check_listing.mjs')
  assert.ok(
    checker.includes("'packages/plugin/README.md'"),
    'check_listing.mjs must read the file npm serves as the package page',
  )
  const page = read('packages/plugin/README.md')
  const badges = [...page.matchAll(/badge\/tests-(\d{2,4})/g)].map((match_) => Number(match_[1]))
  assert.ok(badges.length > 0, 'the npm page must carry a test badge the badge-count check can read')
  for (const badge of badges) {
    assert.equal(badge, testCount(), 'the npm page badge must equal the root README badge')
  }
  const labels = [...page.matchAll(/\[!\[tests:\s*(\d+)\s*passed\]/g)].map((match_) => Number(match_[1]))
  for (const label of labels) {
    assert.equal(label, testCount(), 'the npm page label and its badge URL must name the same count')
  }
})
