/** Local outcome schema & prior. */

import { valid } from 'semver'
import { isEnum, isRecord } from './result.js'
import { CONCLUSION_VALUES, type Conclusion, type EvidenceTier } from './types.js'

export type OutcomeRejection = 'not-an-object' | 'unknown-field' | 'value-shape' | 'too-long' | 'bad-timestamp'
export type OutcomeLineRejection = OutcomeRejection | 'not-json'
export type OutcomeOs = 'win32' | 'darwin' | 'linux' | 'freebsd' | 'other'
export type OutcomeArch = 'x64' | 'arm64' | 'ia32' | 'other'
export type OutcomeProfileKind = 'web' | 'tui' | 'headless' | 'unknown'
export type OutcomeSource = 'check' | 'probe'
export type TimingBucket = 'lt5s' | '5to20s' | '20to60s' | 'gte60s'

export const OUTCOME_OS_VALUES = ['win32', 'darwin', 'linux', 'freebsd', 'other'] as const
export const OUTCOME_ARCH_VALUES = ['x64', 'arm64', 'ia32', 'other'] as const
export const OUTCOME_PROFILE_KIND_VALUES = ['web', 'tui', 'headless', 'unknown'] as const
export const OUTCOME_SOURCE_VALUES = ['check', 'probe'] as const
export const TIMING_BUCKET_VALUES = ['lt5s', '5to20s', '20to60s', 'gte60s'] as const
export const EVIDENCE_TIER_VALUES = ['inferred', 'declared', 'scanned', 'measured-registry', 'measured-local'] as const
export const MAX_OUTCOME_BYTES = 1024

type S = string
export type OutcomeProbe = Readonly<{ total_ms_bucket: TimingBucket; boot_ms_bucket: TimingBucket | null }>
export type OutcomeRecord = Readonly<{
  schema_version: 1; id: S; at: S; source: OutcomeSource; package: S; version: S; dsh_version: S | null
  os: OutcomeOs; arch: OutcomeArch; node_major: number; profile_kind: OutcomeProfileKind; conclusion: Conclusion
  reason_message_ids: readonly S[]; evidence_tiers: readonly EvidenceTier[]; probe: OutcomeProbe | null
}>
export type OutcomeKey = Readonly<{ package: S; version: S; dsh: S | null; os: OutcomeOs; arch: OutcomeArch; node_major: number; profile_kind: OutcomeProfileKind }>
export type LocalPrior = Readonly<{
  schema_version: 1; annotation_only: true; key: OutcomeKey; source: 'local-outcomes'; method: 'outcome-log'
  n: number; counts: Readonly<Record<Conclusion, number>>; majority: Conclusion | null
  agreement: number | null; tier: 'measured-local'; evidence_id: 'prior-local'; note_id: 'prior.annotation-only'
}>
export type OutcomeSanitizeResult = { readonly ok: true; readonly record: OutcomeRecord } | { readonly ok: false; readonly reason: OutcomeRejection; readonly field: S | null }
export type OutcomeLineResult = { readonly ok: true; readonly record: OutcomeRecord } | { readonly ok: false; readonly reason: OutcomeLineRejection; readonly field: S | null }

