/** M2-a runtime inventory. */

import { compareAscii, err, isEnum, isRecord, ok, pushBucket, readStr, uniqSort, type CoreError, type Result } from './result.js'
import type { Conclusion, Confidence, EnvFingerprint, Evidence, Reason, Remediation, RemediationKind, Verdict } from './types.js'

export const FIBER_PHASES = ['pending', 'loading', 'active', 'failed', 'unloading'] as const
export type FiberPhase = (typeof FIBER_PHASES)[number]
export const INVENTORY_TRANSPORTS = ['in-process-projection', 'remote'] as const
export type InventoryTransport = (typeof INVENTORY_TRANSPORTS)[number]

const KNOWN = new Set([
  'managementAvailable', 'entries', 'agentPresets', 'snapshot', 'sampled_at', 'sampledAt',
  'profile', 'transport', 'note', 'kind', 'method', 'wait_ms', 'upstream', 'excluded', 'host_summary',
])

type S = string
export type InventoryEntry = Readonly<{ entryId: S; moduleName: S; enabled: boolean; fiberPhase: FiberPhase | null; raw: Readonly<Record<S, unknown>> }>
export type InventorySnapshot = Readonly<{ managementAvailable: boolean | null; entries: readonly InventoryEntry[]; sampledAt: S; profile: S | null; source: S; unknownKeys: readonly S[]; transport: InventoryTransport | null; presets: readonly InventoryPreset[] }>
export type InventoryPresetRow = Readonly<{ entryId: S | null; moduleName: S; enabled: boolean | 'conditional'; condition: S | null; fiberPhase: FiberPhase | null; raw: Readonly<Record<S, unknown>> }>
export type InventoryPreset = Readonly<{ id: S; name: S | null; isDefault: boolean; broken: S | null; rows: readonly InventoryPresetRow[] }>
export type InventoryMeta = Readonly<{ source: S; sampledAt: S; profile?: S | null }>
export type DeclaredRow = Readonly<{ entryId: S; module: S | null }>
export type InventoryVerdictInput = Readonly<{ env: EnvFingerprint; snapshot: InventorySnapshot; declared: readonly DeclaredRow[]; generatedAt: S }>
export type PhaseConclusion = Readonly<{ conclusion: Conclusion; code: S; messageId: S; params: Readonly<Record<S, S | number>>; severity: 'block' | 'warn' | 'info'; remediation: readonly ('disable-entry' | 'report' | 'probe' | 'remove-plugin')[] }>
export type RuntimeIdIndex = Readonly<{ exact: ReadonlySet<S>; byTail: ReadonlyMap<S, readonly S[]>; moduleOf: ReadonlyMap<S, S> }>

const invErr = (detail: S): Result<never, CoreError> => err({ code: 'inventory-invalid', detail })
const byId = <T extends { entryId: S }>(a: T, b: T) => compareAscii(a.entryId, b.entryId)
export const isFiberPhase = (v: S): v is FiberPhase => isEnum(FIBER_PHASES, v)
const readTyped = <T extends S>(vals: readonly T[], v: unknown): T | null | 'invalid' =>
  v === undefined || v === null ? null : typeof v === 'string' && isEnum(vals, v) ? v : 'invalid'
export const readTransportValue = (v: unknown): InventoryTransport | null | 'invalid' => readTyped(INVENTORY_TRANSPORTS, v)
const readPhase = (v: unknown): FiberPhase | null | 'invalid' => readTyped(FIBER_PHASES, v)

