/** Verdict builder & renderer. */

import { prerelease, rsort, valid, validRange } from 'semver'
import { compareVerStr, evaluateAdmission, evaluateRange, fastMinGt, getTuple, normSemver, onClearAdmissionCache, type AdmissionResult } from './admission.js'
import { isExempted } from './exemption.js'
import type { EntryCollision } from './ledger.js'
import { say, type Locale } from './messages.js'
import { compareAscii, isRecord, pushBucket, uniqSort } from './result.js'
import type { Conclusion, Confidence, EnvFingerprint, Evidence, EvidenceTier, Reason, ReasonSeverity, Remediation, RemediationKind, Verdict, VerdictSubject } from './types.js'

type S = string
export type AdmissionVerdictInput = Readonly<{ subject: VerdictSubject; env: EnvFingerprint; admission: AdmissionResult; generatedAt: S; manifest?: unknown; registryDrift?: VersionDrift; rangeAdvice?: boolean }>
export type CollisionVerdictInput = Readonly<{ env: EnvFingerprint; collisions: readonly EntryCollision[]; generatedAt: S }>
export type InstallOrigin = Readonly<{ name: S; version: S | null; field: 'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies' }>
export type RowDeclaration = Readonly<{ rowId: S; module: S; source: S; manifest: unknown | null; version: S | null; unverifiable?: boolean; declaredBy?: readonly InstallOrigin[] }>
export type RowAdmissionInput = Readonly<{ env: EnvFingerprint; rows: readonly RowDeclaration[]; generatedAt: S; exemptions?: Readonly<Record<S, readonly S[]>> }>

const RANK: Readonly<Record<Conclusion, number>> = { go: 0, unknown: 1, risky: 2, blocked: 3 }, U = 'unknown'
const DRIFT: Readonly<Record<string, { severity: 'warn' | 'info'; messageId: string }>> = {
  'latest-behind': { severity: 'warn', messageId: 'registry.latest-behind' },
  'prerelease-ahead': { severity: 'info', messageId: 'registry.prerelease-ahead' },
  'latest-missing': { severity: 'warn', messageId: 'registry.latest-missing' },
  'latest-unpublished': { severity: 'warn', messageId: 'registry.latest-unpublished' },
  'latest-deprecated': { severity: 'warn', messageId: 'registry.latest-deprecated' },
}

const rsn = (messageId: S, severity: ReasonSeverity, params?: Readonly<Record<S, S | number>>, code = messageId.replaceAll('.', '-')): Reason =>
  params === undefined ? { code, severity, messageId } : { code, severity, messageId, params }
const evd = (id: S, tier: EvidenceTier, source: S, method: S, at: S, detail?: S): Evidence =>
  detail === undefined ? { id, tier, source, method, at } : { id, tier, source, method, at, detail }
const rem = (kind: RemediationKind, messageId: S, note: S, params?: Readonly<Record<S, S | number>>, command?: S): Remediation => {
  const o = { kind, messageId, note } as { kind: RemediationKind; messageId: S; note: S; params?: Readonly<Record<S, S | number>>; command?: S }
  if (params !== undefined) o.params = params
  if (command !== undefined) o.command = command
  return o
}
let rtEvKey = '', rtEvVal: Evidence | null = null
export const rtEv = (env: EnvFingerprint, at: S): Evidence => {
  const k = `${env.profileDir}\u0000${env.dsh ?? ''}\u0000${at}`
  if (rtEvVal !== null && rtEvKey === k) return rtEvVal
  rtEvKey = k
  return (rtEvVal = evd('runtime', 'measured-local', env.profileDir, 'profile-scan', at, env.dsh === null ? 'runtime version not found' : `dsh ${env.dsh}`))
}
const CONF_MAP: Readonly<Record<Confidence['level'], Confidence>> = { low: { level: 'low', basis: 'declared' }, medium: { level: 'medium', basis: 'declared' }, high: { level: 'high', basis: 'declared' } }
const EMPTY: readonly never[] = []
const REM_PROBE_DENIED = rem('probe', 'remediation.probe', 'an exemption bypasses the declaration only; behaviour is still unproven')
let lastAdmRt = '', lastAdmReasons: readonly Reason[] | null = null
const admOkReasons = (rt: S): readonly Reason[] => {
  if (lastAdmReasons !== null && lastAdmRt === rt) return lastAdmReasons
  lastAdmRt = rt
  return (lastAdmReasons = [rsn('admission.admitted', 'info', { runtime: rt }, 'admission-admitted'), rsn('admission.declared-only', 'info', { runtime: rt }, 'admission-declared-only')])
}
const mkRaw = (
  subject: VerdictSubject, env: EnvFingerprint, conclusion: Conclusion, level: Confidence['level'],
  reasons: readonly Reason[], evidence: readonly Evidence[], remediation: readonly Remediation[], missingEvidence: readonly S[], generatedAt: S,
): Verdict => ({ schemaVersion: 1, subject, env, conclusion, confidence: CONF_MAP[level], reasons, evidence, remediation, missingEvidence, generatedAt })

