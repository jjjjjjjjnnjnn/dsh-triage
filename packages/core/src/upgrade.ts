/** Upgrade impact judgement. */

import { prerelease, valid } from 'semver'
import type { AdmissionMode, AdmissionResult, AdmissionStatus, Requirement } from './admission.js'
import { compareVerStr, evaluateAdmission, getTuple } from './admission.js'
import { say, type Locale } from './messages.js'
import { compareAscii } from './result.js'
import type { EnvFingerprint, Evidence, Reason, Remediation, Verdict } from './types.js'
import { mkVerdictMemo, rowVerdictWithAdmission, rtEv, verdictFromAdmission, type RegistryFacts, type RowDeclaration, type VerdictMemo } from './verdict.js'

type S = string
export const UPGRADE_BUCKETS = ['would-be-denied', 'cannot-tell', 'improved', 'likely-fine'] as const
export type UpgradeBucket = (typeof UPGRADE_BUCKETS)[number]
export type UpgradeCause = 'target-denied' | 'unusable-declaration' | 'no-declaration' | 'not-installed' | 'runtime-unknown' | 'denied-now-admitted-then' | 'admitted-at-target'
export type UpgradeStandingStatus = AdmissionStatus | 'not-installed' | 'invalid-runtime' | null
export type UpgradeRelation = 'same' | 'newer' | 'older' | 'unknown'
export type UpgradeStanding = Readonly<{ runtime: S | null; status: UpgradeStandingStatus; mode: AdmissionMode | null; unmet: readonly Requirement[] }>
export type UpgradeBundleInput = Readonly<{ name: S; version: S | null; manifest: unknown | null }>
export type UpgradeRegistryFact = Readonly<{ package: S; version: S; declaredRange: S; admitsTarget: boolean; publishedAt?: S | null }>
export type UpgradeRegistryFailure = Readonly<{ package: S; code: S; detail: S }>
export type UpgradeRegistryNote = Readonly<{ annotation_only: true; tier: 'measured-registry'; package: S; version: S; declared_range: S; admits_target: boolean; published_at: S | null; note_id: 'upgrade.registry-annotation' }>
export type UpgradeCounts = Readonly<{ bundles: number; rows: number; would_be_denied: number; cannot_tell: number; improved: number; likely_fine: number; total: number }>
export type UpgradeUnit = Readonly<{ id: S; kind: 'bundle' | 'row'; name: S; version: S | null; row_ids: readonly S[]; source: S | null; bucket: UpgradeBucket; cause: UpgradeCause; already_denied_at_current: boolean; current: UpgradeStanding; target: UpgradeStanding; remediation: readonly Remediation[]; reasons: readonly Reason[]; missing_evidence: readonly S[]; verdict: Verdict | null; suggestions: readonly UpgradeRegistryNote[] }>
export type UpgradeImpact = Readonly<{ schema_version: 1; profile: S; profile_source: 'live' | 'snapshot'; current: S | null; current_valid: boolean; target: S; target_valid: true; target_relation: UpgradeRelation; buckets: readonly UpgradeBucket[]; counts: UpgradeCounts; units: readonly UpgradeUnit[]; registry: Readonly<{ consulted: boolean; facts: number; failures: readonly UpgradeRegistryFailure[] }>; generated_at: S }>
export type UpgradeJudgement = Readonly<{ ok: true; impact: UpgradeImpact } | { ok: false; code: 'invalid-target'; detail: S; target: S }>
export type UpgradeImpactInput = Readonly<{ env: EnvFingerprint; target: S; bundles: readonly UpgradeBundleInput[]; rows: readonly RowDeclaration[]; generatedAt: S; profileSource?: 'live' | 'snapshot'; registry?: readonly UpgradeRegistryFact[]; registryFailures?: readonly UpgradeRegistryFailure[] }>