export function parseInventorySnapshot(value: unknown, meta: InventoryMeta): Result<InventorySnapshot, CoreError> {
  if (!isRecord(value)) return invErr('snapshot is not an object')
  const w = isRecord(value['snapshot']) ? value['snapshot'] : value
  const sampledAt = readStr(value['sampled_at']) ?? readStr(value['sampledAt']) ?? meta.sampledAt, profile = readStr(value['profile']) ?? meta.profile ?? null
  const rawE = w['entries'], mgmt = w['managementAvailable']
  if (!Array.isArray(rawE)) return invErr('"entries" is missing or is not an array')
  if (mgmt !== undefined && mgmt !== null && typeof mgmt !== 'boolean') return invErr('"managementAvailable" is not a boolean')
  const entries: InventoryEntry[] = []
  for (const c of rawE) {
    if (!isRecord(c)) return invErr('an entry is not an object')
    const eid = readStr(c['entryId']), mod = readStr(c['moduleName']), ph = readPhase(c['fiberPhase'])
    if (eid === null) return invErr('an entry has no entryId')
    if (mod === null) return invErr(`entry "${eid}" has no moduleName`)
    if (typeof c['enabled'] !== 'boolean') return invErr(`entry "${eid}" has a non-boolean "enabled"`)
    if (ph === 'invalid') return invErr(`entry "${eid}" has fiberPhase ${JSON.stringify(c['fiberPhase'])}, not one of ${FIBER_PHASES.join('|')}`)
    entries.push({ entryId: eid, moduleName: mod, enabled: c['enabled'], fiberPhase: ph, raw: c })
  }
  entries.sort(byId)
  const unknownKeys = uniqSort([...Object.keys(value), ...Object.keys(w)]).filter((k) => !KNOWN.has(k))
  const rawT = value['transport'] ?? w['transport'], transport = readTransportValue(rawT)
  if (transport === 'invalid') return invErr(`"transport" is ${JSON.stringify(rawT)}, not one of ${INVENTORY_TRANSPORTS.join('|')}`)
  const presets = readPresets(w['agentPresets'])
  return presets !== null && !presets.ok ? invErr(presets.error) : ok({ managementAvailable: mgmt === undefined ? null : (mgmt as boolean | null), entries, sampledAt, profile, source: meta.source, unknownKeys, transport, presets: presets === null ? [] : presets.presets })
}

function readPresets(value: unknown): { ok: true; presets: readonly InventoryPreset[] } | { ok: false; error: S } | null {
  if (value == null) return null
  if (!Array.isArray(value)) return { ok: false, error: `"agentPresets" is ${typeof value}, not an array` }
  const fail = (error: S): { ok: false; error: S } => ({ ok: false, error }), presets: InventoryPreset[] = [], seen = new Set<S>()
  for (let idx = 0; idx < value.length; idx++) {
    const c = value[idx], wh = `agentPresets[${idx}]`
    if (!isRecord(c)) return fail(`${wh} is not an object`)
    const id = readStr(c['id']), broken = readStr(c['broken']), rawR = c['rows']
    if (id === null) return fail(`${wh} has no id`)
    if (seen.has(id)) return fail(`preset "${id}" appears more than once`)
    seen.add(id)
    if (rawR != null && !Array.isArray(rawR)) return fail(`${wh} ("${id}") "rows" is not an array`)
    if (rawR == null && broken === null) return fail(`${wh} ("${id}") has neither rows nor broken reason`)
    const rows: InventoryPresetRow[] = []
    if (Array.isArray(rawR)) {
      for (let ri = 0; ri < rawR.length; ri++) {
        const rr = rawR[ri], rw = `${wh}.rows[${ri}]`
        if (!isRecord(rr)) return fail(`${rw} is not an object`)
        const mod = readStr(rr['moduleName']), en = rr['enabled'], ph = readPhase(rr['fiberPhase'])
        if (mod === null) return fail(`${rw} has no moduleName`)
        if (en !== true && en !== false && en !== 'conditional') return fail(`${rw} ("${mod}") invalid enabled=${JSON.stringify(en)}`)
        if (ph === 'invalid') return fail(`${rw} ("${mod}") invalid fiberPhase ${JSON.stringify(rr['fiberPhase'])}`)
        rows.push({ entryId: readStr(rr['entryId']), moduleName: mod, enabled: en, condition: readStr(rr['condition']), fiberPhase: ph, raw: rr })
      }
    }
    if (broken !== null && rows.length > 0) return fail(`${wh} ("${id}") is marked broken and still carries ${rows.length} row(s)`)
    presets.push({ id, name: readStr(c['name']), isDefault: c['isDefault'] === true, broken, rows })
  }
  return { ok: true, presets: presets.sort((a, b) => compareAscii(a.id, b.id)) }
}

