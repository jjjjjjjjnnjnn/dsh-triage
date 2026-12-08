/** Outcomes status & purge. */

import { existsSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'
import { errorCodeOf, readOutcomeConfig, resolveStoreRoot, STORE_OWNED_FILES, type OutcomeMode, type StoreEnv } from './config.js'
import { readOutcomeRecords } from './store.js'

export type PurgeReport = Readonly<{
  schema_version: 1; store_root_exists: boolean; at: string
  purge: Readonly<{ noop: boolean; deleted_records: number; deleted_files: readonly string[]; rejected_lines_dropped: number; directory_removed: boolean; remaining: readonly string[] }>
}>
export type PurgeResult = { readonly ok: true; readonly report: PurgeReport } | { readonly ok: false; readonly detail: string }
export type StatusReport = Readonly<{ schema_version: 1; mode: OutcomeMode; records: number; rejected_lines: number; oldest_at: string | null; newest_at: string | null; store_root_exists: boolean }>

export function purgeOutcomes(opts: { readonly env?: StoreEnv; readonly platform?: string; readonly at: string }): PurgeResult {
  const loc = resolveStoreRoot(opts.env ?? process.env, opts.platform ?? process.platform)
  if (!loc.ok || !existsSync(loc.root)) return { ok: true, report: { schema_version: 1, purge: { noop: true, deleted_records: 0, deleted_files: [], rejected_lines_dropped: 0, directory_removed: true, remaining: [] }, store_root_exists: false, at: opts.at } }
  const root = loc.root
  try {
    const read = readOutcomeRecords(root), deleted: string[] = []
    for (const e of readdirSync(root, { withFileTypes: true })) {
      if (!e.isFile() || !STORE_OWNED_FILES.includes(e.name)) continue
      unlinkSync(join(root, e.name))
      deleted.push(e.name)
    }
    const remaining = readdirSync(root, { withFileTypes: true }).map((e) => e.name).sort()
    const directory_removed = remaining.length === 0
    if (directory_removed) rmdirSync(root)
    return { ok: true, report: { schema_version: 1, purge: { noop: false, deleted_records: read.records.length, deleted_files: deleted.sort(), rejected_lines_dropped: read.rejected, directory_removed, remaining }, store_root_exists: existsSync(root), at: opts.at } }
  } catch (e) { return { ok: false, detail: errorCodeOf(e) } }
}

export function outcomeStatus(opts: { readonly env?: StoreEnv; readonly platform?: string }): StatusReport {
  const reading = readOutcomeConfig(opts.env ?? process.env, opts.platform ?? process.platform)
  if (reading.root === null) return { schema_version: 1, mode: reading.mode, records: 0, rejected_lines: 0, oldest_at: null, newest_at: null, store_root_exists: false }
  const read = readOutcomeRecords(reading.root), stamps = read.records.map((r) => r.at).sort()
  return { schema_version: 1, mode: reading.mode, records: read.records.length, rejected_lines: read.rejected, oldest_at: stamps[0] ?? null, newest_at: stamps.at(-1) ?? null, store_root_exists: existsSync(reading.root) }
}

const s = (n: number): string => (n === 1 ? '' : 's')
export function renderPurge(report: PurgeReport): string {
  const { deleted_files: df, deleted_records: dr, noop, directory_removed, remaining } = report.purge, kept = remaining.length
  const head = noop ? 'purged  0 outcome records · 0 files · nothing was there' : `purged  ${dr} outcome record${s(dr)} · ${df.length} file${s(df.length)} · ${directory_removed ? 'directory removed' : 'directory kept'}`
  return `${head}\n${report.store_root_exists || kept > 0 ? `store    kept (${kept} file${s(kept)} not ours)` : 'store    absent'}\n`
}

export const renderStatus = (r: StatusReport): string =>
  `outcomes ${r.mode} · ${r.records} record(s) · ${r.rejected_lines} unreadable line(s)${r.oldest_at === null ? '' : ` · ${r.oldest_at} … ${r.newest_at}`}\n`