const B_RANK: Readonly<Record<UpgradeBucket, number>> = { 'would-be-denied': 0, 'cannot-tell': 1, improved: 2, 'likely-fine': 3 }
const FIX_PRIO: readonly Remediation['kind'][] = ['pin-version', 'disable-entry', 'downgrade-dsh', 'upgrade-dsh', 'allow-version', 'probe', 'report', 'remove-plugin']
const C_KEY: Readonly<Record<UpgradeBucket, keyof UpgradeCounts>> = { 'would-be-denied': 'would_be_denied', 'cannot-tell': 'cannot_tell', improved: 'improved', 'likely-fine': 'likely_fine' }

export function upgradeTargetProblem(target: S): S | null {
  const t = target.trim()
  if (t === '') return 'target must be an exact semver version; got an empty string'
  return validVer(t) ? null : `target must be an exact semver version (got "${target}"); only next/latest resolve from npm`
}

export function judgeUpgradeImpact(input: UpgradeImpactInput): UpgradeJudgement {
  const problem = upgradeTargetProblem(input.target)
  if (problem !== null) return { ok: false, code: 'invalid-target', detail: problem, target: input.target }
  const { env, generatedAt } = input, target = input.target.trim(), current = env.dsh === null || env.dsh.trim() === '' ? null : env.dsh.trim()
  const currentValid = current !== null && validVer(current)
  const targetEnv: EnvFingerprint = { ...env, dsh: target }, tEv = rtEv(targetEnv, generatedAt), facts = input.registry ?? [], fails = input.registryFailures ?? []
  const memo = input.bundles.length + input.rows.length > 4 ? mkVerdictMemo() : undefined
  const bs: Record<UpgradeBucket, UpgradeUnit[]> = { 'would-be-denied': [], 'cannot-tell': [], improved: [], 'likely-fine': [] }
  const addU = (raw: UpgradeUnit) => {
    const u = facts.length > 0 ? { ...raw, suggestions: notesFor(raw, facts) } : raw
    bs[u.bucket].push(u)
  }
  for (const b of input.bundles) addU(buildUnit(`bundle:${b.name}`, 'bundle', b.name, b.version, [], null, b.manifest, null, targetEnv, current, currentValid, generatedAt, tEv, memo))
  for (const r of input.rows) addU(buildUnit(`row:${r.rowId}`, 'row', r.module, r.version, [r.rowId], r.source, r.manifest, r, targetEnv, current, currentValid, generatedAt, tEv, memo))
  const cmpInB = (l: UpgradeUnit, r: UpgradeUnit): number =>
    (l.kind === r.kind ? 0 : l.kind === 'bundle' ? -1 : 1) || compareAscii(l.name, r.name) || compareAscii(l.version ?? '', r.version ?? '') || compareAscii(l.id, r.id)
  for (const k of UPGRADE_BUCKETS) if (bs[k].length > 1) bs[k].sort(cmpInB)
  const units = bs['would-be-denied'].concat(bs['cannot-tell'], bs.improved, bs['likely-fine'])
  const counts: UpgradeCounts = {
    bundles: input.bundles.length, rows: input.rows.length,
    would_be_denied: bs['would-be-denied'].length, cannot_tell: bs['cannot-tell'].length, improved: bs.improved.length, likely_fine: bs['likely-fine'].length, total: units.length,
  }
  const rel: UpgradeRelation = !currentValid ? 'unknown' : current === target ? 'same' : compareVerStr(target, current!) > 0 ? 'newer' : compareVerStr(target, current!) < 0 ? 'older' : 'same'
  return {
    ok: true,
    impact: {
      schema_version: 1, profile: env.profile, profile_source: input.profileSource ?? 'live', current, current_valid: currentValid,
      target, target_valid: true, target_relation: rel, buckets: UPGRADE_BUCKETS, counts, units,
      registry: { consulted: facts.length > 0 || fails.length > 0, facts: facts.length, failures: fails.length === 0 ? [] : [...fails].sort((a, b) => compareAscii(a.package, b.package) || compareAscii(a.code, b.code)) },
      generated_at: generatedAt,
    },
  }
}

