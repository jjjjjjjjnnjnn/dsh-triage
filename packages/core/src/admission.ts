/** Admission engine. */

import { Range, SemVer, gt, minVersion, parse as parseSemver, satisfies, valid } from 'semver'
import { compareAscii, isRecord } from './result.js'

type S = string
export type RequirementFailure = 'empty-range' | 'invalid-range' | 'workspace-protocol' | 'unsatisfied' | 'malformed-manifest'
export type Requirement = Readonly<{ key: S; range: S; satisfied: boolean; failure: RequirementFailure | null }>
export type AdmissionStatus = 'admitted' | 'denied' | 'unconstrained' | 'indeterminate'
export type AdmissionMode = 'engines' | 'peers' | 'none'
export type AdmissionResult = Readonly<{ status: AdmissionStatus; mode: AdmissionMode; requirements: readonly Requirement[]; unmet: readonly Requirement[]; indeterminateReason: S | null }>
type EvaluatedRange = Readonly<{ satisfied: boolean; failure: RequirementFailure | null }>
export type VerT = Readonly<{ M: number; m: number; p: number; pre: S | null; str: S; wild: 0 | 1 | 2 }>

const DSH_PEER = '@deepseek-ai/dsh'
const INCLUDE_PRE = { includePrerelease: true }
const MAX_CACHE = 4096
const EMPTY_REQS: readonly Requirement[] = []
type RtSlot = { rt: S; ev: Map<S, EvaluatedRange>; eng: Map<S, AdmissionResult>; dshPeer: Map<S, Requirement>; peer: Map<S, Map<S, Requirement>> }
const rangeCache = new Map<S, Range | null>()
const runtimeCache = new Map<S, SemVer | null>()
const tupleCache = new Map<S, VerT | null>()
const rtCache = new Map<S, RtSlot>()
const minVerCache = new Map<S, SemVer | null>()
const minStrCache = new Map<S, S | null>()
let slot0: RtSlot | null = null, slot1: RtSlot | null = null
const clearHooks: Array<() => void> = []
export const onClearAdmissionCache = (fn: () => void): void => { clearHooks.push(fn) }

export function clearAdmissionCache(): void {
  for (const c of [rangeCache, runtimeCache, tupleCache, rtCache, minVerCache, minStrCache]) c.clear()
  slot0 = slot1 = null
  for (const fn of clearHooks) fn()
}

function getSlot(rt: S): RtSlot {
  if (slot0 !== null && slot0.rt === rt) return slot0
  if (slot1 !== null && slot1.rt === rt) return slot1
  let s = rtCache.get(rt)
  if (s === undefined) {
    if (rtCache.size >= 64) rtCache.clear()
    rtCache.set(rt, s = { rt, ev: new Map(), eng: new Map(), dshPeer: new Map(), peer: new Map() })
  }
  slot1 = slot0
  return (slot0 = s)
}

function setBounded<K, V>(cache: Map<K, V>, key: K, val: V): V {
  if (cache.size >= MAX_CACHE) cache.clear()
  cache.set(key, val)
  return val
}

export const normSemver = (v: S): S => valid(v.trim().replace(/^[=v]+/i, '')) ?? v.trim().replace(/^[=v]+/i, '')
export const cachedMinVersion = (range: S): SemVer | null => {
  const hit = minVerCache.get(range)
  if (hit !== undefined) return hit
  let mv: SemVer | null
  try { mv = minVersion(range, true) } catch { mv = null }
  return setBounded(minVerCache, range, mv)
}
export const cachedGt = (a: SemVer, b: S): boolean => compareVerStr(a.version, b) > 0
export const isAdmissionPeer = (key: S): boolean => key === DSH_PEER || key.startsWith(`${DSH_PEER}-`)

const EXACT_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$/
const PART_RE = /^(0|[1-9]\d*)(?:\.(?:(0|[1-9]\d*)(?:\.[*xX])?|[*xX]))?$/
const CLAUSE_RE = /^([<>]=?|[=^~]?)(.+)$/

