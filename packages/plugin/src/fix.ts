/** M7 autofix. */

import { isExactExemptionVersion as coreIsExactVersion, parseExemptionKey, readProfileExemptions as readCompat } from '@dsh-triage/core'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AuditData } from './audit-data.js'
import { atomicWrite, readJournal, readOpt, undoSingleFile, uniqueJournalName, writeJsonFile } from './cli-shared.js'

export { atomicWrite }
type S = string
export type FixAction = 'exemption' | 'pin'
export type FixStatus = 'ready' | 'unsupported-runtime' | 'unknown-version' | 'unknown-install-shape' | 'no-compatible-version'
export type FixItem = Readonly<{ id: S; action: FixAction; status: FixStatus; detail: S; packageVersion: S | null; command: S | null }>
export type FixPlan = Readonly<{ profileDir: S; runtime: S | null; exemptionSupport: boolean; items: readonly FixItem[]; applicable: number }>
export type FixChange = Readonly<{ action: FixAction; packageVersion: S; runtime: S; file: S; before: S | null; after: S; backup: S }>
export type FixRun = Readonly<{ journal: S; changes: readonly FixChange[]; skipped: readonly Readonly<{ id: S; reason: S }>[]; dryRun: boolean }>
type Journal = Readonly<{ schema_version: 1; produced_by: 'packages/plugin/src/fix.ts'; generated_at: S; profile_dir: S; backup_dir: S; changes: readonly Readonly<{ file: S; backup: S; before: S | null; after: S }>[] }>

const COMPAT_FILE = 'compatibility.json', J = join
export const isExactVersion = coreIsExactVersion
export const safeStamp = (stamp: S): S => stamp.replace(/:/g, '-')

export function runtimeSupportsExemptions(profileDir: S): boolean {
  for (const root of [J(profileDir, 'node_modules'), J(dirname(profileDir), 'node_modules')]) {
    try {
      const t = readFileSync(J(root, '@deepseek-ai', 'dsh-app-boot', 'lib', 'index.js'), 'utf8')
      if (t.includes('compatibility.json') && t.includes('setProfileVersionExemption')) return true
    } catch {}
  }
  return false
}

export function planFixes(data: AuditData, opts: { readonly exemptionSupport: boolean; readonly installable?: readonly S[] | null }): FixPlan {
  const rt = data.env.dsh, inst = opts.installable ?? [], items: FixItem[] = []
  for (const v of data.rowVerdicts) {
    if (v.conclusion !== 'blocked' && v.conclusion !== 'risky') continue
    const name = v.subject.name, ver = v.subject.version, pv = ver === null ? null : `${name}@${ver}`
    const cmd = v.remediation.find((r) => r.kind === 'allow-version')?.command ?? (rt === null ? null : `dsh plugin --profile ${data.env.profile} allow-version ${pv ?? name} --dsh-version ${rt} --accept-risk`)
    if (opts.exemptionSupport) {
      const ready = ver !== null && rt !== null
      items.push({ id: name, action: 'exemption', status: ready ? 'ready' : 'unknown-version', packageVersion: pv, command: cmd, detail: ready ? `Record an exemption for ${pv} on dsh ${rt}. This bypasses the declaration only — behaviour is still unproven.` : 'The exact package version or the runtime version is unknown, so an exemption cannot name it.' })
    } else {
      const can = inst.includes(name)
      items.push({ id: name, action: 'pin', status: ver === null ? 'unknown-version' : can ? 'no-compatible-version' : 'unknown-install-shape', packageVersion: pv, command: cmd, detail: ver === null ? 'The installed version could not be read, so there is nothing to pin.' : can ? 'This runtime does not read exemptions, so the only real fix is a plugin version that declares support for it. No such version was resolved.' : `${name} is not in the profile's dependencies, so this tool does not know how it was installed.` })
    }
  }
  return { profileDir: data.env.profileDir, runtime: rt, exemptionSupport: opts.exemptionSupport, items, applicable: items.filter((i) => i.status === 'ready').length }
}

