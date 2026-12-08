/** Patch YAML capability ledger. */

import { parseDocument } from 'yaml'
import type { CoreError, Result } from './result.js'
import { compareAscii, err, isRecord, ok, pushBucket, uniqSort } from './result.js'

type S = string
export type EntryClaim = Readonly<{ id: S; name: S | null; disabled: boolean; group: boolean; source: S; depth: number }>
export type EntryCollision = Readonly<{ id: S; kind: 'within-source-duplicate' | 'conflicting-definitions'; owners: readonly S[]; count: number; names: readonly S[] }>
export type PresetDeclaration = Readonly<{ presetId: S; source: S; rowId: S | null; rows: readonly Readonly<{ id: S; module: S | null; enabled: boolean | 'conditional'; condition: S | null }>[] }>
export type RowTarget = Readonly<{ rowId: S; module: S; source: S }>

const MAX_DEPTH = 32
const PRESET_FQN = '@deepseek-ai/dsh-agent-preset'
const UNSAFE_SET = new Set([38, 42, 33, 124, 62, 123, 125, 91, 93, 92])

const isSpace = (t: S, i: number): boolean => t.charCodeAt(i) === 32
function findComment(t: S, s: number, e: number): number {
  for (let i = s, q = 0; i < e; i++) {
    const ch = t.charCodeAt(i)
    if (q !== 0) {
      if (ch === q) q = 0
    } else if (ch === 34 || ch === 39) q = ch
    else if (ch === 35 && (i === s || isSpace(t, i - 1))) return i
  }
  return e
}

function parseSimpleScalar(text: S, s: number, e: number): unknown {
  while (s < e && isSpace(text, s)) s++
  while (e > s && isSpace(text, e - 1)) e--
  const n = e - s
  if (n === 0) return null
  const c0 = text.charCodeAt(s)
  if (n === 1 && c0 === 126) return null
  if (n >= 2 && ((c0 === 34 && text.charCodeAt(e - 1) === 34) || (c0 === 39 && text.charCodeAt(e - 1) === 39))) {
    for (let i = s + 1; i < e - 1; i++) {
      const ch = text.charCodeAt(i)
      if (ch === c0 || ch === 92) return undefined
    }
    return text.slice(s + 1, e - 1)
  }
  const t = text.slice(s, e)
  if (t === 'true') return true
  if (t === 'false') return false
  if (t === 'null') return null
  if ((c0 >= 48 && c0 <= 57) || c0 === 45) {
    if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(t)) return undefined
    const num = Number(t)
    return Number.isFinite(num) ? num : undefined
  }
  if (!((c0 >= 65 && c0 <= 90) || (c0 >= 97 && c0 <= 122) || c0 === 95 || c0 === 46 || c0 === 47) || text.charCodeAt(e - 1) === 58) return undefined
  if (/^(?:true|false|null|yes|no|on|off)$/i.test(t) || t.includes(': ')) return undefined
  return /^[A-Za-z0-9_@./+\-= ]+$/.test(t) ? t : undefined
}

const isSeqSlice = (t: S, s: number, e: number): boolean => t.charCodeAt(s) === 45 && (s + 1 === e || isSpace(t, s + 1))
function findColon(t: S, s: number, e: number): number {
  const c0 = t.charCodeAt(s)
  if (c0 === 34 || c0 === 39) return -1
  const idx = t.indexOf(':', s)
  return idx > s && idx < e && (idx + 1 === e || isSpace(t, idx + 1)) ? idx : -1
}
function parseKey(t: S, s: number, e: number): S | undefined {
  while (s < e && isSpace(t, s)) s++
  while (e > s && isSpace(t, e - 1)) e--
  if (s >= e) return undefined
  for (let i = s; i < e; i++) {
    const c = t.charCodeAt(i)
    if (UNSAFE_SET.has(c) || c === 34 || c === 39) return undefined
  }
  return t.slice(s, e)
}