export type VerdictMemo = { readonly rsn: Map<object, Reason>; readonly rem: Map<S, Remediation>; readonly tail: Map<object | S, readonly Remediation[]>; ap: S; as: S }
export const mkVerdictMemo = (): VerdictMemo => ({ rsn: new Map(), rem: new Map(), tail: new Map(), ap: '', as: '' })
export function clearVerdictCache(): void {
  rtEvKey = ''
  rtEvVal = null
  lastAdmRt = ''
  lastAdmReasons = null
  SHAPE_CACHE.clear()
}
onClearAdmissionCache(clearVerdictCache)

export function verdictFromAdmission(input: AdmissionVerdictInput, cachedRtEv?: Evidence, memo?: VerdictMemo): Verdict {
  const { admission: adm, env, subject, generatedAt: at } = input, rt = env.dsh ?? U
  const baseEv = [evd('admission', 'declared', `${subject.name}@${subject.version ?? U}`, 'declared-range', at, adm.mode === 'none' ? 'no declaration' : adm.mode), cachedRtEv ?? rtEv(env, at)]
  const compat = isRecord(input.manifest) && input.manifest['dsh'] !== undefined ? compatSurfacing(input.manifest, env.dsh, at, adm.status === 'unconstrained') : null
  const reg = input.registryDrift === undefined ? null : registrySurfacing(input.registryDrift, subject.name, at)
  const advice: readonly Reason[] = input.rangeAdvice === true ? rangeShapeReasons(adm) : EMPTY
  const raw = compat === null && reg === null && advice.length === 0, fn = raw ? mkRaw : finish
  if (adm.status === 'indeterminate') return fn(subject, env, U, 'low', [rsn('admission.indeterminate', 'info', { runtime: rt })], baseEv, [rem('report', 'remediation.report', 'cannot resolve the DSH runtime version for this profile')], ['missing.runtime'], at)
  const ev = raw ? baseEv : [...baseEv, ...(compat?.evidence ?? EMPTY), ...(reg?.evidence ?? EMPTY)]
  if (adm.status === 'unconstrained') return fn(subject, env, U, 'low', raw ? [rsn('admission.unconstrained', 'warn', { runtime: rt })] : [rsn('admission.unconstrained', 'warn', { runtime: rt }), ...(compat?.reasons ?? EMPTY), ...(reg?.reasons ?? EMPTY)], ev, [rem('probe', 'remediation.probe', 'declaration is absent; only an isolated probe can resolve behaviour')], ['missing.admission', 'missing.probe'], at)
  if (adm.status === 'admitted') return fn(subject, env, 'go', 'medium', raw ? admOkReasons(rt) : [...admOkReasons(rt), ...(compat?.reasons ?? EMPTY), ...advice, ...(reg?.reasons ?? EMPTY)], ev, EMPTY, EMPTY, at)
  const ur = adm.unmet.length === 1 && raw ? [unmetReason(adm.unmet[0]!, rt, memo)] : adm.unmet.map((r) => unmetReason(r, rt, memo))
  const rs = raw ? (adm.unmet.length > 1 ? dedupeBy(ur, reasonKey) : ur) : [...ur, ...advice, ...(reg?.reasons ?? EMPTY)]
  return fn(subject, env, 'blocked', 'high', rs, raw ? baseEv : [...baseEv, ...(reg?.evidence ?? EMPTY)], denialRemediations(adm.unmet, rt, env.profile, subject, undefined, undefined, memo), EMPTY, at)
}

export const verdictsFromCollisions = (input: CollisionVerdictInput): readonly Verdict[] =>
  input.collisions.map((c) => {
    const owners = c.owners.join(', '), cf = c.kind === 'conflicting-definitions'
    return finish(
      { name: c.id, version: null, kind: 'entry' }, input.env, 'blocked', 'high',
      [rsn(cf ? 'collision.entry-id' : 'collision.duplicate-in-source', 'block', { id: c.id, owner: owners, count: c.count, source: c.owners[0] ?? '' }, cf ? 'entry-id-collision' : 'entry-id-duplicate')],
      c.owners.map((o, i) => evd(`entry-${i}`, 'declared', o, 'patch-parse', input.generatedAt, `entry id ${c.id}`)),
      [rem('disable-entry', 'remediation.disable-entry', `set \`disabled: true\` on entry "${c.id}" in the later patch layer, or remove one of: ${owners} (definitions: ${c.names.join(' vs ')})`, { id: c.id, owners }), rem('report', 'remediation.report', 'upstream boots fail outright on duplicate loader entry ids')],
      EMPTY, input.generatedAt,
    )
  })

