/** Panel Host guard. */

const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]'] as const
const WILDCARD = new Set(['0.0.0.0', '::', '[::]'])

export interface HostInput { readonly host?: string; readonly boundHost?: string; readonly port: number; readonly allowHosts?: readonly string[] }
export interface HostJudgement { readonly ok: boolean; readonly reason: string | null }

const BAD_HOST = /[\u0000-\u001f\u007f\s]/
const norm = (v: string): string => v.trim().toLowerCase().replace(/\.(?=:|$)/, '')
const hasPort = (v: string): boolean => /^\[[^\]]+\]:\d+$/.test(v) || /^[^:]+:\d+$/.test(v)

export function allowedHosts(input: HostInput): string[] {
  const port = input.port
  const bound = norm(input.boundHost ?? '127.0.0.1')
  const allowed = new Set<string>(LOOPBACK.map((n) => `${n}:${port}`))
  if (!WILDCARD.has(bound) && bound !== '') {
    const name = bound.includes(':') && !bound.startsWith('[') ? `[${bound}]` : bound
    allowed.add(`${name}:${port}`)
  }
  for (const raw of input.allowHosts ?? []) {
    if (BAD_HOST.test(raw)) continue
    const e = norm(raw)
    if (e !== '') allowed.add(hasPort(e) ? e : `${e}:${port}`)
  }
  return [...allowed].sort()
}

export function judgeHost(input: HostInput): HostJudgement {
  const raw = input.host
  if (typeof raw !== 'string' || raw === '') return { ok: false, reason: 'request carries no Host header; a browser always sends one' }
  if (BAD_HOST.test(raw)) return { ok: false, reason: `Host ${JSON.stringify(raw)} contains invalid whitespace or control characters` }
  const host = norm(raw)
  if (host === '') return { ok: false, reason: 'request carries no Host header; a browser always sends one' }
  const allowed = allowedHosts(input)
  if (allowed.includes(host)) return { ok: true, reason: null }
  if (!hasPort(host) && input.port === 80 && allowed.includes(`${host}:80`)) return { ok: true, reason: null }
  return { ok: false, reason: `Host ${JSON.stringify(host)} is not the address this panel is bound to; expected one of ${allowed.join(', ')} (a DNS-rebinding page sends its own name here — Host header allowlist (ADR-0014; loopback / --allow-host))` }
}