function tryFastParsePatchYaml(text: string): unknown {
  if (/[\t\u0085\u2028\u2029]/.test(text)) return undefined
  const n = text.length, hasHash = text.indexOf('#') !== -1, inds: number[] = [], starts: number[] = [], ends: number[] = []
  for (let p = 0; p < n; ) {
    let nl = text.indexOf('\n', p)
    if (nl === -1) nl = n
    let e = nl > p && text.charCodeAt(nl - 1) === 13 ? nl - 1 : nl, s = p
    while (s < e && text.charCodeAt(s) === 32) s++
    if (s < e) {
      const c0 = text.charCodeAt(s)
      if (c0 === 37 || c0 === 33 || c0 === 38 || c0 === 42 || c0 === 124 || c0 === 62 || c0 === 123 || c0 === 91) return undefined
      if (c0 !== 35) {
        if (hasHash) e = findComment(text, s, e)
        while (e > s && text.charCodeAt(e - 1) === 32) e--
        if (s < e) {
          if (e - s === 3 && (text.startsWith('---', s) || text.startsWith('...', s))) return undefined
          inds.push(s - p)
          starts.push(s)
          ends.push(e)
        }
      }
    }
    p = nl + 1
  }
  const total = inds.length
  if (total === 0) return null
  let pos = 0
  const assignEntry = (obj: Record<string, unknown>, ls: number, le: number, valInd: number, nextInd: number): boolean => {
    const ci = findColon(text, ls, le), key = ci === -1 ? undefined : parseKey(text, ls, ci)
    if (key === undefined) return false
    let rs = ci + 1
    while (rs < le && text.charCodeAt(rs) === 32) rs++
    const v = rs < le
      ? parseSimpleScalar(text, rs, le)
      : (pos < total && (inds[pos]! > valInd || (inds[pos] === valInd && isSeqSlice(text, starts[pos]!, ends[pos]!))) ? readBlock(inds[pos]!) : nextInd > valInd ? readBlock(nextInd) : null)
    if (v === undefined) return false
    obj[key] = v
    return true
  }
  const isSeq = (i: number) => isSeqSlice(text, starts[i]!, ends[i]!)
  const readMap = (obj: Record<S, unknown>, ind: number): boolean => {
    while (pos < total && inds[pos] === ind && !isSeq(pos)) {
      const i = pos++
      if (!assignEntry(obj, starts[i]!, ends[i]!, ind, ind)) return false
    }
    return !(pos < total && inds[pos]! > ind)
  }
  const readBlock = (minInd: number): unknown => {
    if (pos >= total || inds[pos]! < minInd) return null
    const si = inds[pos]!
    if (isSeq(pos)) {
      const arr: unknown[] = []
      while (pos < total && inds[pos] === si && isSeq(pos)) {
        const idx = pos++, le = ends[idx]!
        let after = starts[idx]! + 1
        while (after < le && text.charCodeAt(after) === 32) after++
        if (after >= le) arr.push(readBlock(si + 1))
        else if (findColon(text, after, le) !== -1) {
          const obj: Record<S, unknown> = {}
          if (!assignEntry(obj, after, le, si + 2, si + 3) || !readMap(obj, si + 2)) return undefined
          arr.push(obj)
        } else {
          const v = parseSimpleScalar(text, after, le)
          if (v === undefined) return undefined
          arr.push(v)
        }
      }
      return pos < total && inds[pos]! > si ? undefined : arr
    }
    const obj: Record<S, unknown> = {}
    return !readMap(obj, si) || Object.keys(obj).length === 0 ? undefined : obj
  }
  const root = readBlock(inds[0]!)
  return root === undefined || pos !== total ? undefined : root
}

export function parsePatchYaml(text: string): Result<unknown, CoreError> {
  const fast = tryFastParsePatchYaml(text)
  if (fast !== undefined) return ok(fast)
  const doc = parseDocument(text, { logLevel: 'silent' })
  if (doc.errors.length > 0) return err({ code: 'patch-invalid', detail: doc.errors[0]?.message ?? 'invalid yaml' })
  try { return ok(doc.toJS()) } catch (e) { return err({ code: 'patch-invalid', detail: e instanceof Error ? e.message : String(e) }) }
}