function rowGroupVerdict(
  env: EnvFingerprint, rt: S, mod: S, rows: readonly RowDeclaration[], first: RowDeclaration, at: S,
  rEv: Evidence, exemptions?: Readonly<Record<S, readonly S[]>>, preAdm?: AdmissionResult, memo?: VerdictMemo,
): Verdict | null {
  const adm = first.manifest === null ? null : (preAdm ?? evaluateAdmission(first.manifest, rt))
  if (adm !== null && adm.status !== 'denied' && adm.status !== 'unconstrained') return null
  const one = rows.length === 1, rowIds = one ? first.rowId : rows.map((r) => r.rowId).join(', ')
  const src0 = first.source, srcLabel = one ? src0 : uniqSort(rows.map((r) => r.source)).join(', ')
  const subject: VerdictSubject = { name: mod, version: first.version, kind: 'entry' }, scopeR = rsn('admission.row-scope', 'info', { rows: rowIds, module: mod, source: srcLabel }, 'admission-row-scope')
  const rowEv = evd('row', 'declared', src0 || 'patch', 'patch-parse', at, `row(s) ${rowIds}`)
  if (adm === null) {
    const unv = first.unverifiable === true
    return mkRaw(subject, env, U, 'low', [scopeR, rsn(unv ? 'admission.row-unverifiable' : 'admission.row-missing', 'warn', { rows: rowIds, module: mod })], [rowEv, rEv], unv ? EMPTY : [rem('remove-plugin', 'remediation.remove-plugin', `row(s) ${rowIds} import ${mod}, which is not installed under this profile`)], [unv ? 'missing.cross-runtime-manifest' : 'missing.row-module'], at)
  }
  if (adm.status === 'unconstrained') {
    const compat = isRecord(first.manifest) && first.manifest['dsh'] !== undefined ? compatSurfacing(first.manifest, rt, at, true) : null
    const rs = [scopeR, rsn('admission.row-unconstrained', 'warn', { rows: rowIds, module: mod }), ...(compat?.reasons ?? EMPTY)]
    const uncRem = [rem('report', 'remediation.declare-peer', `row(s) ${rowIds} import ${mod}, which declares no @deepseek-ai/dsh* range; behaviour on ${rt} is unproven`, { module: mod })]
    return (compat === null ? mkRaw : finish)(subject, env, U, 'low', rs, compat === null ? [rowEv, rEv] : [rowEv, rEv, ...compat.evidence], uncRem, ['missing.peer-declaration'], at)
  }
  const unmetR = adm.unmet.length === 1 ? [unmetReason(adm.unmet[0]!, rt, memo)] : adm.unmet.map((r) => unmetReason(r, rt, memo))
  if (exemptions !== undefined && isExempted(exemptions, mod, first.version, rt)) return finish(subject, env, 'go', 'medium', [scopeR, rsn('admission.exempted', 'warn', { module: mod, version: first.version ?? U, runtime: rt }), ...unmetR], [rowEv, rEv], [rem('probe', 'remediation.probe', 'the exemption bypasses the declaration only; behaviour is still unproven', { module: mod })], EMPTY, at)
  const decBy: readonly InstallOrigin[] = first.declaredBy !== undefined && first.declaredBy.length > 0 ? first.declaredBy.filter((o) => o.field !== 'peerDependencies') : EMPTY
  const hasDec = decBy.length > 0, fields = hasDec ? [...new Set(decBy.map((o) => o.field))] : EMPTY, byNames = hasDec ? decBy.map((o) => o.name).join(', ') : ''
  const dis = (r: RowDeclaration) => rem('disable-entry', 'remediation.disable-entry', `disable row "${r.rowId}" in ${r.source} when ${mod} is no longer needed`, { id: r.rowId, owners: r.source })
  const disRem = one ? dis(first) : rows.map(dis)
  const shadowRem = hasDec ? [rem('remove-plugin', 'remediation.declared-by', `"${mod}" is in this profile because ${byNames} lists it under ${fields.join('/')}; moving it to peerDependencies (or removing the declaring plugin) removes the shadowing copy`, { module: mod, by: byNames })] : undefined
  const rs = !hasDec
    ? (unmetR.length === 1 ? [scopeR, unmetR[0]!] : [scopeR, ...dedupeBy(unmetR, reasonKey)])
    : dedupeBy([scopeR, rsn('admission.row-declared-by', 'info', { module: mod, by: decBy.map((o) => `${o.name}@${o.version ?? U}`).join(', '), fields: uniqSort(fields).join(', ') }), ...unmetR], reasonKey)
  const admEv = evd('admission', 'declared', `${mod}@${first.version ?? U}`, 'declared-range', at, adm.mode)
  const evs = hasDec ? [admEv, evd('install-origin', 'scanned', decBy[0]!.name, 'node_modules-scan', at, `${mod} copy declared by ${decBy.map((o) => `${o.name} (${o.field})`).join(', ')}`), rowEv, rEv] : [admEv, rowEv, rEv]
  const rems = denialRemediations(adm.unmet, rt, env.profile, subject, disRem, shadowRem, memo)
  return mkRaw(subject, env, 'blocked', 'high', rs, evs, one ? rems : dedupeBy(rems, (x) => `${x.kind}|${x.command ?? ''}|${x.note}`), EMPTY, at)
}