export function phaseConclusion(e: InventoryEntry): PhaseConclusion | null {
  const pc = (conclusion: Conclusion, id: S, severity: 'block' | 'warn', remediation: PhaseConclusion['remediation'], extra: Record<S, S | number> = {}): PhaseConclusion =>
    ({ conclusion, code: id, messageId: id, params: { entryId: e.entryId, module: e.moduleName, ...extra }, severity, remediation })
  if (!e.enabled) return pc('risky', 'runtime.disabled', 'warn', ['disable-entry'], { phase: e.fiberPhase ?? 'none' })
  if (e.fiberPhase === 'failed') return pc('blocked', 'runtime.fiber-failed', 'block', ['disable-entry', 'report'])
  return e.fiberPhase === null ? pc('blocked', 'runtime.no-fiber', 'block', ['disable-entry', 'report']) : null
}

type InvRemKind = 'disable-entry' | 'report' | 'probe' | 'remove-plugin'
export function verdictsFromInventory(input: InventoryVerdictInput): readonly Verdict[] {
  const { snapshot: s, env, generatedAt } = input, out: Verdict[] = [], { missing, undeclared, ambiguous } = compareInventory(s, input.declared), method = evidenceMethod(s.transport)
  const push = (name: S, code: S, severity: Reason['severity'], params: Readonly<Record<S, S | number>>, rems: readonly InvRemKind[], detail: S, id: S, c: Conclusion = 'unknown', l: Confidence['level'] = 'low', miss: readonly S[] = [], kind: Verdict['subject']['kind'] = 'entry', preset?: S): void => {
    const ev: Evidence[] = [{ id: 'inventory', tier: 'measured-local', source: s.source, method, at: s.sampledAt, detail }]
    if (s.profile !== null) ev.push({ id: 'inventory-profile', tier: 'measured-local', source: s.profile, method, at: s.sampledAt, detail: `sampled from profile ${s.profile}` })
    if (preset !== undefined) ev.push({ id: 'preset', tier: 'measured-local', source: `preset:${preset}`, method: 'agent-preset-composition', at: s.sampledAt, detail: `preset "${preset}"` })
    out.push({ schemaVersion: 1, subject: { name, version: null, kind }, env, conclusion: c, confidence: { level: l, basis: 'measured-local' }, reasons: [{ code, severity, messageId: code, params }], remediation: rems.map((rk) => remediationOf(rk, id, name, env.profile)), missingEvidence: miss, evidence: ev, generatedAt })
  }
  const miss = (name: S, code: S, params: Readonly<Record<S, S | number>>, detail: S, id: S, missKey: S, preset?: S) =>
    push(name, code, 'warn', params, ['probe'], detail, id, 'unknown', 'low', [missKey], 'entry', preset)
  for (const e of s.entries) {
    const j = phaseConclusion(e)
    if (j !== null) push(e.moduleName, j.code, j.severity, j.params, j.remediation, `phase=${e.fiberPhase ?? 'none'} enabled=${e.enabled}`, e.entryId, j.conclusion, j.conclusion === 'blocked' ? 'high' : 'medium')
  }
  for (const r of missing) if (r.module !== null) miss(r.module, 'runtime.missing-entry', { entryId: r.entryId, module: r.module }, `missing: ${r.entryId}`, r.entryId, 'missing.fiber')
  for (const a of ambiguous) miss(a.module ?? a.entryId, 'runtime.ambiguous-entry', { entryId: a.entryId, candidates: a.candidates.join(', '), count: a.candidates.length }, `ambiguous "${a.entryId}"`, a.entryId, 'missing.row-identity')
  for (const e of undeclared) if (e.enabled) push(e.moduleName, 'runtime.undeclared-entry', 'info', { entryId: e.entryId, module: e.moduleName, phase: e.fiberPhase ?? 'none' }, ['report'], `undeclared: ${e.entryId}`, e.entryId, 'risky')
  for (const p of s.presets) {
    if (p.broken !== null) {
      push(`preset:${p.id}`, 'runtime.preset-unjudged', 'warn', { preset: p.id, reason: p.broken }, ['probe'], `preset ${p.id} broken: ${p.broken}`, p.id, 'unknown', 'low', ['missing.preset-phase'], 'set', p.id)
      continue
    }
    for (const r of p.rows) {
      const id = r.entryId ?? r.moduleName, pr = { preset: p.id, entryId: id, module: r.moduleName }
      if (r.enabled === 'conditional') miss(r.moduleName, 'runtime.preset-conditional', { ...pr, condition: r.condition ?? 'unknown' }, `preset ${p.id} ${id}: conditional`, id, 'missing.preset-context', p.id)
      else if (r.enabled !== false && r.fiberPhase === 'failed') push(r.moduleName, 'runtime.preset-fiber-failed', 'block', pr, ['disable-entry', 'report'], `preset ${p.id} ${id}: failed`, id, 'blocked', 'high', [], 'entry', p.id)
      else if (r.enabled !== false && r.fiberPhase === null) miss(r.moduleName, 'runtime.preset-no-fiber', pr, `preset ${p.id} ${id}: no live fiber`, id, 'missing.preset-phase', p.id)
    }
  }
  for (const d of findPresetDivergence(s.presets)) push(d.moduleName, 'runtime.preset-divergence', 'info', { entryId: d.entryId, presets: d.summary }, ['report'], `divergent: ${d.summary}`, d.entryId, 'risky', 'medium')
  return out
}