export function parsePackageVersion(value: S): { name: S; version: S } {
  const p = parseExemptionKey(value)
  if (p !== null) return p
  const at = value.lastIndexOf('@')
  if (at <= 0) throw new Error(`exemption keys are name@version; got "${value}"`)
  const name = value.slice(0, at)
  throw new Error(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name) ? `not an exact version: "${value.slice(at + 1)}"` : `not an npm package name: "${name}"`)
}

export function applyExemptionFixes(plan: FixPlan, opts: { readonly stamp: S; readonly dryRun: boolean }): FixRun {
  const ready: FixItem[] = [], skipped: { id: S; reason: S }[] = []
  for (const i of plan.items) {
    if (i.status === 'ready' && i.packageVersion !== null) ready.push(i)
    else skipped.push({ id: i.id, reason: i.status })
  }
  if (opts.dryRun || ready.length === 0) return { journal: '', changes: [], skipped, dryRun: true }
  if (plan.runtime === null) throw new Error('the runtime version is unknown; an exemption must name an exact runtime')
  const file = J(plan.profileDir, COMPAT_FILE), cur = readCompat(plan.profileDir), rt = plan.runtime
  if (!cur.rewritable) throw new Error(`${file} was not written by this tool and cannot be parsed; refusing to rewrite it (fix it by hand first)`)
  const jDir = J(plan.profileDir, '.dsh-triage', 'journal'), runName = uniqueJournalName(jDir, safeStamp(opts.stamp)), dir = J(plan.profileDir, '.dsh-triage', 'backups', runName), before = readOpt(file), backup = J(dir, COMPAT_FILE)
  mkdirSync(jDir, { recursive: true })
  mkdirSync(dir, { recursive: true })
  if (before !== null) writeFileSync(backup, before, 'utf8')
  const next: Record<S, S[]> = Object.fromEntries(Object.entries(cur.exemptions).map(([k, v]) => [k, [...v]]))
  const changes: FixChange[] = ready.map((item) => {
    const pv = item.packageVersion as S
    parsePackageVersion(pv)
    next[pv] = [...new Set([...(next[pv] ?? []), rt])].sort()
    return { action: 'exemption', packageVersion: pv, runtime: rt, file, before, after: '', backup }
  })
  const sorted = Object.fromEntries(Object.keys(next).sort().map((k) => [k, next[k]!])), after = `${JSON.stringify(sorted, undefined, 2)}\n`
  atomicWrite(file, after)
  if (readFileSync(file, 'utf8') !== after || !readCompat(plan.profileDir).rewritable) throw new Error(`${file} could not be read back after writing; the profile may need manual repair`)
  const jPath = J(jDir, `${runName}.json`), journal: Journal = { schema_version: 1, produced_by: 'packages/plugin/src/fix.ts', generated_at: opts.stamp, profile_dir: plan.profileDir, backup_dir: dir, changes: changes.map((c) => ({ file: c.file, backup, before: c.before, after })) }
  writeJsonFile(jPath, journal)
  return { journal: jPath, changes: changes.map((c) => ({ ...c, after })), skipped, dryRun: false }
}

export function undoFix(journalPath: S): { readonly restored: readonly S[] } {
  const j = readJournal<Journal>(journalPath), restored: S[] = []
  for (const c of j.changes) {
    if (c.before === null) {
      if (existsSync(c.file)) rmSync(c.file, { force: true })
      restored.push(c.file)
    } else restored.push(...undoSingleFile(c.file, c.backup, c.after, 'exact'))
  }
  return { restored }
}

export const readCompatibility = (dir: S): { readonly exemptions: Readonly<Record<S, readonly S[]>>; readonly rewritable: boolean } => readCompat(dir)

export function readProfileDependencies(dir: S): readonly S[] {
  try {
    const t = readFileSync(J(dir, 'package.json'), 'utf8'), m = JSON.parse(t.charCodeAt(0) === 0xfeff ? t.slice(1) : t) as { dependencies?: Record<S, S>; devDependencies?: Record<S, S> }
    return [...Object.keys(m.dependencies ?? {}), ...Object.keys(m.devDependencies ?? {})]
  } catch { return [] }
}
