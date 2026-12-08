/** dsh.so registry adapter. */

import type { Evidence } from '@dsh-triage/core'
import type { FetchLike, SignalError } from './npm.js'

export type InstallVerificationState = 'passed' | 'failed' | 'unknown' | 'stale' | 'untested'
export interface InstallVerification { readonly name: string; readonly version: string | null; readonly dshVersion: string | null; readonly state: InstallVerificationState; readonly level: string | null; readonly verifiedAt: string | null; readonly raw: unknown }
export interface DshSoOptions { readonly baseUrl?: string; readonly fetchImpl?: FetchLike; readonly timeoutMs?: number }

const DEFAULT_BASE = 'https://www.dsh.so'
const STATES: readonly InstallVerificationState[] = ['passed', 'failed', 'unknown', 'stale', 'untested']
const stringOrNull = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

export async function fetchInstallVerification(name: string, options: DshSoOptions = {}): Promise<{ ok: true; value: InstallVerification } | { ok: false; error: SignalError }> {
  const url = `${options.baseUrl ?? DEFAULT_BASE}/data/install/${name.startsWith('@') ? name.replace('/', '%2F') : name}.json`
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike), controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000)
  try {
    const response = await fetchImpl(url, { signal: controller.signal })
    if (response.status === 404) return { ok: false, error: { code: 'not-found', detail: `no install record for ${name}`, source: url } }
    if (!response.ok) return { ok: false, error: { code: 'network-error', detail: `HTTP ${response.status}`, source: url } }
    return { ok: true, value: projectInstallVerification(name, JSON.parse(await response.text()) as unknown) }
  } catch (error) {
    return { ok: false, error: { code: 'invalid-json', detail: error instanceof Error ? error.message : String(error), source: url } }
  } finally { clearTimeout(timer) }
}

export function projectInstallVerification(name: string, raw: unknown): InstallVerification {
  const record = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}, stateRaw = record['state'] ?? record['status']
  return {
    name, version: stringOrNull(record['version']), dshVersion: stringOrNull(record['dshVersion'] ?? record['dsh']),
    state: typeof stateRaw === 'string' && (STATES as readonly string[]).includes(stateRaw) ? (stateRaw as InstallVerificationState) : 'unknown',
    level: stringOrNull(record['level']), verifiedAt: stringOrNull(record['verifiedAt'] ?? record['checkedAt']), raw,
  }
}

export const dshSoEvidence = (record: InstallVerification, at: string): Evidence => ({
  id: `dshso-${record.version ?? 'unknown'}`, tier: 'measured-registry',
  source: `dsh.so:${record.name}${record.version === null ? '' : `@${record.version}`}`, method: 'registry-install-verification',
  at, detail: `${record.level ?? 'L?'} ${record.state}${record.dshVersion === null ? '' : ` on dsh ${record.dshVersion}`}`,
})