export function rowVerdictWithAdmission(env: EnvFingerprint, row: RowDeclaration, adm: AdmissionResult | undefined, at: S, rEv = rtEv(env, at), memo?: VerdictMemo): Verdict | null {
  const rt = env.dsh
  if (rt === null || rt.trim() === '') return null
  return rowGroupVerdict(env, rt, row.module, [row], row, at, rEv, undefined, adm, memo)
}

export function verdictsFromRowAdmission(input: RowAdmissionInput): readonly Verdict[] {
  const rt = input.env.dsh
  if (rt === null || rt.trim() === '' || input.rows.length === 0) return []
  const at = input.generatedAt, rEv = rtEv(input.env, at), rawEx = input.exemptions, ex = rawEx !== undefined && Object.keys(rawEx).length > 0 ? rawEx : undefined, memo = input.rows.length > 4 ? mkVerdictMemo() : undefined
  if (input.rows.length === 1) {
    const r = input.rows[0]!, v = rowGroupVerdict(input.env, rt, r.module, input.rows, r, at, rEv, ex)
    return v === null ? [] : [v]
  }
  const out: Verdict[] = [], grouped = new Map<S, RowDeclaration | RowDeclaration[]>(), mods: S[] = []
  let sorted = true, prev = ''
  for (const r of input.rows) {
    const m = r.module, cur = grouped.get(m)
    if (cur === undefined) {
      grouped.set(m, r)
      mods.push(m)
      if (sorted && mods.length > 1 && m < prev) sorted = false
      prev = m
    } else if (Array.isArray(cur)) cur.push(r)
    else grouped.set(m, [cur, r])
  }
  if (!sorted) mods.sort(compareAscii)
  for (const mod of mods) {
    const val = grouped.get(mod)!
    if (Array.isArray(val)) val.sort((a, x) => compareAscii(a.rowId, x.rowId))
    const rows = Array.isArray(val) ? val : [val]
    const v = rowGroupVerdict(input.env, rt, mod, rows, rows[0]!, at, rEv, ex, undefined, memo)
    if (v !== null) out.push(v)
  }
  return out
}

export function mergeVerdicts(verdicts: readonly Verdict[]): Verdict {
  if (verdicts.length === 0) throw new Error('mergeVerdicts requires at least one verdict')
  let w = verdicts[0]!
  for (let i = 1; i < verdicts.length; i++) if (RANK[verdicts[i]!.conclusion] > RANK[w.conclusion]) w = verdicts[i]!
  const all = <T>(f: (v: Verdict) => readonly T[]): T[] => verdicts.flatMap(f)
  return finish(w.subject, w.env, w.conclusion, w.confidence.level, all((v) => v.reasons), all((v) => v.evidence), all((v) => v.remediation), [...new Set(all((v) => v.missingEvidence))], w.generatedAt)
}

export const conclusionRank = (c: Conclusion): number => RANK[c]

export function renderVerdict(v: Verdict, locale: Locale): S {
  const s = v.subject, R = renderOrder(v.reasons), lines = [
    `[${v.conclusion.toUpperCase()}] ${s.name}${s.version === null ? '' : `@${s.version}`} — ${say(locale, `conclusion.${v.conclusion}`)}`,
    `  env      dsh ${v.env.dsh ?? U} · ${v.env.platform}/${v.env.arch} · profile ${v.env.profile}`,
    ...R.slice(0, 3).map((r) => `  reason   ${say(locale, r.messageId, r.params)}`),
  ]
  if (v.reasons.length > 3) lines.push(`  ...      ${say(locale, 'ui.more-reasons', { count: v.reasons.length - 3 })}`)
  for (const rm of v.remediation) lines.push(`  fix      [${rm.kind}] ${rm.messageId === undefined ? rm.note : say(locale, rm.messageId, rm.params)}${rm.command === undefined ? '' : ` -> ${rm.command}`}`)
  for (const m of v.missingEvidence) lines.push(`  missing  ${say(locale, m)}`)
  lines.push(`  evidence ${v.evidence.map((e) => `${e.tier}:${e.id}`).join(', ')}`)
  return lines.join('\n')
}