export function extractEntryClaims(document: unknown, source: string): readonly EntryClaim[] {
  const out: EntryClaim[] = []
  const visit = (node: unknown, depth: number): void => {
    if (depth > MAX_DEPTH || node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) visit(node[i], depth)
      return
    }
    const rec = node as Record<string, unknown>, id = rec['id']
    if (typeof id === 'string' && id !== '') out.push({ id, name: typeof rec['name'] === 'string' ? rec['name'] : null, disabled: rec['disabled'] === true, group: rec['group'] === true, source, depth })
    for (const k in rec) if (k !== 'config' && rec[k] !== null && typeof rec[k] === 'object') visit(rec[k], depth + 1)
  }
  visit(document, 0)
  return out
}

function readPresetRow(plugin: unknown): PresetDeclaration['rows'] {
  if (!isRecord(plugin)) return []
  const id = plugin['id'], name = plugin['name'], dis = plugin['disabled']
  if (typeof id !== 'string' || id === '') return []
  return [{ id, module: typeof name === 'string' && name !== '' ? name : null, enabled: dis === true ? false : typeof dis === 'string' ? 'conditional' : true, condition: typeof dis === 'string' ? dis : null }]
}

export function extractPresetDeclarations(document: unknown, source: S): readonly PresetDeclaration[] {
  const out: PresetDeclaration[] = []
  const walk = (node: unknown, depth: number): void => {
    if (depth > MAX_DEPTH || node === null || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1)
      return
    }
    const rec = node as Record<S, unknown>
    if (rec['name'] === PRESET_FQN && isRecord(rec['config'])) {
      const pid = rec['config']['id'], plugins = rec['config']['plugins']
      if (typeof pid === 'string' && pid !== '' && Array.isArray(plugins)) {
        out.push({ presetId: pid, source, rowId: typeof rec['id'] === 'string' ? rec['id'] : null, rows: plugins.flatMap(readPresetRow) })
        return
      }
    }
    for (const v of Object.values(rec)) walk(v, depth + 1)
  }
  walk(document, 0)
  return out.sort((a, b) => compareAscii(a.presetId, b.presetId))
}

export function findEntryIdCollisions(claims: readonly EntryClaim[]): readonly EntryCollision[] {
  const byId = new Map<S, EntryClaim[]>()
  for (const c of claims) pushBucket(byId, c.id, c)
  const out: EntryCollision[] = []
  for (const [id, list] of [...byId.entries()].sort(([a], [b]) => compareAscii(a, b))) {
    const defs = list.filter((c) => c.name !== null || c.group)
    if (defs.length < 2) continue
    const names = uniqSort(defs.map((c) => c.name ?? '<group>')), owners = uniqSort(defs.map((c) => c.source))
    if (names.length === 1 && owners.length > 1) continue
    out.push({ id, kind: names.length === 1 || owners.length <= 1 ? 'within-source-duplicate' : 'conflicting-definitions', owners, count: defs.length, names })
  }
  return out
}

export function rowTargets(claims: readonly EntryClaim[]): readonly RowTarget[] {
  const seen = new Set<S>(), out: RowTarget[] = []
  for (const c of claims) {
    if (c.name === null || c.group || c.disabled) continue
    const key = `${c.source}\u0000${c.id}\u0000${c.name}`
    if (!seen.has(key)) {
      seen.add(key)
      out.push({ rowId: c.id, module: c.name, source: c.source })
    }
  }
  return out
}

export function groupClaimsBySource(claims: readonly EntryClaim[]): ReadonlyMap<S, readonly EntryClaim[]> {
  const grouped = new Map<S, EntryClaim[]>()
  for (const c of claims) pushBucket(grouped, c.source, c)
  for (const b of grouped.values()) b.sort((a, x) => compareAscii(a.id, x.id))
  return new Map([...grouped.entries()].sort(([a], [b]) => compareAscii(a, b)))
}
