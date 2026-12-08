/**
 * Entry document structural integrity (unfrozen R2 version).
 *
 * Replaces frozen `Stand: R<n>` lock and `step_reviews.json` round lock with live
 * checks that `docs/HANDOFF.md`, `docs/ROADMAP.md`, and `audit/blind_spots.json`
 * exist and parse cleanly.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

test('entry documents exist and are non-empty', () => {
  for (const file of ['docs/HANDOFF.md', 'docs/ROADMAP.md']) {
    const text = read(file).trim()
    assert.ok(text.length > 0, `${file} must not be empty`)
  }
})

test('HANDOFF opens with a markdown heading and has no stray table row above it', () => {
  const lines = read('docs/HANDOFF.md').split('\n')
  const firstContent = lines.findIndex((line) => line.trim() !== '')
  assert.ok(firstContent >= 0 && lines[firstContent]?.trim().startsWith('# '), 'HANDOFF.md must open with a heading')
  const stray = lines.findIndex((line, index) => index > firstContent && /^\|\s*T-\d+/.test(line) && index < 6)
  assert.equal(stray, -1, `a table row leaked out of its table near the top (line ${stray + 1})`)
})

test('audit/blind_spots.json is valid JSON with structured entries', () => {
  const spots = JSON.parse(read('audit/blind_spots.json')) as { blind_spots?: unknown[] }
  assert.ok(Array.isArray(spots.blind_spots) && spots.blind_spots.length >= 3)
})
