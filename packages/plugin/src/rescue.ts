/** M8 rescue. */

import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atomicWrite, isRec, readJournal, sha256Hex, undoSingleFile, writeJsonFile } from './cli-shared.js'

export const safeStamp = (stamp: S): S => stamp.replace(/[:.]/g, '-')
type S = string
export type BundleOrigin = 'official' | 'third-party' | 'unresolved'
export type DeclaredBundle = Readonly<{ name: S; spec: S | null }>
export type InstalledReading = Readonly<{ name: S; version: S | null }>
export type RescueEntry = Readonly<{ name: S; spec: S | null; version: S | null; origin: BundleOrigin; removable: boolean; detail: S; restore: Readonly<{ at: number; entry: S }> }>
export type RescuePlan = Readonly<{ evidence: 'scanned'; profile: S; manifestSha256: S; bundles: readonly RescueEntry[]; removable: readonly RescueEntry[]; thirdParty: number; unresolved: number; empty: boolean; field: 'present' | 'empty' | 'absent' }>
export type ClassifyInput = Readonly<{ profile: S; declared: readonly DeclaredBundle[]; installed: readonly InstalledReading[]; manifestSha256: S; field?: 'present' | 'empty' | 'absent' }>
export type RescueChange = Readonly<{ file: S; before: S | null; after: S; backup: S | null; removed: readonly Readonly<{ name: S; at: number }>[] }>
export type RescueRun = Readonly<{ journal: S; backupDir: S | null; changes: readonly RescueChange[]; removed: readonly S[]; dryRun: boolean }>
export type ApplyRescueInput = Readonly<{ plan: RescuePlan; profileDir: S; stamp: S; dryRun: boolean; beforeWrite?: () => void; afterWrite?: () => void }>
type RescueJournal = Readonly<{ schema_version: 1; produced_by: 'packages/plugin/src/rescue.ts'; generated_at: S; profile_dir: S; backup: S; removed: readonly Readonly<{ name: S; at: number }>[]; before_sha256: S; after_sha256: S; before: S; after: S }>
export type ProfileBundlesReading = { readonly ok: true; readonly declared: readonly DeclaredBundle[]; readonly manifestSha256: S; readonly field: 'present' | 'empty' | 'absent' } | { readonly ok: false; readonly reason: S }

const LOCAL = /^(?:link:|file:|workspace:|portal:|\.{0,2}[\\/]|[A-Za-z]:[\\/])/, MANIFEST = 'package.json', J = join

export function classifyBundles(input: ClassifyInput): RescuePlan {
  const vers = new Map(input.installed.map((r) => [r.name, r.version] as const)), removable: RescueEntry[] = []
  let thirdParty = 0, unresolved = 0
  const bundles = input.declared.map((d, at): RescueEntry => {
    const version = vers.get(d.name) ?? null, local = d.spec !== null && LOCAL.test(d.spec), official = d.name.startsWith('@deepseek-ai/') && !local
    const origin: BundleOrigin = version === null ? 'unresolved' : official ? 'official' : 'third-party', rem = origin === 'third-party' || (origin === 'unresolved' && !official)
    if (origin === 'third-party') thirdParty++
    else if (origin === 'unresolved') unresolved++
    const detail = origin === 'unresolved' ? (official ? 'Official bundle, not installed here (reported only).' : 'Uninstalled entry in dsh.profile.bundles: trimming aligns file with disk.')
      : origin === 'official' ? 'Official bundle: kept by rescue.' : `${local ? 'Local' : 'Third-party'} bundle: reversible to trim.`
    const entry: RescueEntry = { name: d.name, spec: d.spec, version, origin, removable: rem, detail, restore: { at, entry: d.name } }
    if (rem) removable.push(entry)
    return entry
  })
  return { evidence: 'scanned', profile: input.profile, manifestSha256: input.manifestSha256, bundles, removable, thirdParty, unresolved, empty: bundles.length === 0, field: input.field ?? (bundles.length === 0 ? 'empty' : 'present') }
}