const sevRank = (s: ReasonSeverity) => (s === 'block' ? 3 : s === 'warn' ? 2 : 1)
function renderOrder(reasons: readonly Reason[]): readonly Reason[] {
  const sorted = [...reasons].sort((a, b) => sevRank(b.severity) - sevRank(a.severity))
  const idx = sorted.findIndex((r) => r.messageId === 'admission.row-scope')
  if (idx > 0) sorted.unshift(sorted.splice(idx, 1)[0]!)
  return sorted
}

function compatSurfacing(manifest: unknown, runtime: S | null, at: S, secondaryOnly: boolean): { reasons: readonly Reason[]; evidence: readonly Evidence[] } {
  const rd = judgeCompatChannel(manifest, runtime)
  if (rd === null) return { reasons: EMPTY, evidence: EMPTY }
  const { channel, standing } = rd, rt = runtime ?? 'unknown'
  const ev = evd('compat-channel', 'declared', 'manifest:dsh.compatibility', 'manifest-compat', at, standing === 'unknown' ? `${channel.claim} (no per-version statement for this runtime)` : `${channel.claim} → ${standing} against ${rt}`)
  if (standing === 'mismatch') return { reasons: [rsn('admission.compat-channel-mismatch', 'warn', { claim: channel.claim, runtime: rt })], evidence: [ev] }
  return { reasons: secondaryOnly ? [rsn('admission.compat-channel', 'info', { claim: channel.claim, runtime: rt })] : [], evidence: [ev] }
}

function registrySurfacing(drift: VersionDrift, subjectName: S, at: S): { reasons: readonly Reason[]; evidence: readonly Evidence[] } {
  const pub = drift.newestPublishedAt === null ? ' (publish date unknown)' : ` (published ${drift.newestPublishedAt.slice(0, 10)})`, spec = DRIFT[drift.standing]
  return {
    reasons: spec === undefined ? EMPTY : [rsn(spec.messageId, spec.severity, { latest: drift.latest ?? '—', newest: drift.newest ?? '—', published: pub })],
    evidence: [evd('registry-tags', 'measured-registry', `npm:${subjectName}`, 'registry-metadata', at, drift.detail)],
  }
}

function rangeShapeReasons(adm: AdmissionResult): readonly Reason[] {
  const out: Reason[] = []
  for (const r of adm.requirements) {
    const rd = judgeRangeShape(r.range)
    if (rd.shape === 'exact' || rd.shape === 'unbounded') out.push(rsn(`admission.range-${rd.shape === 'exact' ? 'exact-pin' : 'unbounded'}`, rd.shape === 'exact' ? 'info' : 'warn', { key: r.key, range: rd.range }))
  }
  return out
}

const unmetReason = (r: { key: S; range: S; failure: S | null }, runtime: S, memo?: VerdictMemo): Reason => {
  if (memo !== undefined) {
    const hit = memo.rsn.get(r)
    if (hit !== undefined) return hit
  }
  const f = r.failure
  const val = f !== null
    ? rsn(`admission.failure.${f}`, 'block', { range: r.range, runtime }, `admission-${f}`)
    : rsn(r.key === 'dsh' ? 'admission.unmet.engines' : 'admission.unmet.peer', 'block', { key: r.key, range: r.range, runtime }, r.key === 'dsh' ? 'admission-denied-engines' : 'admission-denied-peer')
  memo?.rsn.set(r, val)
  return val
}

function pushMemoRem(out: Remediation[], memo: VerdictMemo | undefined, key: S, kind: RemediationKind, id: S, note: S, p?: Readonly<Record<S, S | number>>): void {
  let x = memo?.rem.get(key)
  if (x === undefined) {
    x = rem(kind, id, note, p)
    memo?.rem.set(key, x)
  }
  out.push(x)
}

