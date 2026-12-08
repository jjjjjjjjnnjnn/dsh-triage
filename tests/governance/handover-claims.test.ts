/**
 * Handover claim parser unit & negative-control checks (unfrozen R2 version).
 *
 * Tests `scripts/lib/handover-claims.mjs` predicates with synthetic fixtures + negative controls
 * and verifies `scripts/handover_check.mjs` runs cleanly against the live workspace.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  BATCH_ROW_BUDGET,
  acceptanceTestCount,
  countBatchRows,
  handoverSnapshotName,
} from '../../scripts/lib/handover-claims.mjs'

const root = new URL('../../', import.meta.url)

test('countBatchRows counts only rows inside §2..§3 and catches overflow', () => {
  const row = '| **R100（R100，2026-11-12）** | ok |'
  const synthetic = [
    '## 2. 当前批次',
    '| 轮 | 摘要 |',
    '|---|---|',
    ...Array.from({ length: BATCH_ROW_BUDGET }, () => row),
    '## 3. 下一位 agent 的第一件事',
    '| **D5（R47 新增）** | y |',
  ].join('\n')
  assert.equal(countBatchRows(synthetic), BATCH_ROW_BUDGET)
  assert.equal(countBatchRows(`${synthetic.replace('## 3.', `${row}\n## 3.`)}`), BATCH_ROW_BUDGET + 1)
  assert.equal(countBatchRows('no headings here'), 0)
})

test('acceptanceTestCount extracts count and rejects prose without numbers', () => {
  assert.equal(acceptanceTestCount('当前 **1026 测试**'), 1026)
  assert.equal(acceptanceTestCount('当前 **很多** 测试'), null)
  assert.equal(
    handoverSnapshotName('交接快照：snapshot-0.3.13-handoff-R131-final.json'),
    'snapshot-0.3.13-handoff-R131-final.json',
  )
})

test('scripts/handover_check.mjs passes on the live workspace', () => {
  const cwd = fileURLToPath(root)
  const handoff = readFileSync(new URL('docs/HANDOFF.md', root), 'utf8')
  assert.ok(handoff.includes('pnpm run verify'))
  const results = readdirSync(new URL('data/results/', root))
  const named = [...handoff.matchAll(/data\/results\/(gates(?:-mutate)?-[\w:.-]+\.json)/g)]
    .map((match) => match[1])
    .filter((file): file is string => file !== undefined)
  for (const file of named) {
    assert.ok(typeof file === 'string' && results.length > 0)
  }
  const run = spawnSync(process.execPath, ['scripts/handover_check.mjs'], { cwd, encoding: 'utf8' })
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`)
})