function parseVer(s: S, allowX: boolean): VerT | null {
  const m = EXACT_RE.exec(s)
  if (m !== null) return { M: +m[1]!, m: +m[2]!, p: +m[3]!, pre: m[4] ?? null, str: s, wild: 0 }
  if (!allowX) return null
  const p = PART_RE.exec(s)
  if (p === null) return null
  const M = +p[1]!, mn = p[2]
  return mn === undefined ? { M, m: 0, p: 0, pre: null, str: `${M}.0.0`, wild: 1 } : { M, m: +mn, p: 0, pre: null, str: `${M}.${mn}.0`, wild: 2 }
}

export const getTuple = (s: S): VerT | null => tupleCache.get(s) ?? setBounded(tupleCache, s, parseVer(s, false))

function cmpPre(a: S, b: S): number {
  const pa = a.split('.'), pb = b.split('.'), n = Math.min(pa.length, pb.length)
  for (let i = 0; i < n; i++) {
    const x = pa[i]!, y = pb[i]!, dx = /^\d+$/.test(x), dy = /^\d+$/.test(y)
    if (dx && dy) {
      if (+x !== +y) return +x - +y
    } else if (dx !== dy) return dx ? -1 : 1
    else if (x !== y) return x < y ? -1 : 1
  }
  return pa.length - pb.length
}

export const cmpTuples = (a: VerT, b: VerT): number =>
  a.M - b.M || a.m - b.m || a.p - b.p || (a.pre === b.pre ? 0 : a.pre === null ? 1 : b.pre === null ? -1 : cmpPre(a.pre, b.pre))

export function compareVerStr(a: S, b: S): number {
  const ta = getTuple(a), tb = getTuple(b)
  return ta !== null && tb !== null ? cmpTuples(ta, tb) : gt(a, b) ? 1 : gt(b, a) ? -1 : 0
}

function fastEvalClause(rt: VerT, raw: S): boolean | undefined {
  const mc = CLAUSE_RE.exec(raw)
  if (mc === null) return undefined
  const op = mc[1]!, body = mc[2]!, eq = op === '' || op === '=' || op === '^' || op === '~'
  if (eq && (body === '*' || body === 'x' || body === 'X')) return true
  const t = parseVer(body, eq)
  if (t === null) return undefined
  if (t.wild !== 0) {
    if (op === '' || op === '=' || op === '~') return rt.M === t.M && (t.wild === 1 || rt.m === t.m)
    if (op === '^') return rt.M === t.M && (t.wild === 1 || (t.M > 0 ? rt.m >= t.m : rt.m === t.m))
    return undefined
  }
  const c = cmpTuples(rt, t)
  if (op === '' || op === '=') return c === 0
  if (op === '>=') return c >= 0
  if (op === '>') return c > 0
  if (op === '<=') return c <= 0
  if (op === '<') return c < 0
  if (c < 0) return false
  const u: VerT = op === '~' || (t.M === 0 && t.m > 0)
    ? { M: t.M, m: t.m + 1, p: 0, pre: '0', str: '', wild: 0 }
    : t.M > 0 ? { M: t.M + 1, m: 0, p: 0, pre: '0', str: '', wild: 0 }
    : { M: 0, m: 0, p: t.p + 1, pre: '0', str: '', wild: 0 }
  return cmpTuples(rt, u) < 0
}

function fastEvalArm(rt: VerT, arm: S): boolean | undefined {
  const t = arm.trim()
  if (t === '') return undefined
  let ok = true
  for (const part of t.split(/ +/)) {
    const r = fastEvalClause(rt, part)
    if (r === undefined) return undefined
    if (!r) ok = false
  }
  return ok
}

function fastEvalRange(rt: VerT, s: S): boolean | undefined {
  if (s.includes(' - ')) return undefined
  let any = false
  for (const arm of s.split('||')) {
    const r = fastEvalArm(rt, arm)
    if (r === undefined) return undefined
    if (r) any = true
  }
  return any
}