function denialRemediations(
  unmet: readonly { key: S; range: S; failure: S | null }[], runtime: S, profile: S, subject: VerdictSubject,
  disableRems?: Remediation | readonly Remediation[], removeRems?: readonly Remediation[], memo?: VerdictMemo,
): readonly Remediation[] {
  const target = subject.version === null ? subject.name : `${subject.name}@${subject.version}`
  if (memo !== undefined && memo.ap === '') {
    memo.ap = `dsh plugin --profile ${profile} allow-version `
    memo.as = ` --dsh-version ${runtime} --accept-risk`
  }
  const cmd = memo !== undefined ? `${memo.ap}${target}${memo.as}` : `dsh plugin --profile ${profile} allow-version ${target} --dsh-version ${runtime} --accept-risk`
  const allowRem: Remediation = { kind: 'allow-version', messageId: 'remediation.allow-version', note: 'explicit exemption for this exact plugin version and runtime version', command: cmd }
  const tk: object | S = memo === undefined ? ''
    : unmet.length === 1 ? unmet[0]!
    : unmet.length === 2 ? `${unmet[0]!.range}\0${unmet[0]!.failure ?? ''}\x01${unmet[1]!.range}\0${unmet[1]!.failure ?? ''}`
    : ''
  let tail = tk === '' ? undefined : memo!.tail.get(tk)
  if (tail === undefined) {
    let bad0: S | null = null, badSet: Set<S> | null = null, badCount = 0, older = 0, newerCount = 0, highest: S | null = null
    for (const r of unmet) {
      if (r.failure !== null) {
        badCount++
        if (bad0 === null) bad0 = r.failure
        else if (r.failure !== bad0) (badSet ??= new Set([bad0])).add(r.failure)
        continue
      }
      const { min, above } = fastMinGt(r.range, runtime)
      if (min !== null && above) {
        newerCount++
        if (highest === null || compareVerStr(min, highest) > 0) highest = min
      } else older++
    }
    const tOut: Remediation[] = []
    if (older > 0) pushMemoRem(tOut, memo, `d\0${older}`, 'downgrade-dsh', 'remediation.downgrade-dsh', `${older} requirement(s) exclude ${runtime}; either upgrade the plugin or stay on a runtime it declares`, { count: older, runtime })
    if (badCount > 0) {
      const fs = badSet !== null ? [...badSet].join(', ') : bad0!
      pushMemoRem(tOut, memo, `pu\0${badCount}\0${fs}`, 'pin-version', 'remediation.pin-version-unusable', `${badCount} declaration(s) are unusable (${fs}); install a build that declares a range including ${runtime}`, { count: badCount, failures: fs, runtime })
    } else pushMemoRem(tOut, memo, 'p', 'pin-version', 'remediation.pin-version', `install a plugin build whose declarations include ${runtime} (profile: ${profile})`, { runtime, profile })
    tOut.push(REM_PROBE_DENIED)
    if (newerCount > 0) pushMemoRem(tOut, memo, `u\0${newerCount}\0${highest ?? U}`, 'upgrade-dsh', 'remediation.upgrade-dsh', `${newerCount} requirement(s) need a newer DSH (highest lower bound: ${highest ?? U}); this profile runs ${runtime}`, { count: newerCount, runtime, highest: highest ?? U })
    tail = tOut
    if (tk !== '') memo!.tail.set(tk, tail)
  }
  const hasRem = removeRems !== undefined && removeRems.length > 0
  if (disableRems === undefined && !hasRem) return [allowRem, ...tail]
  if (disableRems !== undefined && !hasRem && !Array.isArray(disableRems)) return [allowRem, disableRems as Remediation, ...tail]
  const remIdx = hasRem ? tail.indexOf(REM_PROBE_DENIED) + 1 : tail.length
  const mid = disableRems === undefined ? EMPTY : Array.isArray(disableRems) ? disableRems : [disableRems as Remediation]
  return [allowRem, ...mid, ...tail.slice(0, remIdx), ...(removeRems ?? EMPTY), ...tail.slice(remIdx)]
}

function reasonKey(r: Reason): S {
  const p = r.params
  if (p === undefined) return r.code
  const ks = Object.keys(p)
  if (ks.length === 0) return r.code
  if (ks.length === 1) return `${r.code}\u0000${ks[0]!}=${String(p[ks[0]!])}`
  if (ks.length === 2) {
    const a = ks[0]!, b = ks[1]!
    return a <= b ? `${r.code}\u0000${a}=${String(p[a])}\u0000${b}=${String(p[b])}` : `${r.code}\u0000${b}=${String(p[b])}\u0000${a}=${String(p[a])}`
  }
  ks.sort(compareAscii)
  let out = r.code
  for (const k of ks) out += `\u0000${k}=${String(p[k])}`
  return out
}

function finish(
  subject: VerdictSubject, env: EnvFingerprint, conclusion: Conclusion, level: Confidence['level'],
  reasons: readonly Reason[], evidence: readonly Evidence[], remediation: readonly Remediation[], missingEvidence: readonly S[], generatedAt: S,
): Verdict {
  const rm = dedupeBy(remediation, (x) => `${x.kind}|${x.command ?? ''}|${x.note}`)
  if (rm.length > 1) rm.sort((a, b) => compareAscii(a.kind, b.kind) || compareAscii(a.note, b.note))
  return {
    schemaVersion: 1, subject, env, conclusion, confidence: { level, basis: 'declared' },
    reasons: dedupeBy(reasons, reasonKey), evidence: dedupeBy(evidence, (e) => e.id), remediation: rm,
    missingEvidence: missingEvidence.length > 1 ? [...missingEvidence].sort(compareAscii) : [...missingEvidence], generatedAt,
  }
}

