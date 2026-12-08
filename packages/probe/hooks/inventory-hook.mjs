/** T-201 inventory probe. */

import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const name = 'triage-inventory-probe'
export const inject = ['loader']
const TRANSIENT = new Set(['pending', 'loading', 'unloading'])
let applyCount = 0
let newestGen = 0

export function apply(ctx, config = {}) {
  const { out = null, selfId = 'triage-inventory-probe', timeoutMs = 15000, intervalMs = 250, retryMs = 20000, resolveFrom: rf = null, profile = null, runtimeVersion = null } = config
  if (out === null) throw new Error('triage-inventory-probe needs config.out')
  const settleMs = Number(timeoutMs), intMs = Number(intervalMs), retMs = Number(retryMs)
  const t0 = Date.now(), gen = ++applyCount, atts = []
  newestGen = gen
  const write = (p) => writeFileSync(out, `${JSON.stringify(p, null, 2)}\n`, 'utf8'), isNew = () => gen === newestGen
  const base = () => ({ kind: 'live', sampled_at: new Date().toISOString(), transport: 'in-process-projection', method: 'readPluginInventory', profile, runtime_version: runtimeVersion, wait_ms: Date.now() - t0, applies: gen, attempts: atts, settle_timeout_ms: settleMs })

  let p = null, snap = null
  const logErr = (e) => attEntry(atts.length + 1, Date.now() - t0, e, ctx)
  void (async () => {
    for (;;) {
      try {
        p ??= await loadProj(rf)
        snap = await p.readPluginInventory(ctx)
        atts.push({ n: atts.length + 1, ms: Date.now() - t0, ok: true, fiber_state: fState(ctx) })
        break
      } catch (e) {
        atts.push(logErr(e))
        if (fState(ctx) !== 2 || Date.now() - t0 >= retMs) break
        await sleep(Math.min(2_000, 250 * 2 ** Math.min(atts.length - 1, 3)))
      }
    }
    if (snap === null) {
      if (!isNew()) return
      const last = atts.at(-1) ?? null
      try { write({ ...base(), settled: false, error: { name: last?.code ?? 'measurement', message: last?.error ?? 'inventory unreadable', code: last?.code ?? 'other', attempts: atts.length, fiber_state: last?.fiber_state ?? null, stack_first_line: '' } }) } catch {}
      return
    }
    const pub = (cur, settled, provisional) => {
      const sid = selfIdOf(cur.entries, selfId), cleaned = sid === null ? cur : { ...cur, entries: cur.entries.filter((e) => e.entryId !== sid) }, b = base()
      write({ ...b, settled, provisional, excluded: sid === null ? [] : [{ entryId: sid, reason: 'probe overlay row' }], snapshot: { ...cleaned, transport: 'in-process-projection' }, host_summary: summarize(cleaned), capabilities: readCaps(ctx, b.sampled_at) })
    }
    if (isNew()) try { pub(snap, false, true) } catch {}
    const ss = Date.now()
    let settled = false
    for (;;) {
      const sid = selfIdOf(snap.entries, selfId)
      settled = snap.entries.every((e) => e.entryId === sid || !TRANSIENT.has(e.fiberPhase)) && (snap.agentPresets ?? []).every((pr) => (pr.rows ?? []).every((r) => !TRANSIENT.has(r.fiberPhase)))
      if (settled || Date.now() - ss >= settleMs) break
      await sleep(intMs)
      if (!isNew() || fState(ctx) !== 2) break
      try { snap = await p.readPluginInventory(ctx) } catch (e) {
        atts.push(logErr(e))
        break
      }
    }
    if (isNew()) pub(snap, settled, false)
  })()
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fState = (ctx) => (typeof ctx?.fiber?.state === 'number' ? ctx.fiber.state : null)
const desc = (e) => (e instanceof Error ? e.message : String(e))
const errCode = (e) => (/inactive context/i.test(desc(e)) ? 'inactive-context' : /Cannot find module|ERR_MODULE_NOT_FOUND|ERR_PACKAGE_PATH_NOT_EXPORTED/i.test(desc(e)) ? 'projection-missing' : 'other')
const attEntry = (n, ms, e, ctx) => ({ n, ms, ok: false, code: errCode(e), error: desc(e).slice(0, 240), fiber_state: fState(ctx), store_has_loader: ctx?.fiber?.store != null && Object.prototype.hasOwnProperty.call(ctx.fiber.store, 'loader') })
const selfIdOf = (entries, selfId) => entries.find((e) => e.entryId === selfId || e.entryId.endsWith(`:${selfId}`))?.entryId ?? null

function readCaps(ctx, at) {
  const base = { sampled_at: at, transport: 'in-process-projection', unjudged: ['commands', 'skills', 'settings'] }
  let reg
  try { reg = ctx.get('tools') } catch (e) { return { ...base, registry: null, tools: [], read_error: `ctx.get('tools') threw: ${desc(e)}` } }
  if (reg == null) return { ...base, registry: null, tools: [] }
  let pres = 'deployment-default', presErr = null, disp = null
  try {
    const d = typeof reg.presentAs === 'function' ? reg.presentAs('native') : null
    if (typeof d === 'function') {
      pres = 'native (forced by probe, disposed)'
      disp = d
    } else presErr = 'tools.presentAs() unavailable'
  } catch (e) { presErr = `tools.presentAs('native') threw: ${desc(e)}` }
  try {
    const schemas = typeof reg.schemas === 'function' ? reg.schemas() : null
    if (!Array.isArray(schemas)) return { ...base, registry: 'tools', tools: [], presentation: pres, presentation_error: presErr, read_error: 'tools.schemas() not an array' }
    const tools = schemas.map((s) => ({ name: typeof s?.name === 'string' ? s.name : '', description: typeof s?.description === 'string' && s.description !== '' ? s.description : null })).filter((t) => t.name !== '')
    return { ...base, registry: 'tools', tools, presentation: pres, presentation_error: presErr }
  } catch (e) { return { ...base, registry: 'tools', tools: [], presentation: pres, presentation_error: presErr, read_error: `tools.schemas() threw: ${desc(e)}` } } finally {
    if (typeof disp === 'function') try { disp() } catch {}
  }
}

async function loadProj(rf) {
  const m = '@deepseek-ai/dsh-host-plugin-inventory'
  return import(rf === null ? m : pathToFileURL(createRequire(join(rf, '__triage_probe__.cjs')).resolve(m)).href)
}

function summarize(snap) {
  const by_phase = {}, cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0), ids = (fn) => snap.entries.filter(fn).map((e) => e.entryId).sort(), ps = snap.agentPresets
  for (const e of snap.entries) by_phase[e.fiberPhase ?? 'null'] = (by_phase[e.fiberPhase ?? 'null'] ?? 0) + 1
  return {
    entries: snap.entries.length, by_phase,
    phases: Object.fromEntries([...snap.entries].sort((a, b) => cmp(a.entryId, b.entryId)).map((e) => [e.entryId, e.fiberPhase ?? 'none'])),
    failed: ids((e) => e.enabled && e.fiberPhase === 'failed'),
    no_fiber_enabled: ids((e) => e.enabled && e.fiberPhase === null),
    disabled: ids((e) => !e.enabled),
    presets: Array.isArray(ps) ? {
      groups: ps.length, broken: ps.filter((p) => p.broken !== undefined).map((p) => p.id),
      rows: ps.reduce((t, p) => t + (p.rows?.length ?? 0), 0),
      conditional: ps.flatMap((p) => (p.rows ?? []).filter((r) => r.enabled === 'conditional').map((r) => `${p.id}:${r.entryId ?? r.moduleName}`)),
      by_preset: Object.fromEntries([...ps].sort((a, b) => cmp(a.id, b.id)).map((p) => [p.id, Object.fromEntries((p.rows ?? []).map((r) => [r.entryId ?? r.moduleName, `${r.enabled === true ? 'on' : r.enabled === false ? 'off' : 'conditional'}:${r.fiberPhase ?? 'none'}`]).sort(([a], [b]) => cmp(String(a), String(b))))])),
    } : null,
  }
}
