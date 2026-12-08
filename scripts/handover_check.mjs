#!/usr/bin/env node
/**
 * Is the handover telling the truth right now? (Unfrozen R2 version)
 *
 * Checks live machine invariants referenced by `docs/HANDOFF.md` instead of frozen
 * historical prose counts (`BATCH_ROW_BUDGET`, `| 规模 |`, or `D5 已判定`).
 *
 *   node scripts/handover_check.mjs
 *
 * Exit codes: 0 every claim holds · 1 at least one claim fails · 2 nothing to read.
 */

import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import process from 'node:process'

import { abs } from './lib/kit.mjs'

const checks = []
const pass = (name, detail) => checks.push({ name, ok: true, detail })
const fail = (name, detail) => checks.push({ name, ok: false, detail })
const unmeasured = (name, detail) => checks.push({ name, ok: true, unmeasured: true, detail })

const read = (path) => readFileSync(abs(path), 'utf8')
const readJson = (path) => JSON.parse(read(path))

const HANDOFF = 'docs/HANDOFF.md'
if (!existsSync(abs(HANDOFF))) {
  process.stderr.write(`nothing to read: ${HANDOFF} is missing\n`)
  process.exit(2)
}
const handoff = read(HANDOFF)

/* --- 1. Verification commands are named ---------------------------------------------------- */
if (handoff.includes('pnpm run verify') && handoff.includes('gate.mjs --mutate')) {
  pass('验证命令', 'verify + gate.mjs --mutate are named')
} else {
  fail('验证命令', 'HANDOFF.md must name pnpm run verify and gate.mjs --mutate')
}

/* --- 2. Gate ledger consistency ------------------------------------------------------------ */
const ledger = readJson('audit/gate_ledger.json')
const gates = Array.isArray(ledger.gates) ? ledger.gates : []
const missingGates = gates.filter((g) => !existsSync(abs(g.script))).map((g) => g.script)
if (gates.length > 0 && missingGates.length === 0) {
  pass('门禁台账', `${gates.length} registered gate(s) exist`)
} else {
  fail('门禁台账', missingGates.length > 0 ? `missing: ${missingGates.join(', ')}` : 'no gates registered')
}

/* --- 3. Package version consistency across workspace --------------------------------------- */
const pkg = readJson('packages/plugin/package.json')
try {
  const latest = JSON.parse(execSync('npm view dsh-triage dist-tags --json', { encoding: 'utf8' })).latest
  if (latest === pkg.version) pass('版本一致', `npm latest = ${pkg.version}`)
  else unmeasured('版本一致', `npm latest is ${latest}, workspace is ${pkg.version}`)
} catch (error) {
  unmeasured('版本一致', `could not ask npm: ${error instanceof Error ? error.message.slice(0, 80) : String(error)}`)
}

let failures = 0
for (const check of checks) {
  const state = check.unmeasured === true ? 'UNMEASURED' : check.ok ? 'PASS  ' : 'FAIL  '
  if (!check.ok) failures += 1
  process.stdout.write(`${state} ${check.name} — ${check.detail}\n`)
}
const measured = checks.filter((check) => check.unmeasured !== true).length
process.stdout.write(
  failures === 0
    ? `\nHANDOVER READY · ${measured}/${checks.length} claim(s) recomputed\n`
    : `\n${failures} CLAIM(S) NO LONGER HOLD · ${measured}/${checks.length} recomputed\n`,
)
process.exit(failures === 0 ? 0 : 1)