function dedupeBy<T>(items: readonly T[], keyOf: (item: T) => S): T[] {
  if (items.length <= 1) return [...items]
  if (items.length === 2) return items[0] === items[1] || keyOf(items[0]!) === keyOf(items[1]!) ? [items[0]!] : [items[0]!, items[1]!]
  const seen = new Set<S>(), out: T[] = []
  for (const x of items) {
    const k = keyOf(x)
    if (!seen.has(k)) {
      seen.add(k)
      out.push(x)
    }
  }
  return out
}

export const reasonOrder = (): readonly Reason[] => []

export type CompatRelease = Readonly<{ version: S; status: S }>
export type CompatChannel = Readonly<{ claim: S; pinned: S | null; releases: readonly CompatRelease[]; profiles: readonly S[] }>
export type CompatStanding = 'match' | 'mismatch' | 'unknown'
export type CompatReading = Readonly<{ channel: CompatChannel; standing: CompatStanding }>
const OK_STATUS = new Set(['compatible', 'ok', 'supported', 'yes', 'true'])

export function readCompatChannel(manifest: unknown): CompatChannel | null {
  const dsh = isRecord(manifest) ? manifest['dsh'] : null, c = isRecord(dsh) ? dsh['compatibility'] : null
  if (!isRecord(c)) return null
  const rp = c['dsh'], pinned = typeof rp === 'string' && rp.trim() !== '' ? rp.trim() : null, rels: CompatRelease[] = []
  if (isRecord(c['dshReleases'])) {
    for (const [v, val] of Object.entries(c['dshReleases'])) if (typeof val === 'string' && val.trim() !== '') rels.push({ version: v, status: val.trim() })
    rels.sort((a, b) => compareAscii(a.version, b.version))
  }
  const profs = Array.isArray(c['profiles']) ? c['profiles'].filter((v): v is S => typeof v === 'string' && v.trim() !== '').map((v) => v.trim()).sort(compareAscii) : []
  if (pinned === null && rels.length === 0 && profs.length === 0) return null
  const claim = pinned !== null ? `dsh ${pinned}` : rels.length > 0 ? `dshReleases ${rels.map((r) => `${r.version}: ${r.status}`).join(', ')}` : `profiles ${profs.join(', ')}`
  return { claim, pinned, releases: rels, profiles: profs }
}

export function judgeCompatChannel(manifest: unknown, runtime: S | null): CompatReading | null {
  const ch = readCompatChannel(manifest)
  if (ch === null) return null
  if (runtime === null || runtime.trim() === '') return { channel: ch, standing: U }
  const w = normSemver(runtime), ex = ch.releases.find((r) => normSemver(r.version) === w)
  if (ex !== undefined) return { channel: ch, standing: OK_STATUS.has(ex.status.toLowerCase()) ? 'match' : 'mismatch' }
  return { channel: ch, standing: ch.pinned !== null ? (evaluateRange(ch.pinned, runtime).satisfied ? 'match' : 'mismatch') : U }
}

export type RegistryFacts = Readonly<{ latest: S | null; next: S | null; versions: readonly S[]; publishedAt?: Readonly<Record<S, S>>; deprecated?: readonly S[] }>
export type DriftStanding = 'none' | 'latest-behind' | 'prerelease-ahead' | 'latest-missing' | 'latest-unpublished' | 'latest-deprecated' | 'unknown'
export type VersionDrift = Readonly<{ latest: S | null; next: S | null; newest: S | null; newestStable: S | null; newestPublishedAt: S | null; standing: DriftStanding; detail: S }>
export type RangeShape = 'exact' | 'unbounded' | 'bounded' | 'unusable' | 'absent'
export type RangeShapeReading = Readonly<{ shape: RangeShape; range: S }>

const isPre = (v: S): boolean => {
  const t = getTuple(v)
  return t !== null ? t.pre !== null : (prerelease(v)?.length ?? 0) > 0
}
const hasVer = (v: S): boolean => getTuple(v) !== null || valid(v) !== null
const EXACT_SHAPE = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, SHAPE_CACHE = new Map<S, RangeShapeReading>()