function buildUnit(id: S, kind: 'bundle' | 'row', name: S, version: S | null, row_ids: readonly S[], source: S | null, manifest: unknown | null, row: RowDeclaration | null, targetEnv: EnvFingerprint, current: S | null, currentValid: boolean, at: S, tEv: Evidence, memo?: VerdictMemo): UpgradeUnit {
  const rt = targetEnv.dsh ?? '', ca = manifest !== null && currentValid ? evaluateAdmission(manifest, current!) : null
  const cur: UpgradeStanding = manifest === null ? { runtime: current, status: 'not-installed', mode: null, unmet: [] }
    : current === null ? { runtime: null, status: null, mode: null, unmet: [] } : ca === null ? { runtime: current, status: 'invalid-runtime', mode: null, unmet: [] } : { runtime: current, status: ca.status, mode: ca.mode, unmet: ca.unmet }
  if (manifest === null) {
    const v = row === null ? null : rowVerdictWithAdmission(targetEnv, row, undefined, at, tEv, memo)
    return { id, kind, name, version, row_ids, source, bucket: 'cannot-tell', cause: 'not-installed', already_denied_at_current: false, current: cur, target: { runtime: rt, status: 'not-installed', mode: null, unmet: [] }, remediation: v?.remediation ?? [], reasons: v?.reasons ?? [], missing_evidence: v === null ? ['missing.admission'] : v.missingEvidence, verdict: v, suggestions: [] }
  }
  const ta = evaluateAdmission(manifest, rt), ts: UpgradeStanding = { runtime: rt, status: ta.status, mode: ta.mode, unmet: ta.unmet }, st = ta.status
  const ver = st === 'indeterminate' ? null : verdictAt(kind, name, version, targetEnv, at, row, ta, tEv, memo)
  const imp = st === 'admitted' && cur.status === 'denied' && cur.unmet.some((r) => r.failure === null)
  const bucket: UpgradeBucket = st === 'indeterminate' || st === 'unconstrained' ? 'cannot-tell' : st === 'denied' ? 'would-be-denied' : imp ? 'improved' : 'likely-fine'
  const cause: UpgradeCause = st === 'indeterminate' ? 'runtime-unknown' : st === 'unconstrained' ? 'no-declaration' : st === 'denied' ? (ta.unmet.length > 0 && ta.unmet.every((r) => r.failure !== null) ? 'unusable-declaration' : 'target-denied') : imp ? 'denied-now-admitted-then' : 'admitted-at-target'
  const missing_evidence: readonly S[] = st === 'indeterminate' ? ['missing.runtime'] : st === 'unconstrained' ? ver!.missingEvidence : []
  return { id, kind, name, version, row_ids, source, bucket, cause, already_denied_at_current: cur.status === 'denied', current: cur, target: ts, remediation: ver?.remediation ?? [], reasons: ver?.reasons ?? [], missing_evidence, verdict: ver, suggestions: [] }
}

function verdictAt(kind: 'bundle' | 'row', name: S, version: S | null, targetEnv: EnvFingerprint, generatedAt: S, row: RowDeclaration | null, admission: AdmissionResult, tEv: Evidence, memo?: VerdictMemo): Verdict {
  if (kind === 'row' && row !== null && (admission.status === 'denied' || admission.status === 'unconstrained')) {
    const rv = rowVerdictWithAdmission(targetEnv, row, admission, generatedAt, tEv, memo)
    if (rv !== null) return rv
  }
  return verdictFromAdmission({ subject: { name, version, kind: kind === 'row' ? 'entry' : 'plugin' }, env: targetEnv, admission, generatedAt }, tEv, memo)
}

const cmpVerDesc = (a: S, b: S): number => compareVerStr(b, a)

