/** Shared CLI helpers. */

import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  extractEntryClaims, loadEnv, parsePatchYaml, redactEnv, redactVerdict,
  type EntryClaim, type EnvFingerprint, type Verdict,
} from '@dsh-triage/core'
import type { Flags } from './cli-spec.js'
import type { loadComposition } from './load.js'

type S = string
const J = join
export const EXIT_OK = 0
export const EXIT_FINDINGS = 1
export const EXIT_USAGE = 2
export const EXIT_UNAVAILABLE = 3
export const MAX_RENDERED_VERDICTS = 20

export const sha256Hex = (text: S): S => createHash('sha256').update(text).digest('hex')
export const errMsg = (e: unknown): S => (e instanceof Error ? e.message : String(e))
export const isRec = (v: unknown): v is Record<S, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
export const stampOf = (flags: Flags): S => flags.stamp ?? new Date().toISOString()
export const writeJson = (payload: unknown): void => { process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`) }
export const exitFor = (flags: Flags, verdicts: readonly Verdict[]): number =>
  flags.strict && verdicts.some((v) => v.conclusion !== 'go') ? EXIT_FINDINGS : EXIT_OK

export const resolveDshHome = (flags: Flags): S => {
  if (flags.dshHome !== null) return flags.dshHome
  const cfg = process.env['DSH_HOME']
  return cfg !== undefined && cfg.trim() !== '' ? cfg : J(process.env['USERPROFILE'] ?? process.env['HOME'] ?? process.cwd(), '.dsh')
}

export async function requireEnv(flags: Flags, dshHomeOverride?: S): Promise<EnvFingerprint | null> {
  const r = await loadEnv({ dshHome: dshHomeOverride ?? resolveDshHome(flags), profile: flags.profile })
  if (r.ok) return r.value
  process.stderr.write(`cannot read the profile: ${r.error.code} — ${r.error.detail}\n`)
  if (r.error.code === 'profile-not-found') process.stderr.write('hint: pass --dsh-home <path> or --profile <name>\n')
  return null
}

export function collectClaims(comp: Awaited<ReturnType<typeof loadComposition>>, errors: S[]): readonly EntryClaim[] {
  const claims: EntryClaim[] = []
  const add = (text: S | null, source: S): void => {
    if (text === null) return
    const parsed = parsePatchYaml(text)
    if (!parsed.ok) {
      errors.push(`${source}: ${parsed.error.code} — ${parsed.error.detail}`)
      return
    }
    claims.push(...extractEntryClaims(parsed.value, source))
  }
  for (const l of comp.layers) {
    const multi = l.patchFiles.length > 1
    for (const f of l.patchFiles) add(f.text, multi ? `bundle:${l.name}/${f.relative}` : `bundle:${l.name}`)
  }
  add(comp.profilePatch.text, 'patch:profile')
  add(comp.homePatch.text, 'patch:home')
  return claims
}

export const safeEnv = (flags: Flags, env: EnvFingerprint): EnvFingerprint =>
  flags.noRedact ? env : redactEnv(env, [homedir(), resolveDshHome(flags)])

export const safeVerdicts = (flags: Flags, verdicts: readonly Verdict[]): readonly Verdict[] => {
  if (flags.noRedact) return verdicts
  const roots = [homedir(), resolveDshHome(flags)]
  return verdicts.map((v) => redactVerdict(v, roots))
}

export function atomicWrite(file: S, text: S): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmp, text, { encoding: 'utf8', mode: 0o600 })
  try {
    if (existsSync(file)) statSync(file)
    renameSync(tmp, file)
  } catch (e) {
    rmSync(tmp, { force: true })
    throw e
  }
}

export function readJournal<T extends { readonly schema_version: number }>(journalPath: S): T {
  const j = JSON.parse(readFileSync(journalPath, 'utf8')) as T
  if (j.schema_version !== 1) throw new Error(`unsupported journal schema: ${String(j.schema_version)}`)
  return j
}

export function copyBackupOrThrow(backup: S, file: S): void {
  if (!existsSync(backup)) throw new Error(`backup is missing: ${backup}`)
  copyFileSync(backup, file)
}

export function uniqueJournalName(journalDir: S, base: S): S {
  let run = base
  for (let n = 2; existsSync(J(journalDir, `${run}.json`)); n += 1) run = `${base}-${n}`
  return run
}

export function writeJsonFile(file: S, payload: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

export const readOpt = (file: string): string | null => (existsSync(file) ? readFileSync(file, 'utf8') : null)

export function undoSingleFile(file: string, backup: string, afterHashOrText: string, mode: 'exact' | 'sha256'): readonly string[] {
  const cur = readOpt(file)
  if (mode === 'exact') {
    if (cur !== afterHashOrText) throw new Error(`${file} changed after this journal was written; refusing to overwrite it`)
  } else if (cur === null || sha256Hex(cur) !== afterHashOrText) {
    throw new Error(`${file} changed after this rescue was applied; refusing to overwrite`)
  }
  copyBackupOrThrow(backup, file)
  return [file]
}
