/** Outcome store config. */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import process from 'node:process'

export type OutcomeMode = 'off' | 'local'
export const STORE_DIR_NAME = 'dsh-triage', CONFIG_FILE = 'config.json', OUTCOMES_FILE = 'outcomes.jsonl', CONFIG_TMP_FILE = 'config.json.tmp'
export const STORE_OWNED_FILES: readonly string[] = [CONFIG_FILE, CONFIG_TMP_FILE, OUTCOMES_FILE]
export type StoreLocationProblem = 'no-local-data-dir' | 'relative-local-data-dir' | 'unavailable'
export type StoreLocation = { readonly ok: true; readonly root: string } | { readonly ok: false; readonly problem: StoreLocationProblem; readonly detail: string }
export type OutcomeConfigReading = Readonly<{ mode: OutcomeMode; source: 'flag' | 'config' | 'default' | 'invalid-config' | 'no-store'; root: string | null; problems: readonly string[] }>
export type ConfigWriteResult = { readonly ok: true; readonly changed: boolean; readonly root: string } | { readonly ok: false; readonly detail: string }
export type StoreEnv = Readonly<Record<string, string | undefined>>

const isNonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const checkDir = (val: string | undefined, label: string, sub?: readonly string[]): StoreLocation =>
  !isNonEmpty(val) ? { ok: false, problem: 'no-local-data-dir', detail: `${label} is empty` } : !isAbsolute(val) ? { ok: false, problem: 'relative-local-data-dir', detail: `${label} is not absolute` } : { ok: true, root: sub === undefined ? join(val, STORE_DIR_NAME) : join(val, ...sub, STORE_DIR_NAME) }
export const resolveStoreRoot = (env: StoreEnv = process.env, platform: string = process.platform): StoreLocation =>
  platform === 'win32' ? checkDir(env['LOCALAPPDATA'], 'LOCALAPPDATA') : isNonEmpty(env['XDG_DATA_HOME']) ? checkDir(env['XDG_DATA_HOME'], 'XDG_DATA_HOME') : checkDir(env['HOME'], 'HOME', ['.local', 'share'])
export const configPathOf = (root: string): string => join(root, CONFIG_FILE)
export const outcomesPathOf = (root: string): string => join(root, OUTCOMES_FILE)

export function readOutcomeConfig(env: StoreEnv = process.env, platform: string = process.platform): OutcomeConfigReading {
  const loc = resolveStoreRoot(env, platform)
  if (!loc.ok) return { mode: 'off', source: 'no-store', root: null, problems: [loc.detail] }
  let text: string
  try { text = readFileSync(configPathOf(loc.root), 'utf8') } catch { return { mode: 'off', source: 'default', root: loc.root, problems: [] } }
  const bad = (msg: string): OutcomeConfigReading => ({ mode: 'off', source: 'invalid-config', root: loc.root, problems: [msg] })
  let parsed: unknown
  try { parsed = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { return bad(`${CONFIG_FILE} is invalid JSON`) }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return bad(`${CONFIG_FILE} is not a JSON object`)
  const rec = parsed as Record<string, unknown>, unk = Object.keys(rec).find((k) => k !== 'schema_version' && k !== 'outcomes')
  if (unk !== undefined) return bad(`${CONFIG_FILE} unknown field (${unk})`)
  if (rec['schema_version'] !== 1) return bad(`${CONFIG_FILE} unsupported schema_version`)
  const val = rec['outcomes']
  return val === 'off' || val === 'local' ? { mode: val, source: 'config', root: loc.root, problems: [] } : bad(`${CONFIG_FILE} invalid outcomes value`)
}

export function effectiveOutcomeMode(opts: { readonly flag: OutcomeMode | null; readonly env?: StoreEnv; readonly platform?: string }): OutcomeConfigReading {
  const r = readOutcomeConfig(opts.env ?? process.env, opts.platform ?? process.platform)
  return opts.flag === null ? r : { ...r, mode: opts.flag, source: 'flag' }
}

export function writeOutcomeMode(mode: OutcomeMode, env: StoreEnv = process.env, platform: string = process.platform): ConfigWriteResult {
  const loc = resolveStoreRoot(env, platform)
  if (!loc.ok) return { ok: false, detail: loc.detail }
  const path = configPathOf(loc.root), text = `${JSON.stringify({ schema_version: 1, outcomes: mode })}\n`
  try {
    if (existsSync(path) && readFileSync(path, 'utf8') === text) return { ok: true, changed: false, root: loc.root }
    mkdirSync(loc.root, { recursive: true })
    const tmp = join(loc.root, CONFIG_TMP_FILE)
    writeFileSync(tmp, text, 'utf8')
    renameSync(tmp, path)
    return { ok: true, changed: true, root: loc.root }
  } catch (e) { return { ok: false, detail: errorCodeOf(e) } }
}

export const errorCodeOf = (e: unknown): string => {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined
  return typeof code === 'string' && code !== '' ? code : 'unknown-error'
}