function fastMinArm(arm: S): S | undefined {
  const t = arm.trim()
  if (t === '') return undefined
  const parts = t.split(/ +/)
  if (parts.length > 2) return undefined
  const mc = CLAUSE_RE.exec(parts[0]!)
  if (mc === null) return undefined
  const op = mc[1]!, body = mc[2]!, eq = op === '' || op === '=' || op === '^' || op === '~', single = parts.length === 1
  if (eq && (body === '*' || body === 'x' || body === 'X')) return single ? '0.0.0' : undefined
  const low = parseVer(body, eq)
  if (low === null) return undefined
  if (op === '<' || op === '<=') return single && (low.M > 0 || low.m > 0 || low.p > 0) ? '0.0.0' : undefined
  if (op === '>') return single ? (low.pre !== null ? `${low.M}.${low.m}.${low.p}-${low.pre}.0` : `${low.M}.${low.m}.${low.p + 1}-0`) : undefined
  if (single) return low.str
  const hiStr = parts[1]!
  if (!hiStr.startsWith('<')) return undefined
  const le = hiStr.startsWith('<='), hi = parseVer(hiStr.slice(le ? 2 : 1), false)
  return hi !== null && (le ? cmpTuples(low, hi) <= 0 : cmpTuples(low, hi) < 0) ? low.str : undefined
}

function fastMinVersionStr(range: S): S | null {
  const hit = minStrCache.get(range)
  if (hit !== undefined) return hit
  const t = range.trim()
  let best: S | null = null
  if (t !== '' && !t.includes(' - ')) {
    for (const arm of t.split('||')) {
      const m = fastMinArm(arm)
      if (m === undefined) {
        best = null
        break
      }
      if (best === null || compareVerStr(m, best) < 0) best = m
    }
  }
  return setBounded(minStrCache, range, best !== null ? best : (cachedMinVersion(range)?.version ?? null))
}

export function fastMinGt(range: S, runtime: S): { readonly min: S | null; readonly above: boolean } {
  const min = fastMinVersionStr(range)
  return { min, above: min !== null && compareVerStr(min, runtime) > 0 }
}

function compileRange(trimmed: S): Range | null {
  const cached = rangeCache.get(trimmed)
  if (cached !== undefined) return cached
  let compiled: Range | null
  try { compiled = new Range(trimmed, INCLUDE_PRE) } catch { compiled = null }
  return setBounded(rangeCache, trimmed, compiled)
}

const compileRuntime = (runtime: S): SemVer | null => {
  const h = runtimeCache.get(runtime)
  return h !== undefined ? h : setBounded(runtimeCache, runtime, parseSemver(runtime))
}

export function evaluateRange(range: unknown, runtime: S): EvaluatedRange {
  if (typeof range !== 'string') return { satisfied: false, failure: 'malformed-manifest' }
  const trimmed = range.trim()
  if (trimmed === '') return { satisfied: false, failure: 'empty-range' }
  if (trimmed === '*') return { satisfied: getTuple(runtime) !== null || compileRuntime(runtime) !== null, failure: null }
  if (trimmed.startsWith('workspace:')) return { satisfied: false, failure: 'workspace-protocol' }
  const em = getSlot(runtime).ev
  const cached = em.get(trimmed)
  if (cached !== undefined) return cached
  const rtTuple = getTuple(runtime)
  if (rtTuple !== null) {
    const fast = fastEvalRange(rtTuple, trimmed)
    if (fast !== undefined) return setBounded(em, trimmed, { satisfied: fast, failure: null })
  }
  const compiled = compileRange(trimmed)
  if (compiled === null) return setBounded(em, trimmed, { satisfied: false, failure: 'invalid-range' })
  const parsed = compileRuntime(runtime)
  return setBounded(em, trimmed, { satisfied: parsed !== null ? compiled.test(parsed) : satisfies(runtime, compiled, INCLUDE_PRE), failure: null })
}

export function readEnginesDsh(manifest: unknown): { readonly kind: 'absent' | 'malformed' | 'range'; readonly value: S } {
  if (manifest === null || typeof manifest !== 'object') return { kind: 'malformed', value: '' }
  const engines = (manifest as { engines?: unknown }).engines
  if (engines === undefined) return { kind: 'absent', value: '' }
  if (engines === null || typeof engines !== 'object') return { kind: 'malformed', value: '' }
  const dsh = (engines as { dsh?: unknown }).dsh
  return dsh === undefined ? { kind: 'absent', value: '' } : typeof dsh === 'string' ? { kind: 'range', value: dsh } : { kind: 'malformed', value: '' }
}