export function judgeVersionDrift(facts: RegistryFacts): VersionDrift {
  const dep = new Set((facts.deprecated ?? []).map(normSemver)), vv = facts.versions.filter(hasVer), kn = vv.filter((v) => !dep.has(normSemver(v)))
  const base = { latest: facts.latest, next: facts.next, newest: null as S | null, newestStable: null as S | null, newestPublishedAt: null as S | null }
  if (kn.length === 0) return { ...base, standing: U, detail: vv.length === 0 ? 'no published version is valid semver' : 'every published version is deprecated' }
  const sorted = rsort([...kn]), newest = sorted[0] ?? null, stable = sorted.find((v) => !isPre(v)) ?? null
  const out = { ...base, newest, newestStable: stable, newestPublishedAt: newest === null ? null : (facts.publishedAt?.[newest] ?? null) }
  const ret = (standing: DriftStanding, detail: S): VersionDrift => ({ ...out, standing, detail }), lat = facts.latest
  if (lat === null) return ret('latest-missing', 'no "latest" dist-tag is published')
  if (!hasVer(lat)) return ret(U, `"latest" tag value "${lat}" is not a valid version`)
  const pub = new Set(vv.map(normSemver)), nLat = normSemver(lat), none = `"latest" points at the newest published build (${lat})`
  if (!pub.has(nLat)) return ret('latest-unpublished', `"latest" names ${lat}, which is not in the published version list`)
  if (dep.has(nLat)) return ret('latest-deprecated', `"latest" points at ${lat}, which the author deprecated`)
  if (isPre(lat)) return newest !== null && compareVerStr(newest, lat) > 0 ? ret('latest-behind', `"latest" is ${lat} but ${newest} is already published`) : ret('none', none)
  if (stable !== null && compareVerStr(stable, lat) > 0) return ret('latest-behind', `"latest" is ${lat} but ${stable} is already published`)
  return newest !== null && compareVerStr(newest, lat) > 0 ? ret('prerelease-ahead', `"latest" stays on the stable build ${lat}; a newer prerelease ${newest} is published`) : ret('none', none)
}

export function judgeRangeShape(range: unknown): RangeShapeReading {
  if (typeof range !== 'string' || range.trim() === '') return { shape: 'absent', range: typeof range === 'string' ? range : '' }
  const hit = SHAPE_CACHE.get(range)
  if (hit !== undefined) return hit
  const val = range.trim(), peeled = val.replace(/^=\s*/, ''), normR = val.startsWith('workspace:') || EXACT_SHAPE.test(peeled) ? null : validRange(peeled)
  const shape: RangeShape = val.startsWith('workspace:') ? 'unusable' : EXACT_SHAPE.test(peeled) ? 'exact' : normR === null ? 'unusable' : normR.split('||').every((arm) => {
    const a = arm.trim()
    return a.includes('<') || EXACT_SHAPE.test(a.replace(/^=\s*/, ''))
  }) ? 'bounded' : 'unbounded'
  const res: RangeShapeReading = { shape, range: val }
  if (SHAPE_CACHE.size >= 4096) SHAPE_CACHE.clear()
  SHAPE_CACHE.set(range, res)
  return res
}

export type CopyLocation = Readonly<{ path: S; version: S | null; scope: 'profile' | 'shared' | 'nested'; linked?: boolean }>
export type DuplicateCopy = Readonly<{ name: S; copies: readonly CopyLocation[]; kind: 'different-versions' | 'same-version'; surface?: boolean }>
export type DuplicateCopyInput = Readonly<{ env: EnvFingerprint; duplicates: readonly DuplicateCopy[]; generatedAt: S }>
const byVersion = (a: S, b: S): number => { try { return compareVerStr(a, b) } catch { return compareAscii(a, b) } }

export function verdictsFromDuplicateCopies(input: DuplicateCopyInput): readonly Verdict[] {
  const out: Verdict[] = []
  for (const d of [...input.duplicates].sort((a, b) => compareAscii(a.name, b.name))) {
    if (d.surface === false || d.copies.length < 2) continue
    const known = [...new Set(d.copies.map((c) => c.version).filter((v): v is S => v !== null))]
    if (known.length < 2) continue
    const vs = known.sort(byVersion), unk = d.copies.filter((c) => c.version === null).length, vers = vs.join(' vs '), cp = d.copies
    out.push({
      schemaVersion: 1, subject: { name: d.name, version: vs.at(-1) ?? null, kind: 'plugin' }, env: input.env,
      conclusion: 'risky', confidence: { level: 'high', basis: 'scanned' },
      reasons: [rsn('collision.duplicate-copy', 'warn', { name: d.name, versions: vers, paths: cp.map((c) => `${c.scope}:${c.path}`).join(' | ') }, 'collision-duplicate-copy')],
      evidence: cp.map((c, idx) => evd(`copy-${idx + 1}`, 'scanned', c.path, 'node_modules-scan', input.generatedAt, `${c.scope} copy @ ${c.version ?? U}`)),
      remediation: [
        rem('pin-version', 'remediation.duplicate-copy', `keep one copy of "${d.name}" in the profile (the copies are at ${cp.map((c) => `${c.scope}:${c.version ?? U}`).join(', ')}); a delegating plugin should declare it under peerDependencies instead of dependencies${unk > 0 ? `; ${unk} copy has no readable version, so the pair is reported from the known ones only` : ''}`, { name: d.name, versions: vers }),
        rem('report', 'remediation.report', 'two physical copies of one module can evaluate its module-level state twice (identity split), which fails only at call time'),
      ],
      missingEvidence: EMPTY, generatedAt: input.generatedAt,
    })
  }
  return out
}
