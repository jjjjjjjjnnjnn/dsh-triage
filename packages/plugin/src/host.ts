/** Cordis host entry. */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { basename, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { judgeUpgradeImpact, loadEnv, resolveDistTagTarget } from '@dsh-triage/core'
import { fetchPackument } from '@dsh-triage/signals'
import { auditJsonPayload, auditRedactRoots, loadAuditData } from './audit-data.js'
import { errMsg } from './cli-shared.js'
import { AUDIT_ROUTE_PATH, createAuditRouteHandler } from './host-audit-route.js'
import { createSummaryRouteHandler, SUMMARY_ROUTE_PATH } from './host-summary-route.js'
import { createCompatVerdictTool, type ToolsRegistryLike } from './host-tool.js'
import { createUpgradeRouteHandler } from './host-upgrade-route.js'
import { buildProfileSummary } from './summary.js'

type S = string
export type HostConfig = Readonly<{ auditRoute?: boolean; agentTool?: boolean; locale?: 'auto' | 'en' | 'zh' }>
export interface WebServerLike { register(route: { readonly kind: 'exact'; readonly path: S; readonly handler: (request: IncomingMessage, response: ServerResponse) => Promise<void> | void }): () => void }
export type HostContext = Readonly<{
  baseUrl?: S | URL; webServer?: WebServerLike; tools?: ToolsRegistryLike
  inject?: (deps: readonly S[], callback: (scoped: HostContext) => void) => unknown
  effect?: (callback: () => (() => void) | void, label?: S) => unknown
  logger?: { readonly info?: (message: S) => void }; get?: (name: S) => unknown
}>
export const name = 'compat-verdict'

export function resolveProfileFromBaseUrl(baseUrl: S | URL | undefined): { dshHome: S; profile: S } | null {
  if (baseUrl === undefined) return null
  let p = ''
  if (baseUrl instanceof URL) {
    if (baseUrl.protocol !== 'file:') return null
    p = fileURLToPath(baseUrl)
  } else if (baseUrl.startsWith('file:')) {
    try { p = fileURLToPath(baseUrl) } catch { return null }
  } else p = baseUrl
  const profDir = /\.ya?ml$/i.test(p = p.replace(/[\\/]+$/, '')) ? dirname(p) : p, profile = basename(profDir), profsDir = dirname(profDir)
  return profile === '' || basename(profsDir) !== 'profiles' ? null : { dshHome: dirname(profsDir), profile }
}

function readSvc<T>(ctx: HostContext, key: S, has: (v: unknown) => v is T): T | undefined {
  for (const read of [() => (ctx as unknown as Record<S, unknown>)[key], () => (typeof ctx.get === 'function' ? ctx.get(key) : undefined)]) {
    try {
      const v = read()
      if (has(v)) return v
    } catch {}
  }
  return undefined
}
export const readWebServer = (ctx: HostContext): WebServerLike | undefined => readSvc<WebServerLike>(ctx, 'webServer', (v): v is WebServerLike => typeof (v as WebServerLike | undefined)?.register === 'function')
export const readTools = (ctx: HostContext): ToolsRegistryLike | undefined => readSvc<ToolsRegistryLike>(ctx, 'tools', (v): v is ToolsRegistryLike => typeof (v as ToolsRegistryLike | undefined)?.register === 'function')
const announce = (ctx: HostContext, m: S): void => {
  ctx.logger?.info?.(m)
  console.log(`dsh-triage: ${m}`)
}

function mount(ctx: HostContext, deps: readonly S[], label: S, fn: (scope: HostContext) => void): void {
  if (typeof ctx.inject !== 'function') return announce(ctx, `${label} skipped (no ctx.inject)`)
  try {
    ctx.inject(deps, (s) => {
      try { fn(s) } catch (e) { announce(ctx, `${label} failed to mount: ${errMsg(e)}`) }
    })
  } catch (e) { announce(ctx, `${label} skipped: ${errMsg(e)}`) }
}
const runFx = (s: HostContext, fn: () => (() => void) | void, lbl: S): void => { void (typeof s.effect === 'function' ? s.effect(fn, lbl) : fn()) }
const C_KEY: Record<S, 'would_be_denied' | 'cannot_tell' | 'improved' | 'likely_fine'> = { 'would-be-denied': 'would_be_denied', 'cannot-tell': 'cannot_tell', improved: 'improved', 'likely-fine': 'likely_fine' }
const srcOf = (v: unknown) => (v === 'kernel-asar' || v === 'kernel' || v === 'inferred' ? v : null)

const outR = (status: 400 | 409 | 502 | 504, message: S) => ({ ok: false as const, status, message })

export function apply(ctx: HostContext, config: HostConfig = {}): void {
  const bound = resolveProfileFromBaseUrl(ctx.baseUrl)
  if (bound === null) return announce(ctx, `mounted without a profile anchor (${String(ctx.baseUrl)}); route and tool unavailable`)
  const readLiveEnv = async () => {
    const l = await loadEnv({ dshHome: bound.dshHome, profile: bound.profile })
    return l.ok ? { ok: true as const, env: l.value } : { ok: false as const, message: `${l.error.code} — ${l.error.detail}` }
  }

  if (config.auditRoute !== false) {
    const scan = async () => {
      const er = await readLiveEnv()
      if (!er.ok) return er
      const d = await loadAuditData({ env: er.env, dshHome: bound.dshHome, stamp: new Date().toISOString(), snapshotPath: null, noRedact: false })
      return d.ok ? { ok: true as const, data: d.data, payload: auditJsonPayload(d.data, { noRedact: false, roots: auditRedactRoots(bound.dshHome) }) } : { ok: false as const, message: d.message }
    }
    mount(ctx, ['webServer'], `read-only ${AUDIT_ROUTE_PATH}`, (scope) => {
      const ws = readWebServer(scope)
      if (ws === undefined) return announce(ctx, `read-only ${AUDIT_ROUTE_PATH} skipped (no webServer)`)
      const auditH = createAuditRouteHandler({ read: () => scan().then((s) => (s.ok ? { ok: true, payload: s.payload } : s)) })
      const sumH = createSummaryRouteHandler({
        read: async () => {
          const t0 = Date.now(), s = await scan()
          if (!s.ok) return s
          const env = (s.payload['env'] ?? {}) as Record<S, unknown>, str = (k: S): S | null => (typeof env[k] === 'string' ? (env[k] as S) : null)
          return { ok: true, body: { env: { dsh: str('dsh'), dshSource: srcOf(env['dshSource']), profile: str('profile'), platform: str('platform'), arch: str('arch') }, summary: { zh: buildProfileSummary(s.data, { locale: 'zh' }), en: buildProfileSummary(s.data, { locale: 'en' }) }, ms: Date.now() - t0 } }
        },
      })
      const upgH = createUpgradeRouteHandler({
        read: async (tag) => {
          const t0 = Date.now(), stamp = new Date().toISOString()
          let timer: ReturnType<typeof setTimeout> | null = null
          const p = await Promise.race([
            fetchPackument('@deepseek-ai/dsh', { at: stamp, timeoutMs: 10_000 }),
            new Promise<Awaited<ReturnType<typeof fetchPackument>>>((res) => { timer = setTimeout(() => res({ ok: false, error: { code: 'network-error', detail: 'registry read exceeded 10s', source: 'timeout' } }), 10_000) }),
          ]).finally(() => { if (timer !== null) clearTimeout(timer) })
          if (!p.ok) return outR(502, `registry unavailable: ${p.error.code} — ${p.error.detail}`)
          const r = resolveDistTagTarget({ requested: tag, distTags: p.value.distTags })
          if (!r.ok) return outR(502, 'detail' in r ? String(r.detail) : 'dist-tag unresolved')
          const sc = await scan()
          if (!sc.ok) return outR(409, sc.message)
          const j = judgeUpgradeImpact({ env: sc.data.env, target: r.version, bundles: sc.data.bundles, rows: sc.data.rows, generatedAt: stamp, profileSource: 'live' })
          if (!j.ok) return outR(400, j.detail)
          const ms = Date.now() - t0
          if (ms > 20_000) return outR(504, `scan took ${ms}ms (>20s)`)
          const imp = j.impact
          return {
            ok: true,
            body: {
              target: { tag, version: imp.target, relation: imp.target_relation }, profile: imp.profile, current: imp.current, counts: imp.counts,
              buckets: imp.buckets.map((b) => ({ bucket: b, count: imp.counts[C_KEY[b]!] })),
              units: imp.units.slice(0, 20).map(({ bucket, kind, name, version, id }) => ({ bucket, kind, name, version, id })),
              more: Math.max(0, imp.units.length - 20), registry: imp.registry, ms,
              limits: ['declaration layer only; not runtime measurement', 'target is npm dist-tag at click time', 'no profile is modified'],
            },
          }
        },
      })
      const combined = (req: IncomingMessage, res: ServerResponse) => (typeof req.url === 'string' && /[?&]upgrade=/.test(req.url) ? upgH(req, res) : sumH(req, res))
      runFx(scope, () => {
        const stops: Array<() => void> = []
        for (const [label, path, fn] of [['audit', AUDIT_ROUTE_PATH, auditH], ['summary', SUMMARY_ROUTE_PATH, combined]] as const) {
          try { stops.push(ws.register({ kind: 'exact', path, handler: fn })) } catch (e) { announce(ctx, `${label} route failed: ${errMsg(e)}`) }
        }
        return () => { for (const stop of stops) stop() }
      }, 'compat-triage: audit routes')
      announce(ctx, `read-only ${AUDIT_ROUTE_PATH} + ${SUMMARY_ROUTE_PATH} registered (profile ${bound.profile})`)
    })
  }
  if (config.agentTool !== false) {
    mount(ctx, ['tools'], 'compat_verdict tool', (scope) => {
      const tools = readTools(scope)
      if (tools === undefined) return announce(ctx, 'compat_verdict tool skipped (no tools)')
      runFx(scope, () => tools.register(createCompatVerdictTool({ locale: config.locale ?? 'auto', redactionRoots: [homedir(), bound.dshHome], readEnv: readLiveEnv })), 'compat-triage: compat_verdict tool')
      announce(ctx, `compat_verdict tool registered (profile ${bound.profile})`)
    })
  }
}

export default { name, apply }
