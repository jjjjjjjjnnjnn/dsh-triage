/** npm registry adapter (metadata only). */

import type { Evidence } from '@dsh-triage/core'

type S = string
export type NpmVersionManifest = Readonly<{ version: S; engines?: unknown; peerDependencies?: unknown; deprecated?: S }>
export type NpmPackument = Readonly<{ name: S; latest: S | null; versions: ReadonlyMap<S, NpmVersionManifest>; modified: S | null; distTags: Readonly<Record<S, S>>; publishedAt: Readonly<Record<S, S>> }>
export type SignalErrorCode = 'network-error' | 'not-found' | 'invalid-json' | 'invalid-payload' | 'unsupported'
export type SignalError = Readonly<{ code: SignalErrorCode; detail: S; source: S }>
export type FetchLike = (url: S, init?: Readonly<{ signal?: AbortSignal }>) => Promise<Readonly<{ ok: boolean; status: number; text(): Promise<S> }>>
export type NpmAdapterOptions = Readonly<{ registry?: S; fetchImpl?: FetchLike; timeoutMs?: number; at: S }>

const DEFAULT_REGISTRY = 'https://registry.npmjs.org'
export const encodePackageName = (name: S): S => name.replace('/', '%2F')

export async function fetchPackument(name: S, options: NpmAdapterOptions) {
  const url = `${options.registry ?? DEFAULT_REGISTRY}/${encodePackageName(name)}`, fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike)
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000)
  const netErr = (detail: S) => ({ ok: false as const, error: { code: 'network-error' as const, detail, source: url } })
  try {
    const response = await fetchImpl(url, { signal: controller.signal })
    if (response.status === 404) return { ok: false as const, error: { code: 'not-found' as const, detail: `npm has no package ${name}`, source: url } }
    if (!response.ok) return netErr(`HTTP ${response.status}`)
    const parsed = parsePackument(await response.text())
    return parsed.ok ? { ok: true as const, value: parsed.value } : parsed
  } catch (error) { return netErr(error instanceof Error ? error.message : String(error)) } finally { clearTimeout(timer) }
}

export function parsePackument(text: S): { readonly ok: true; readonly value: NpmPackument } | { readonly ok: false; readonly error: SignalError } {
  const fail = (code: SignalErrorCode, detail: S) => ({ ok: false as const, error: { code, detail, source: 'npm' } })
  let raw: unknown
  try { raw = JSON.parse(text) } catch (error) { return fail('invalid-json', error instanceof Error ? error.message : String(error)) }
  if (raw === null || typeof raw !== 'object') return fail('invalid-payload', 'packument is not an object')
  const r = raw as Record<S, unknown>, name = typeof r['name'] === 'string' ? r['name'] : '', distTags: Record<S, S> = {}, versions = new Map<S, NpmVersionManifest>(), publishedAt: Record<S, S> = {}
  const isObj = (v: unknown): v is Record<S, unknown> => v !== null && typeof v === 'object'
  if (isObj(r['dist-tags'])) for (const [t, v] of Object.entries(r['dist-tags'])) if (typeof v === 'string' && v.trim() !== '') distTags[t] = v.trim()
  if (isObj(r['versions'])) {
    for (const [ver, man] of Object.entries(r['versions'])) {
      if (!isObj(man)) continue
      versions.set(ver, { version: ver, engines: man['engines'], peerDependencies: man['peerDependencies'], deprecated: typeof man['deprecated'] === 'string' && man['deprecated'].trim() !== '' ? man['deprecated'] : undefined })
    }
  }
  const time = r['time'], modified = isObj(time) && typeof time['modified'] === 'string' ? time['modified'] : null
  if (isObj(time)) for (const [v, val] of Object.entries(time)) if (v !== 'created' && v !== 'modified' && typeof val === 'string' && val.trim() !== '') publishedAt[v] = val
  return { ok: true, value: { name, latest: distTags['latest'] ?? null, versions, modified, distTags, publishedAt } }
}

export const npmEvidence = (packument: NpmPackument, version: S, at: S): Evidence => ({
  id: `npm-${version}`, tier: 'declared', source: `npm:${packument.name}@${version}`, method: 'registry-metadata',
  at, detail: packument.modified === null ? undefined : `packument modified ${packument.modified}`,
})