export function registryFactFor(input: { readonly packageName: S; readonly versions: ReadonlyMap<S, unknown>; readonly target: S; readonly publishedAt?: Readonly<Record<S, S>> | null }): UpgradeRegistryFact | null {
  if (upgradeTargetProblem(input.target) !== null) return null
  const target = input.target.trim(), cands = [...input.versions.entries()].filter((e): e is [S, unknown] => validVer(e[0])).sort((a, b) => cmpVerDesc(a[0], b[0])), newest = cands[0]
  if (newest === undefined) return null
  const admCand = cands.find(([, m]) => evaluateAdmission(m, target).status === 'admitted'), chosen = admCand ?? newest, reqs = evaluateAdmission(chosen[1], target).requirements
  const shown = reqs.slice(0, 3).map((r) => (r.key === 'dsh' ? `engines.dsh ${r.range}` : `${r.key}@${r.range}`)), rest = reqs.length - shown.length
  return { package: input.packageName, version: chosen[0], declaredRange: reqs.length === 0 ? 'no declaration' : rest > 0 ? `${shown.join(' & ')} (+${rest} more)` : shown.join(' & '), admitsTarget: admCand !== undefined, publishedAt: input.publishedAt?.[chosen[0]] ?? null }
}

function notesFor(unit: UpgradeUnit, facts: readonly UpgradeRegistryFact[]): readonly UpgradeRegistryNote[] {
  if (facts.length === 0 || (unit.bucket !== 'would-be-denied' && unit.bucket !== 'cannot-tell')) return []
  return facts.filter((f) => f.package === unit.name)
    .map((f): UpgradeRegistryNote => ({ annotation_only: true, tier: 'measured-registry', package: f.package, version: f.version, declared_range: f.declaredRange, admits_target: f.admitsTarget, published_at: f.publishedAt ?? null, note_id: 'upgrade.registry-annotation' }))
    .sort((a, b) => {
      const lv = validVer(a.version), rv = validVer(b.version)
      return lv && rv ? cmpVerDesc(a.version, b.version) : lv !== rv ? (lv ? -1 : 1) : compareAscii(b.version, a.version)
    })
}

export const compareUnits = (l: UpgradeUnit, r: UpgradeUnit): number =>
  B_RANK[l.bucket] - B_RANK[r.bucket] || (l.kind === r.kind ? 0 : l.kind === 'bundle' ? -1 : 1) || compareAscii(l.name, r.name) || compareAscii(l.version ?? '', r.version ?? '') || compareAscii(l.id, r.id)

export function renderUpgradeImpact(impact: UpgradeImpact, locale: Locale): S {
  const s = (id: S, p?: Record<S, S | number>) => say(locale, id, p), { target, current, profile, profile_source, counts } = impact, cur = current ?? 'unknown'
  const lines = [s('upgrade.header', { target, units: counts.total, bundles: counts.bundles, rows: counts.rows }), s(`upgrade.relation.${impact.target_relation}`, { target, current: cur }), s('upgrade.profile-scope', { profile, source: profile_source }), s('upgrade.admitted-only', { target })]
  if (counts.total === 0) return `${lines.join('\n')}\n\n${s('upgrade.nothing-sampled', { profile })}\n`
  const prio = (k: Remediation['kind']) => {
    const i = FIX_PRIO.indexOf(k)
    return i === -1 ? FIX_PRIO.length : i
  }
  for (const b of impact.buckets) {
    const us = impact.units.filter((u) => u.bucket === b), n = counts[C_KEY[b]]
    lines.push('', s(`upgrade.bucket.${b}`, { count: n, target }))
    for (const u of us.slice(0, 20)) {
      lines.push(`  ${u.id}${u.version === null ? '' : `  ${u.name}@${u.version}`}`)
      if (u.cause === 'unusable-declaration') lines.push(`    ${s('upgrade.unusable-declaration', { target })}`)
      if (u.already_denied_at_current) lines.push(`    ${s('upgrade.already-denied', { current: cur })}`)
      for (const l of unitBlockAndNow(u, locale)) lines.push(`    ${l}`)
      for (const m of u.missing_evidence) lines.push(`    missing ${s(m)}`)
      const fixes = [...u.remediation].sort((a, x) => prio(a.kind) - prio(x.kind) || compareAscii(a.note, x.note))
      for (const f of fixes.slice(0, 2)) lines.push(`    fix     [${f.kind}] ${f.messageId === undefined ? f.note : s(f.messageId, f.params)}`)
      if (fixes.length > 2) lines.push(`    …       ${s('upgrade.more-fixes', { count: fixes.length - 2 })}`)
      for (const g of u.suggestions) lines.push(`    ${s('upgrade.registry-annotation', { package: g.package, version: g.version, range: g.declared_range, target, verdict: g.admits_target ? 'admitted' : 'denied' })}`)
    }
    if (n > 20) lines.push(`  ${s('upgrade.more-units', { count: n - 20 })}`)
  }
  for (const f of impact.registry.failures) lines.push(`registry ${f.package}: ${f.code} (${f.detail})`)
  return `${lines.join('\n')}\n`
}