export function findPresetDivergence(presets: readonly InventoryPreset[]): readonly { readonly entryId: S; readonly moduleName: S; readonly summary: S }[] {
  const seen = new Map<S, { moduleName: S; phases: Map<S, S[]> }>()
  for (const p of presets) {
    if (p.broken !== null) continue
    for (const r of p.rows) {
      if (r.enabled !== true) continue
      const entryId = r.entryId ?? r.moduleName, phase = r.fiberPhase ?? 'none', b = seen.get(entryId) ?? { moduleName: r.moduleName, phases: new Map<S, S[]>() }
      pushBucket(b.phases, phase, p.id)
      seen.set(entryId, b)
    }
  }
  return [...seen.entries()].filter(([, b]) => b.phases.size >= 2)
    .map(([entryId, b]) => ({ entryId, moduleName: b.moduleName, summary: [...b.phases].sort(([a], [x]) => compareAscii(a, x)).map(([ph, ids]) => `${ph}@${[...ids].sort(compareAscii).join('+')}`).join(' vs ') }))
    .sort(byId)
}

export const evidenceMethod = (t: InventoryTransport | null): S =>
  t === 'remote' ? 'plugin-inventory/list' : t === 'in-process-projection' ? 'readPluginInventory (in-process projection)' : 'inventory snapshot (transport unstated)'

export function compareInventory(snapshot: InventorySnapshot, declared: readonly DeclaredRow[]): { readonly missing: readonly DeclaredRow[]; readonly undeclared: readonly InventoryEntry[]; readonly ambiguous: readonly { readonly entryId: S; readonly module: S | null; readonly candidates: readonly S[] }[] } {
  const idx = indexRuntimeIds(snapshot), missing: DeclaredRow[] = [], ambiguous: { entryId: S; module: S | null; candidates: readonly S[] }[] = [], claimed = new Set<S>()
  for (const row of declared) {
    const r = resolveRuntimeId(idx, row.entryId, row.module)
    if (r.kind === 'matched') claimed.add(r.entryId)
    else if (r.kind === 'ambiguous') {
      ambiguous.push({ entryId: row.entryId, module: row.module, candidates: r.candidates })
      for (const c of r.candidates) claimed.add(c)
    } else if (row.module !== null) missing.push(row)
  }
  return { missing: missing.sort(byId), undeclared: snapshot.entries.filter((e) => !claimed.has(e.entryId)).sort(byId), ambiguous: ambiguous.sort(byId) }
}

export function indexRuntimeIds(snapshot: InventorySnapshot): RuntimeIdIndex {
  const exact = new Set<S>(), byTail = new Map<S, S[]>(), moduleOf = new Map<S, S>()
  for (const e of snapshot.entries) {
    exact.add(e.entryId)
    moduleOf.set(e.entryId, e.moduleName)
    const cut = e.entryId.lastIndexOf(':')
    if (cut !== -1) pushBucket(byTail, e.entryId.slice(cut + 1), e.entryId)
  }
  return { exact, byTail, moduleOf }
}

export const packageNameOf = (moduleName: S): S => {
  const parts = moduleName.split('/')
  return moduleName.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? moduleName)
}