export function readProfileBundles(dir: S): ProfileBundlesReading {
  const file = J(dir, MANIFEST), fail = (reason: S): ProfileBundlesReading => ({ ok: false, reason })
  let text: S, parsed: unknown
  try { text = readFileSync(file, 'utf8') } catch { return fail(`cannot read the profile manifest at ${file}`) }
  try { parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) } catch { return fail(`manifest at ${file} is not valid JSON`) }
  if (!isRec(parsed)) return fail(`manifest at ${file} is not an object`)
  const deps = isRec(parsed['dependencies']) ? parsed['dependencies'] : {}, dsh = isRec(parsed['dsh']) ? parsed['dsh'] : {}, prof = isRec(dsh['profile']) ? dsh['profile'] : {}, raw = prof['bundles'], sha = sha256Hex(text)
  if (!Array.isArray(raw)) return { ok: true, declared: [], manifestSha256: sha, field: 'absent' }
  const declared = raw.filter((e): e is S => typeof e === 'string').map((name) => ({ name, spec: typeof deps[name] === 'string' ? (deps[name] as S) : null }))
  return { ok: true, declared, manifestSha256: sha, field: declared.length === 0 ? 'empty' : 'present' }
}

export function applyRescue(input: ApplyRescueInput): RescueRun {
  const rem = input.plan.removable
  if (input.dryRun || rem.length === 0) return { journal: '', backupDir: null, changes: [], removed: [], dryRun: true }
  const file = J(input.profileDir, MANIFEST), before = readFileSync(file, 'utf8'), parsed: unknown = JSON.parse(before.charCodeAt(0) === 0xfeff ? before.slice(1) : before)
  const dsh = isRec(parsed) && isRec(parsed['dsh']) ? parsed['dsh'] : null, prof = dsh !== null && isRec(dsh['profile']) ? dsh['profile'] : null
  if (!isRec(parsed) || prof === null || !Array.isArray(prof['bundles'])) throw new Error(`${file} has no dsh.profile.bundles array`)

  const names = new Set(rem.map((e) => e.name)), kept: S[] = [], removed: { name: S; at: number }[] = []
  for (const [at, entry] of (prof['bundles'] as unknown[]).entries()) {
    if (typeof entry === 'string' && names.has(entry)) removed.push({ name: entry, at })
    else kept.push(entry as S)
  }
  if (removed.length === 0) throw new Error('manifest no longer contains them')

  const after = `${JSON.stringify({ ...parsed, dsh: { ...dsh, profile: { ...prof, bundles: kept } } }, null, 2)}\n`
  const base = safeStamp(input.stamp), jDir = J(input.profileDir, '.dsh-triage', 'rescue'), bDir = J(jDir, base), backup = J(bDir, MANIFEST)
  mkdirSync(bDir, { recursive: true })
  copyFileSync(file, backup)
  try {
    input.beforeWrite?.()
    atomicWrite(file, after)
    input.afterWrite?.()
    if (readFileSync(file, 'utf8') !== after) throw new Error('manifest readback mismatch; rolling back')
    const chk = readProfileBundles(input.profileDir)
    if (!chk.ok) throw new Error(`manifest unreadable after write: ${chk.reason}`)
    if (chk.declared.length !== kept.length) throw new Error(`expected ${kept.length} bundle(s), read ${chk.declared.length}`)
  } catch (e) {
    copyFileSync(backup, file)
    throw e
  }
  const jPath = J(jDir, `${base}.json`)
  writeJsonFile(jPath, { schema_version: 1, produced_by: 'packages/plugin/src/rescue.ts', generated_at: input.stamp, profile_dir: input.profileDir, backup, removed, before_sha256: sha256Hex(before), after_sha256: sha256Hex(after), before, after } satisfies RescueJournal)
  return { journal: jPath, backupDir: bDir, changes: [{ file, before, after, backup, removed }], removed: removed.map((e) => e.name), dryRun: false }
}

export function undoRescue(journalPath: S): { readonly restored: readonly S[] } {
  const j = readJournal<RescueJournal>(journalPath), file = J(j.profile_dir, MANIFEST), restored = undoSingleFile(file, j.backup, j.after_sha256, 'sha256')
  if (sha256Hex(readFileSync(file, 'utf8')) !== j.before_sha256) throw new Error(`${file} restored bytes mismatch pre-rescue sha256`)
  return { restored }
}
