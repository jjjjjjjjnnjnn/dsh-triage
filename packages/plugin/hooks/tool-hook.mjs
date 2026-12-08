import { writeFileSync } from 'node:fs'

export const name = 'triage-tool-probe', inject = ['tools']
let applyN = 0, latestGen = 0

export function apply(ctx, cfg = {}) {
  const out = cfg.out ?? null
  if (out === null) throw new Error('triage-tool-probe needs config.out')
  const tool = cfg.toolName ?? 'compat_verdict', calls = Array.isArray(cfg.calls) ? cfg.calls : []
  const waitMs = Number(cfg.waitMs ?? 30000), started = Date.now(), gen = ++applyN
  latestGen = gen
  const live = () => gen === latestGen, T = ctx.tools

  void (async () => {
    let def = null, waited = 0
    for (;;) {
      try { def = typeof T.get === 'function' ? T.get(tool) : null } catch { def = null }
      if (def != null || (waited = Date.now() - started) >= waitMs) break
      await new Promise((r) => setTimeout(r, 250))
      if (!live()) return
    }
    let schemas = [], schemasErr = null
    try {
      const r = typeof T.schemas === 'function' ? T.schemas() : null
      if (Array.isArray(r)) schemas = r
      else schemasErr = 'tools.schemas() did not return an array'
    } catch (e) { schemasErr = describe(e) }
    const vis = schemas.find((s) => s?.name === tool) ?? null, results = [], neg = `${tool}__not_registered`
    for (const [i, spec] of calls.entries()) {
      results.push(await callOnce(T, def, tool, spec, i))
      if (!live()) return
    }
    let absent
    try { absent = { name: neg, found: (typeof T.get === 'function' ? T.get(neg) : undefined) != null } } catch (e) { absent = { name: neg, found: null, error: describe(e) } }
    const props = vis?.parameters?.properties, req = vis?.parameters?.required
    writeFileSync(out, `${JSON.stringify({
      kind: 'agent-tool', settled: true, sampled_at: new Date().toISOString(), profile: cfg.profile ?? null,
      runtime_version: cfg.runtimeVersion ?? null, wait_ms_wall_clock: Date.now() - started,
      tool: { name: tool, registered: def != null, registration_waited_ms: waited, definition_has_execute: typeof def?.execute === 'function', definition_timeout_ms: typeof def?.timeoutMs === 'number' ? def.timeoutMs : null },
      model_visible: {
        in_schemas: vis !== null, description_chars: typeof vis?.description === 'string' ? vis.description.length : 0,
        parameter_keys: isRec(props) ? Object.keys(props) : [], required: Array.isArray(req) ? req : [],
        tool_count: schemas.length, schema_names: schemas.map((s) => s?.name).filter((v) => typeof v === 'string').slice(0, 60), error: schemasErr,
      },
      calls: results, negative_control: absent,
    }, null, 2)}\n`, 'utf8')
  })()
}

async function callOnce(T, def, tool, spec, index) {
  const args = { package: spec }, base = { spec, index }
  if (def == null) return { ...base, via: 'none', is_error: true, detail: 'the tool never registered in this Host' }
  const t0 = Date.now()
  let refusal
  if (typeof T.execute === 'function') {
    try {
      const res = await T.execute({ callId: `triage-probe-${index}`, name: tool, arguments: args, signal: AbortSignal.timeout(60_000) })
      const val = res?.isError === true ? null : res?.value
      if (typeof val === 'string') return { ...base, via: 'registry', is_error: false, ms: Date.now() - t0, ...summarize(val) }
      refusal = res?.isError === true ? describe(res.error ?? res) : 'tools.execute() returned no value'
    } catch (e) { refusal = describe(e) }
  }
  const fb = await callDef(def, args, t0)
  return refusal === undefined ? { ...base, ...fb } : { ...base, ...fb, registry_refusal: refusal.slice(0, 240) }
}

async function callDef(def, args, t0) {
  try {
    const val = await def.execute(args, { signal: AbortSignal.timeout(60_000) })
    return { via: 'definition', ms: Date.now() - t0, ...(typeof val !== 'string' ? { is_error: true, detail: 'execute() did not return a string' } : { is_error: false, ...summarize(val) }) }
  } catch (e) { return { via: 'definition', is_error: true, ms: Date.now() - t0, detail: describe(e).slice(0, 400) } }
}

function summarize(value) {
  let p
  try { p = JSON.parse(value) } catch { return { is_error: true, detail: 'the tool returned a non-JSON string' } }
  return {
    conclusion: p?.conclusion ?? null, subject: p?.subject ?? null, admission: p?.admission ?? null,
    reason_message_ids: Array.isArray(p?.verdict?.reasons) ? p.verdict.reasons.map((r) => r?.messageId).filter((id) => typeof id === 'string') : [],
    missing_evidence: Array.isArray(p?.verdict?.missingEvidence) ? p.verdict.missingEvidence : [],
    limits: Array.isArray(p?.limits) ? p.limits.length : 0, payload_bytes: value.length, payload: p,
  }
}

const isRec = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
function describe(e) {
  if (typeof e === 'string') return e
  if (e instanceof Error) return `${e.name}: ${e.message}`
  if (isRec(e)) {
    const parts = [e.code, e.name, e.message].filter((p) => typeof p === 'string' && p !== '')
    if (parts.length > 0) return parts.join(': ')
    try {
      const t = JSON.stringify(e)
      if (t && t !== '{}') return t
    } catch {}
    return Object.prototype.toString.call(e)
  }
  return String(e)
}