export function resolveRuntimeId(index: RuntimeIdIndex, declaredId: S, declaredModule: S | null = null): { readonly kind: 'matched'; readonly entryId: S } | { readonly kind: 'ambiguous'; readonly candidates: readonly S[] } | { readonly kind: 'absent' } {
  if (index.exact.has(declaredId)) return { kind: 'matched', entryId: declaredId }
  const tails = index.byTail.get(declaredId) ?? [], wanted = declaredModule === null ? null : packageNameOf(declaredModule)
  const cands = wanted === null ? [...tails] : tails.filter((id) => {
    const m = index.moduleOf.get(id)
    return m !== undefined && packageNameOf(m) === wanted
  })
  return cands.length === 1 ? { kind: 'matched', entryId: cands[0]! } : cands.length > 1 ? { kind: 'ambiguous', candidates: [...cands].sort(compareAscii) } : { kind: 'absent' }
}

function remediationOf(kind: InvRemKind, id: S, mod: S, profile: S): Remediation {
  const m = `remediation.${kind}`
  if (kind === 'disable-entry') return { kind, messageId: m, params: { id, owners: 'patch:profile' }, note: `disable entry "${id}" in later patch` }
  const note = kind === 'probe' ? `run isolated probe for "${mod}"` : kind === 'remove-plugin' ? `remove "${mod}"` : `report entry "${id}" (${mod}) on profile "${profile}"`
  return { kind, messageId: m, note }
}

export type CapabilityTool = Readonly<{ name: S; description: S | null }>
export type CapabilitySnapshot = Readonly<{ registry: 'tools' | null; tools: readonly CapabilityTool[]; sampledAt: S; transport: InventoryTransport | null; unjudged: readonly S[]; readError: S | null; presentation: S | null; presentationError: S | null }>
export type CapabilityMeta = Readonly<{ sampledAt: S }>
export type CapabilityDiff = Readonly<{ removed: readonly S[]; added: readonly S[]; unchanged: number }>

export function parseCapabilitySnapshot(value: unknown, meta: CapabilityMeta): Result<CapabilitySnapshot, CoreError> {
  const invalid = (detail: S): Result<never, CoreError> => err({ code: 'capabilities-invalid', detail })
  if (!isRecord(value)) return invalid('capabilities is not an object')
  const reg = value['registry']
  if (reg !== null && reg !== 'tools' && reg !== undefined) return invalid(`registry is ${JSON.stringify(reg)}, expected "tools" or null`)
  if (!Array.isArray(value['tools'])) return invalid('tools is missing or is not an array')
  const tools: CapabilityTool[] = [], seen = new Set<S>()
  for (let i = 0; i < value['tools'].length; i++) {
    const c = value['tools'][i]
    if (!isRecord(c)) return invalid(`tools[${i}] is not an object`)
    const name = readStr(c['name'])?.trim() ?? ''
    if (name === '') return invalid(`tools[${i}] has no name`)
    if (seen.has(name)) return invalid(`tool "${name}" appears twice in one snapshot`)
    seen.add(name)
    tools.push({ name, description: readStr(c['description']) })
  }
  const transport = readTransportValue(value['transport'])
  if (transport === 'invalid') return invalid(`transport is ${JSON.stringify(value['transport'])}`)
  const rs = (k: S): S | null => readStr(value[k])
  return ok({
    registry: reg === undefined ? null : (reg as 'tools' | null), tools: tools.sort((a, b) => compareAscii(a.name, b.name)),
    sampledAt: rs('sampled_at') ?? rs('sampledAt') ?? meta.sampledAt, transport,
    unjudged: Array.isArray(value['unjudged']) ? value['unjudged'].filter((e): e is S => typeof e === 'string').sort(compareAscii) : [],
    readError: rs('read_error'), presentation: rs('presentation'), presentationError: rs('presentation_error'),
  })
}

export function diffCapabilities(before: CapabilitySnapshot, after: CapabilitySnapshot): CapabilityDiff {
  const b = new Set(before.tools.map((t) => t.name)), a = new Set(after.tools.map((t) => t.name))
  return { removed: [...b].filter((n) => !a.has(n)).sort(compareAscii), added: [...a].filter((n) => !b.has(n)).sort(compareAscii), unchanged: [...b].filter((n) => a.has(n)).length }
}