const ALLOWED = new Set(['schema_version', 'id', 'at', 'source', 'package', 'version', 'dsh_version', 'os', 'arch', 'node_major', 'profile_kind', 'conclusion', 'reason_message_ids', 'evidence_tiers', 'probe'])
const PROBE_F = new Set(['total_ms_bucket', 'boot_ms_bucket'])
const PKG_RE = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/
const ID_RE = /^[0-9a-f]{32}$/
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const MSG_RE = /^(admission|collision|registry|runtime|remediation|missing|probe|tool|prior)\.[a-z0-9.-]+$/
const FORBIDDEN: readonly RegExp[] = [/[A-Za-z]:[\\/]/, /\\\\[A-Za-z0-9._-]+\\/, /(^|[\s"=])\/(Users|home|root|tmp)\//, /file:\/\//i, /~\//, /sk-[A-Za-z0-9]{20,}/, /ghp_[A-Za-z0-9]{20,}/, /npm_[A-Za-z0-9]{20,}/, /bearer\s/i, /token=/i]
const fail = (reason: OutcomeRejection, field: S | null): OutcomeSanitizeResult => ({ ok: false, reason, field })

function readSorted(v: unknown, limit: number, okFn: (s: S) => boolean): readonly S[] | null {
  if (!Array.isArray(v) || v.length > limit) return null
  const out: S[] = []
  for (let i = 0; i < v.length; i++) {
    const x = v[i]
    if (typeof x !== 'string' || !okFn(x) || (i > 0 && !(out[i - 1]! < x))) return null
    out.push(x)
  }
  return out
}

export function sanitizeOutcome(inp: unknown): OutcomeSanitizeResult {
  if (!isRecord(inp)) return fail('not-an-object', null)
  for (const k of Object.keys(inp)) if (!ALLOWED.has(k)) return fail('unknown-field', k)
  const id = inp['id'], at = inp['at'], src = inp['source'], pkg = inp['package'], ver = inp['version'], dsh = inp['dsh_version'], os = inp['os'], arch = inp['arch'], nm = inp['node_major'], pk = inp['profile_kind'], con = inp['conclusion']
  const ms = typeof at === 'string' && ISO_RE.test(at) ? Date.parse(at) : Number.NaN
  if (Number.isNaN(ms) || new Date(ms).toISOString() !== at) return fail('bad-timestamp', 'at')
  for (const [f, okV] of [
    ['schema_version', inp['schema_version'] === 1], ['id', typeof id === 'string' && ID_RE.test(id)],
    ['package', typeof pkg === 'string' && pkg.length <= 214 && PKG_RE.test(pkg)],
    ['version', typeof ver === 'string' && ver.length <= 64 && !ver.includes('+') && valid(ver) !== null],
    ['dsh_version', dsh === null || (typeof dsh === 'string' && dsh.length <= 64 && valid(dsh) !== null)],
    ['node_major', typeof nm === 'number' && Number.isInteger(nm) && nm >= 18 && nm <= 99],
  ] as const) if (!okV) return fail('value-shape', f)
  const idS = id as S, pkgS = pkg as S, verS = ver as S, dshS = dsh as S | null, nmN = nm as number
  for (const [f, v, vals] of [['source', src, OUTCOME_SOURCE_VALUES], ['os', os, OUTCOME_OS_VALUES], ['arch', arch, OUTCOME_ARCH_VALUES], ['profile_kind', pk, OUTCOME_PROFILE_KIND_VALUES], ['conclusion', con, CONCLUSION_VALUES]] as const) if (!isEnum(vals, v)) return fail('value-shape', f)
  const rids = readSorted(inp['reason_message_ids'], 12, (s) => MSG_RE.test(s)), tiers = readSorted(inp['evidence_tiers'], 8, (s) => isEnum(EVIDENCE_TIER_VALUES, s))
  if (rids === null) return fail('value-shape', 'reason_message_ids')
  if (tiers === null) return fail('value-shape', 'evidence_tiers')

  const rp = inp['probe']
  let probe: OutcomeProbe | null = null
  if (rp !== null) {
    if (!isRecord(rp)) return fail('value-shape', 'probe')
    for (const k of Object.keys(rp)) if (!PROBE_F.has(k)) return fail('unknown-field', `probe.${k}`)
    if (src !== 'probe') return fail('value-shape', 'probe')
    const tot = rp['total_ms_bucket'], boot = rp['boot_ms_bucket']
    if (!isEnum(TIMING_BUCKET_VALUES, tot)) return fail('value-shape', 'probe.total_ms_bucket')
    if (boot !== null && !isEnum(TIMING_BUCKET_VALUES, boot)) return fail('value-shape', 'probe.boot_ms_bucket')
    probe = { total_ms_bucket: tot, boot_ms_bucket: boot }
  }
  const record: OutcomeRecord = { schema_version: 1, id: idS, at, source: src as OutcomeSource, package: pkgS, version: verS, dsh_version: dshS, os: os as OutcomeOs, arch: arch as OutcomeArch, node_major: nmN, profile_kind: pk as OutcomeProfileKind, conclusion: con as Conclusion, reason_message_ids: rids, evidence_tiers: tiers as readonly EvidenceTier[], probe }
  const chk = (f: S, v: S | null) => (v !== null && FORBIDDEN.some((re) => re.test(v)) ? fail('value-shape', f) : null)
  for (const [f, v] of [['id', idS], ['at', at], ['package', pkgS], ['version', verS], ['dsh_version', dshS]] as const) {
    const e = chk(f, v)
    if (e !== null) return e
  }
  return new TextEncoder().encode(JSON.stringify(record)).length > MAX_OUTCOME_BYTES ? fail('too-long', null) : { ok: true, record }
}

export function assertOutcomeLine(line: S): OutcomeLineResult {
  if (typeof line !== 'string' || line.trim() === '') return { ok: false, reason: 'not-json', field: null }
  try { return sanitizeOutcome(JSON.parse(line)) } catch { return { ok: false, reason: 'not-json', field: null } }
}

export const outcomeKeyOf = (r: OutcomeRecord): OutcomeKey => ({ package: r.package, version: r.version, dsh: r.dsh_version, os: r.os, arch: r.arch, node_major: r.node_major, profile_kind: r.profile_kind })
export const isCompleteOutcomeKey = (k: OutcomeKey): boolean => k.dsh !== null && k.profile_kind !== 'unknown'
export const sameOutcomeKey = (a: OutcomeKey, b: OutcomeKey): boolean =>
  a.package === b.package && a.version === b.version && a.dsh === b.dsh && a.os === b.os && a.arch === b.arch && a.node_major === b.node_major && a.profile_kind === b.profile_kind

export function computeLocalPrior(records: readonly OutcomeRecord[], key: OutcomeKey): LocalPrior | null {
  if (!isCompleteOutcomeKey(key)) return null
  const counts: Record<Conclusion, number> = { go: 0, risky: 0, blocked: 0, unknown: 0 }
  let n = 0
  for (const r of records) {
    if (!sameOutcomeKey(outcomeKeyOf(r), key)) continue
    counts[r.conclusion]++
    n++
  }
  if (n === 0) return null
  let best: Conclusion = 'go', top = counts.go
  for (const c of ['risky', 'blocked', 'unknown'] as const) {
    if (counts[c] <= top) continue
    top = counts[c]
    best = c
  }
  const majority = top * 2 > n ? best : null
  return { schema_version: 1, annotation_only: true, key, source: 'local-outcomes', method: 'outcome-log', n, counts, majority, agreement: majority === null ? null : top / n, tier: 'measured-local', evidence_id: 'prior-local', note_id: 'prior.annotation-only' }
}