function unitBlockAndNow(u: UpgradeUnit, loc: Locale, max = Infinity, reasonPfx = 'reason  ', nowPfx = 'now     '): S[] {
  const out: S[] = []
  for (const r of u.reasons.filter((x) => x.severity === 'block').slice(0, max)) out.push(`${reasonPfx}${say(loc, r.messageId, r.params)}`)
  if (u.bucket === 'improved') for (const q of u.current.unmet.slice(0, max)) out.push(`${nowPfx}${say(loc, q.key === 'dsh' ? 'admission.unmet.engines' : 'admission.unmet.peer', { key: q.key, range: q.range, runtime: u.current.runtime ?? 'unknown' })}`)
  return out
}

export const hasNewDenials = (impact: UpgradeImpact): boolean => impact.counts.would_be_denied > 0

export const DIST_TAG_TARGETS = ['next', 'latest'] as const
export type DistTagTarget = (typeof DIST_TAG_TARGETS)[number]
export const DIST_TAG_PACKAGE = '@deepseek-ai/dsh'
export type DistTagResolution =
  | { readonly ok: true; readonly tag: DistTagTarget; readonly version: S }
  | { readonly ok: false; readonly code: 'not-a-tag' | 'tag-missing' | 'tag-not-exact'; readonly detail: S }

export const distTagTargetOf = (requested: S): DistTagTarget | null => {
  const n = requested.trim().toLowerCase()
  return (DIST_TAG_TARGETS as readonly S[]).includes(n) ? (n as DistTagTarget) : null
}

export function resolveDistTagTarget(input: { readonly requested: S; readonly distTags: Readonly<Record<S, S>> }): DistTagResolution {
  const tag = distTagTargetOf(input.requested)
  if (tag === null) return { ok: false, code: 'not-a-tag', detail: `"${input.requested.trim()}" is not a dist-tag target; only ${DIST_TAG_TARGETS.join(' / ')} are resolved from the registry` }
  const value = input.distTags[tag]
  if (typeof value !== 'string' || value.trim() === '') {
    const known = Object.keys(input.distTags).sort(compareAscii).join(', ')
    return { ok: false, code: 'tag-missing', detail: known === '' ? `${DIST_TAG_PACKAGE} publishes no dist-tags at all, so "${tag}" cannot be resolved` : `${DIST_TAG_PACKAGE} publishes no "${tag}" dist-tag (it has: ${known})` }
  }
  const trimmed = value.trim()
  return valid(trimmed) !== trimmed
    ? { ok: false, code: 'tag-not-exact', detail: `dist-tag "${tag}" points at "${value}", which is not an exact version string (ranges and normalised forms are refused)` }
    : { ok: true, tag, version: trimmed }
}

export type UpdateOrderVerdict = 'trap' | 'no-trap' | 'no-candidate' | 'unmeasured'
export type UpdateOrderCandidate = Readonly<{ version: S; publishedAt: S; daysOlder: number }>
export type UpdateOrder = Readonly<{ verdict: UpdateOrderVerdict; installed: S; installedPublishedAt: S | null; candidate: UpdateOrderCandidate | null; latestLags: boolean; detail: S }>
const DAY_MS = 86_400_000, validVer = (v: S): boolean => getTuple(v) !== null || valid(v) !== null
function newestOf(versions: readonly S[]): S | null {
  let newest: S | null = null
  for (const v of versions) if (validVer(v) && (newest === null || compareVerStr(v, newest) > 0)) newest = v
  return newest
}