const mkAdm = (status: AdmissionStatus, mode: AdmissionMode, requirements: readonly Requirement[], unmet: readonly Requirement[], indeterminateReason: S | null = null): AdmissionResult =>
  ({ status, mode, requirements, unmet, indeterminateReason })
const INDETERMINATE = mkAdm('indeterminate', 'none', EMPTY_REQS, EMPTY_REQS, 'runtime-version-unknown')
const UNCONSTRAINED = mkAdm('unconstrained', 'none', EMPTY_REQS, EMPTY_REQS)
const MALFORMED_REQ: Requirement = { key: 'dsh', range: '<malformed>', satisfied: false, failure: 'malformed-manifest' }
const MALFORMED_ENG = mkAdm('denied', 'engines', [MALFORMED_REQ], [MALFORMED_REQ])

export function evaluateAdmission(manifest: unknown, runtime: S | null): AdmissionResult {
  if (runtime === null || runtime.trim() === '') return INDETERMINATE
  if (manifest === null || typeof manifest !== 'object') return MALFORMED_ENG
  const engines = (manifest as { engines?: unknown }).engines
  if (engines !== undefined) {
    if (engines === null || typeof engines !== 'object') return MALFORMED_ENG
    const dsh = (engines as { dsh?: unknown }).dsh
    if (dsh !== undefined) {
      if (typeof dsh !== 'string') return MALFORMED_ENG
      const eng = getSlot(runtime).eng
      const hit = eng.get(dsh)
      if (hit !== undefined) return hit
      const ev = evaluateRange(dsh, runtime), req: Requirement = { key: 'dsh', range: dsh, satisfied: ev.satisfied, failure: ev.failure }
      return setBounded(eng, dsh, mkAdm(req.satisfied ? 'admitted' : 'denied', 'engines', [req], req.satisfied ? EMPTY_REQS : [req]))
    }
  }
  const peers = (manifest as { peerDependencies?: unknown }).peerDependencies
  if (!isRecord(peers)) return UNCONSTRAINED
  const sl = getSlot(runtime), reqs: Requirement[] = []
  for (const k in peers) {
    if (!isAdmissionPeer(k)) continue
    const raw = peers[k]
    if (typeof raw !== 'string') {
      const ev = evaluateRange(raw, runtime)
      reqs.push({ key: k, range: '<malformed>', satisfied: ev.satisfied, failure: ev.failure })
      continue
    }
    let pm = k === DSH_PEER ? sl.dshPeer : sl.peer.get(k)
    if (pm === undefined) {
      if (sl.peer.size >= 64) sl.peer.clear()
      sl.peer.set(k, pm = new Map())
    }
    let req = pm.get(raw)
    if (req === undefined) {
      const ev = evaluateRange(raw, runtime)
      req = setBounded(pm, raw, { key: k, range: raw, satisfied: ev.satisfied, failure: ev.failure })
    }
    reqs.push(req)
  }
  if (reqs.length === 0) return UNCONSTRAINED
  if (reqs.length === 1) return mkAdm(reqs[0]!.satisfied ? 'admitted' : 'denied', 'peers', reqs, reqs[0]!.satisfied ? EMPTY_REQS : reqs)
  if (reqs.length === 2) {
    if (compareAscii(reqs[0]!.key, reqs[1]!.key) > 0) {
      const tmp = reqs[0]!
      reqs[0] = reqs[1]!
      reqs[1] = tmp
    }
    const s0 = reqs[0]!.satisfied, s1 = reqs[1]!.satisfied
    const unmet = s0 && s1 ? EMPTY_REQS : !s0 && !s1 ? reqs : s0 ? [reqs[1]!] : [reqs[0]!]
    return mkAdm(unmet.length === 0 ? 'admitted' : 'denied', 'peers', reqs, unmet)
  }
  reqs.sort((a, b) => compareAscii(a.key, b.key))
  const unmet = reqs.filter((r) => !r.satisfied)
  return mkAdm(unmet.length === 0 ? 'admitted' : 'denied', 'peers', reqs, unmet)
}
