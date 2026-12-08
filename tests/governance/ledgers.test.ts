/**
 * Active ledger invariants (unfrozen R2 version).
 *
 * Keeps gate registry parity, negative-control declaration, blind spots, quarantine licences,
 * and honest README boundaries; removes retired step_reviews.json / AI_DISCLOSURE_LOG /
 * .agents/{roles,prompts} prose-ceremony assertions.
 */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')
const readJson = (path: string) => JSON.parse(read(path)) as Record<string, unknown>

test('gate ledger and scripts/ stay in sync', () => {
  const ledger = readJson('audit/gate_ledger.json') as { gates: { id: string; script: string; negative_control: string }[] }
  const onDisk = readdirSync(new URL('scripts/', root))
    .filter((name) => /^gate_.*\.mjs$/.test(name))
    .map((name) => `scripts/${name}`)
    .sort()
  const registered = ledger.gates.map((gate) => gate.script).sort()
  assert.deepEqual(registered, onDisk, 'every gate file must be registered, and vice versa')
})

test('every gate declares a negative control', () => {
  const ledger = readJson('audit/gate_ledger.json') as { gates: { id: string; negative_control: string }[] }
  for (const gate of ledger.gates) {
    assert.ok(gate.negative_control.includes('--mutate'), `${gate.id} needs a mutate control`)
  }
})

test('blind spots are actionable, not decorative', () => {
  const payload = readJson('audit/blind_spots.json') as {
    blind_spots: { id: string; area: string; cannot_see: string; mitigation: string; owner: string }[]
  }
  assert.ok(payload.blind_spots.length >= 3)
  for (const spot of payload.blind_spots) {
    assert.match(spot.id, /^BS-\d{2}$/)
    assert.ok(spot.mitigation.length > 10, `${spot.id} mitigation`)
    assert.ok(spot.owner.length > 0)
  }
})

test('quarantine manifest records licences and usage boundaries', () => {
  const payload = readJson('quarantine/vendor-manifest.json') as {
    entries: { id: string; license: string; usage: string; commercial_ok: boolean }[]
  }
  assert.ok(payload.entries.length >= 1)
  for (const entry of payload.entries) {
    assert.ok(entry.license.length > 0, `${entry.id} license`)
    assert.ok(entry.usage.length > 0, `${entry.id} usage`)
    assert.equal(typeof entry.commercial_ok, 'boolean')
  }
})

test('README states the honest boundaries (no security guarantee) in both languages', async () => {
  const zh = read('README.zh-CN.md')
  const en = read('README.md')
  assert.match(zh, /不提供安全背书/)
  assert.match(en, /do \*\*not\*\* provide security assurances/i)
})