export function judgeUpdateOrder(facts: RegistryFacts, installed: S): UpdateOrder {
  const times = facts.publishedAt ?? {}, newest = newestOf(facts.versions)
  const latestLags = facts.latest !== null && validVer(facts.latest) && newest !== null && compareVerStr(newest, facts.latest) > 0
  const ret = (verdict: UpdateOrderVerdict, detail: S, candidate: UpdateOrderCandidate | null = null): UpdateOrder =>
    ({ verdict, installed, installedPublishedAt: times[installed] ?? null, candidate, latestLags, detail })
  if (!validVer(installed)) return ret('unmeasured', `"${installed}" is not an exact version, so publish order cannot be compared`)
  const iPub = times[installed]
  if (iPub === undefined) return ret('unmeasured', 'the registry has no publish time for the installed version')
  const above = facts.versions.filter((v) => validVer(v) && compareVerStr(v, installed) > 0)
  if (above.length === 0) return ret('no-candidate', 'no published version has a higher semver than the installed one')
  const hi = newestOf(above)!, cPub = times[hi]
  if (cPub === undefined) return ret('unmeasured', `the registry has no publish time for ${hi}`)
  const iAt = Date.parse(iPub), cAt = Date.parse(cPub)
  if (Number.isNaN(iAt) || Number.isNaN(cAt)) return ret('unmeasured', 'a publish time could not be parsed as an instant')
  const ht = getTuple(hi), isPreHi = ht !== null ? ht.pre !== null : (prerelease(hi)?.length ?? 0) > 0
  const daysOlder = Math.round(((iAt - cAt) / DAY_MS) * 10) / 10, pre = isPreHi ? ' (prerelease)' : ''
  return ret(daysOlder > 0 ? 'trap' : 'no-trap', daysOlder > 0 ? `a semver-only comparison would offer ${hi}${pre}, published ${daysOlder} day(s) before the installed ${installed}` : `the highest semver above ${installed} was published later, so semver order and publish order agree`, { version: hi, publishedAt: cPub, daysOlder })
}

export const MAX_UNITS_PER_BUCKET = 8
export type UpgradeCardOptions = Readonly<{ locale: Locale; redactRoots?: readonly S[]; command?: S }>
const B_COPY: Readonly<Record<UpgradeBucket, readonly [S, S, S, S]>> = {
  'would-be-denied': ['升上去会被摘掉', '目标版本的 admission 会拒绝这一行/包', 'would be dropped', 'the target build denies this row/package'],
  'cannot-tell': ['判不了', '声明不足或目标还没发布，证据不够', 'cannot tell', 'not enough declaration evidence'],
  improved: ['今天被拒、目标放行', '今天是坏的，目标版本会放行它', 'denied today, admitted at target', 'broken now, the target admits it'],
  'likely-fine': ['声明上不冲突', '不等于升级后能跑，只表示没有声明冲突', 'no declared conflict', 'not a promise that it runs after the upgrade'],
}
const REL_COPY: Readonly<Record<UpgradeImpact['target_relation'], readonly [S, S]>> = {
  same: ['等于当前', 'equal to current'], newer: ['比当前新', 'newer than current'], older: ['比当前旧', 'older than current'], unknown: ['无法判断新旧', 'unknown relation'],
}

