/** Shared candidate fit check. */

import type { AdmissionResult, EnvFingerprint, Verdict, VersionDrift } from '@dsh-triage/core'
import { errMsg, evaluateAdmission, judgeVersionDrift, verdictFromAdmission } from '@dsh-triage/core'
import type { FetchLike, NpmPackument } from '@dsh-triage/signals'
import { fetchPackument } from '@dsh-triage/signals'

type S = string
export type FitFailureKind = 'registry' | 'no-published-version' | 'version-not-published' | 'internal'
export type FitFailure = Readonly<{ kind: FitFailureKind; code: S; detail: S }>
export type FitJudged = Readonly<{ ok: true; name: S; version: S; packument: NpmPackument; admission: AdmissionResult; drift: VersionDrift; verdict: Verdict }>
export type FitUnavailable = Readonly<{ ok: false; name: S; version: S | null; error: FitFailure; verdict: Verdict }>
export type FitResult = FitJudged | FitUnavailable
export type FitInput = Readonly<{ spec: S; env: EnvFingerprint; at: S; registry?: S; fetchImpl?: FetchLike; timeoutMs?: number; signal?: AbortSignal }>

export function splitCandidateSpec(spec: S): { readonly name: S; readonly version: S | null } {
  const t = spec.trim(), at = t.lastIndexOf('@')
  return at <= 0 ? { name: t, version: null } : { name: t.slice(0, at), version: t.slice(at + 1) || null }
}

function withSignal(base: FetchLike | undefined, signal: AbortSignal | undefined): FetchLike | undefined {
  if (signal === undefined) return base
  return (url, init) => {
    const impl = base ?? (globalThis.fetch as unknown as FetchLike)
    const combined = init?.signal === undefined ? signal : (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any?.([init.signal, signal]) ?? signal
    return impl(url, { signal: combined })
  }
}

export const unavailableFit = ({ name, version, env, at, error }: { readonly name: S; readonly version: S | null; readonly env: EnvFingerprint; readonly at: S; readonly error: FitFailure }): FitUnavailable => ({
  ok: false, name, version, error,
  verdict: {
    schemaVersion: 1, subject: { name, version, kind: 'plugin' }, env, conclusion: 'unknown', confidence: { level: 'low', basis: 'inferred' },
    reasons: [{ code: `tool-${error.kind}`, severity: 'warn', messageId: 'tool.verdict-unavailable', params: { detail: `${error.code}: ${error.detail}` } }],
    evidence: [{ id: 'candidate-metadata', tier: 'inferred', source: 'npm registry', method: `${error.kind} (no manifest read)`, at }],
    remediation: [{ kind: 'report', messageId: 'remediation.report', note: 'no manifest read; retry or pin exact version' }],
    missingEvidence: ['missing.admission'], generatedAt: at,
  },
})

export async function judgeFit(input: FitInput): Promise<FitResult> {
  const { name, version } = splitCandidateSpec(input.spec)
  const fail = (error: FitFailure): FitUnavailable => unavailableFit({ name, version, env: input.env, at: input.at, error })
  if (name === '') return fail({ kind: 'internal', code: 'empty-spec', detail: 'no package name' })
  const fetchImpl = withSignal(input.fetchImpl, input.signal)
  let p: Awaited<ReturnType<typeof fetchPackument>>
  try {
    p = await fetchPackument(name, { at: input.at, registry: input.registry, timeoutMs: input.timeoutMs, fetchImpl })
  } catch (e) { return fail({ kind: 'internal', code: 'registry-adapter-threw', detail: errMsg(e) }) }
  if (!p.ok) return input.signal?.aborted ? fail({ kind: 'internal', code: 'aborted', detail: 'cancelled' }) : fail({ kind: 'registry', code: p.error.code, detail: p.error.detail })
  const ver = version ?? p.value.latest
  if (ver === null) return fail({ kind: 'no-published-version', code: 'latest-missing', detail: `no resolvable version for ${name}` })
  const man = p.value.versions.get(ver)
  if (man === undefined) return fail({ kind: 'version-not-published', code: 'version-missing', detail: `no version ${ver} for ${name} (known: ${p.value.versions.size})` })
  const admission = evaluateAdmission(man, input.env.dsh)
  const drift = judgeVersionDrift({
    latest: p.value.latest, next: p.value.distTags['next'] ?? null, versions: [...p.value.versions.keys()],
    publishedAt: p.value.publishedAt, deprecated: [...p.value.versions.values()].filter((m) => m.deprecated !== undefined).map((m) => m.version),
  })
  const verdict = verdictFromAdmission({ subject: { name, version: ver, kind: 'plugin' }, env: input.env, admission, generatedAt: input.at, manifest: man, registryDrift: drift, rangeAdvice: true })
  return { ok: true, name, version: ver, packument: p.value, admission, drift, verdict }
}
