/** Audit route & bridge guard. */

import type { IncomingMessage, ServerResponse } from 'node:http'

export const AUDIT_ROUTE_PATH = '/compat-triage/audit'
export const CLIENT_MARKER_HEADER = 'x-dsh-triage-client'
export const CLIENT_MARKER_VALUE = 'settings-tab'

export interface AuditRouteDeps {
  readonly read: () => Promise<{ ok: true; payload: unknown } | { ok: false; message: string }>
}

export function auditRequestVerdict(input: {
  readonly method: string | undefined; readonly origin: string | undefined; readonly secFetchSite: string | undefined
  readonly host: string | undefined; readonly clientMarker?: string | undefined
}): { ok: true } | { ok: false; status: number; error: string } {
  if (input.method !== 'GET' && input.method !== 'HEAD') return { ok: false, status: 405, error: 'only GET is allowed' }
  if (input.origin !== undefined && input.origin !== '') {
    const exp = input.host === undefined ? null : [`http://${input.host}`, `https://${input.host}`]
    return exp !== null && exp.includes(input.origin) ? { ok: true } : { ok: false, status: 403, error: 'cross-origin request refused' }
  }
  if (input.secFetchSite !== undefined && input.secFetchSite !== '') {
    return input.secFetchSite === 'same-origin' ? { ok: true } : { ok: false, status: 403, error: input.secFetchSite === 'cross-site' ? 'cross-origin request refused' : 'request carries no same-origin evidence' }
  }
  return input.clientMarker === CLIENT_MARKER_VALUE ? { ok: true } : { ok: false, status: 403, error: 'request carries no same-origin evidence' }
}

const headerOf = (req: IncomingMessage, name: string): string | undefined => {
  const v = req.headers[name]
  return typeof v === 'string' ? v : Array.isArray(v) ? v[0] : undefined
}

export const guardInputOf = (request: IncomingMessage): Parameters<typeof auditRequestVerdict>[0] => ({
  method: request.method, origin: headerOf(request, 'origin'), secFetchSite: headerOf(request, 'sec-fetch-site'),
  host: headerOf(request, 'host'), clientMarker: headerOf(request, CLIENT_MARKER_HEADER),
})

export function sendJson(response: ServerResponse, status: number, payload: unknown, hdrs: Record<string, string> = {}): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...hdrs })
  response.end(`${JSON.stringify(payload, null, 2)}\n`)
}

export function guardedRouteHandler(serve: (request: IncomingMessage, response: ServerResponse) => Promise<void>): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  return async (request, response) => {
    const v = auditRequestVerdict(guardInputOf(request))
    if (!v.ok) return sendJson(response, v.status, { error: v.error })
    try { await serve(request, response) } catch (e) {
      if (!response.headersSent) sendJson(response, 500, { error: e instanceof Error ? e.message : String(e) })
    }
  }
}

export const SUMMARY_ROUTE_PATH = '/compat-triage/summary'
export const UPGRADE_ROUTE_PATH = '/compat-triage/upgrade'
export const UPGRADE_TAGS = ['next', 'latest'] as const
export type UpgradeTag = (typeof UPGRADE_TAGS)[number]
export type SummaryRouteDeps = Readonly<{ read: () => Promise<{ ok: true; body: unknown } | { ok: false; message: string }> }>
export type UpgradeRouteDeps = Readonly<{ read: (tag: UpgradeTag) => Promise<{ ok: true; body: unknown } | { ok: false; status: 400 | 409 | 502 | 504; message: string }> }>

type RouteOutcome = { ok: true; body: unknown } | { ok: false; status?: number; message: string }
const jsonRoute = (read: () => Promise<RouteOutcome>) =>
  guardedRouteHandler(async (_req, res) => {
    const l = await read()
    sendJson(res, l.ok ? 200 : (l.status ?? 409), l.ok ? l.body : { error: l.message })
  })

export const createAuditRouteHandler = (deps: AuditRouteDeps) =>
  jsonRoute(async () => {
    const l = await deps.read()
    return l.ok ? { ok: true, body: l.payload } : l
  })

export const createSummaryRouteHandler = (deps: SummaryRouteDeps) => jsonRoute(deps.read)

export function parseUpgradeTag(url: string | undefined): UpgradeTag | null {
  let req: string | null = null
  try { req = new URL(String(url ?? '/'), 'http://127.0.0.1').searchParams.get('to') } catch { return null }
  return req === null || req === '' ? 'next' : UPGRADE_TAGS.includes(req as UpgradeTag) ? (req as UpgradeTag) : null
}

export const createUpgradeRouteHandler = (deps: UpgradeRouteDeps) =>
  guardedRouteHandler(async (req, res) => {
    const tag = parseUpgradeTag(req.url)
    if (tag === null) return sendJson(res, 400, { error: `--to must be one of ${UPGRADE_TAGS.join(', ')}; got ${String(req.url)}` })
    const l = await deps.read(tag)
    sendJson(res, l.ok ? 200 : l.status, l.ok ? l.body : { error: l.message })
  })