export function scrubCardText(text: S, roots: readonly S[] = []): S {
  let out = text
  for (const r of roots) if (r !== '') for (const v of [r, r.replaceAll('\\', '/'), r.replaceAll('/', '\\')]) out = out.split(v).join('<path>')
  return out.replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"'`]+(\.[^\\/\s"'`]+)?(?:[\\/][^\s"'`]*)?/g, '<path>').replace(/\/(?:home|Users)\/[^/\s"'`]+(?:\/[^\s"'`]*)?/g, '<path>')
}

export function renderUpgradeCard(impact: UpgradeImpact, opts: UpgradeCardOptions): S {
  const { locale: loc } = opts, zh = loc === 'zh', c = impact.counts, cmd = opts.command ?? `dsh-triage upgrade --to ${impact.target} --card`, bi = zh ? 0 : 2, mi = zh ? 1 : 3
  const t = (z: S, e: S) => (zh ? z : e), rel = REL_COPY[impact.target_relation][zh ? 0 : 1], cur = impact.current ?? 'unknown'
  const lines = [
    `# ${t('升级日', 'Upgrade day')} · ${impact.target}`, '',
    t(`**${impact.profile}：${c.total} 个单元（${c.bundles} bundle + ${c.rows} 行）升到 ${impact.target} → ${c.would_be_denied} 会被拒 · ${c.cannot_tell} 判不了 · ${c.improved} 会变好 · ${c.likely_fine} 像没事**`,
      `**${impact.profile}: ${c.total} unit(s) (${c.bundles} bundle + ${c.rows} row) against ${impact.target} → ${c.would_be_denied} would be denied · ${c.cannot_tell} cannot tell · ${c.improved} would improve · ${c.likely_fine} look fine**`), '',
    t(`> profile \`${impact.profile}\`（${impact.profile_source}）· 当前 ${cur} · 目标${rel}`, `> profile \`${impact.profile}\` (${impact.profile_source}) · current ${cur} · target is ${rel}`),
    t('> 判的是**声明层**：只看「声明区间 vs 目标运行时」，不是运行期实测。', '> This judges the **declaration layer**: declared ranges against the target runtime, not runtime behaviour.'), '',
  ]
  if (c.total === 0) return scrubCardText(`${lines.concat(t(`这个 profile（${impact.profile}）没有可判单元：没有任何 bundle 或 patch 行可以对着目标版本判。`, `This profile (${impact.profile}) has no judgeable unit: nothing to judge against the target build.`), '').join('\n')}\n`, opts.redactRoots)
  lines.push(t('| 桶 | 数量 | 意思 |\n|---|---|---|', '| bucket | count | meaning |\n|---|---|---|'), ...UPGRADE_BUCKETS.map((b) => `| \`${b}\` | ${c[C_KEY[b]]} | ${B_COPY[b][bi]} —— ${B_COPY[b][mi]} |`), '')
  for (const b of UPGRADE_BUCKETS) {
    const units = impact.units.filter((u) => u.bucket === b).sort(compareUnits)
    if (units.length === 0) continue
    lines.push(`## ${B_COPY[b][bi]}（${units.length}）`, '')
    for (const u of units.slice(0, MAX_UNITS_PER_BUCKET)) {
      lines.push(`- \`${u.id}\` · ${u.name}${u.version === null ? '' : `@${u.version}`}`)
      if (u.already_denied_at_current) lines.push(`  - ${t('今天已经是坏的（不是这次升级造成的）', 'already broken today (this upgrade did not cause it)')}`)
      for (const l of unitBlockAndNow(u, loc, 2, `${t('原因', 'reason')}：`, `${t('现在', 'now')}：`)) lines.push(`  - ${l}`)
      for (const f of u.remediation.slice(0, 2)) lines.push(`  - ${t('修复', 'fix')}：${f.messageId !== undefined ? say(loc, f.messageId, f.params) : /^(dsh|npx|npm|pnpm)\b/.test(f.note) ? `\`${f.note}\`` : f.note}`)
    }
    if (units.length > MAX_UNITS_PER_BUCKET) lines.push(t(`- … 另外 ${units.length - MAX_UNITS_PER_BUCKET} 个`, `- … ${units.length - MAX_UNITS_PER_BUCKET} more`))
    lines.push('')
  }
  lines.push(
    t('## 边界（请一起读）', '## Boundaries (read these too)'), '',
    t('- `improved` 只说明「**目标版本会放行它**」；今天没有「升到更新版本变好」的真实样本（`BS-42`）。', '- `improved` only means "**the target admits it**"; there is no real sample of a newer build fixing anything today (`BS-42`).'),
    t('- 声明层判不了运行期行为；`likely-fine` 不等于升级后能跑。', '- The declaration layer cannot judge runtime behaviour; `likely-fine` is not "it runs after the upgrade".'), '',
    `**${t('复算', 'Recompute')}**：\`${cmd}\``, '',
  )
  return scrubCardText(`${lines.join('\n')}\n`, opts.redactRoots)
}
