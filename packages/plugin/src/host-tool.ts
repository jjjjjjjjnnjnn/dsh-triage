/** Agent `compat_verdict` tool. */

import { homedir } from 'node:os'
import type { EnvFingerprint, Locale, Verdict } from '@dsh-triage/core'
import { redactVerdict, renderVerdict } from '@dsh-triage/core'
import { judgeFit, splitCandidateSpec, unavailableFit, type FitResult } from './fit.js'

export const TOOL_NAME = 'compat_verdict'
export const TOOL_TIMEOUT_MS = 20_000
export const TOOL_OUTPUT_SCHEMA = { type: 'string' } as const
export const TOOL_PARAMETERS = {
  type: 'object',
  properties: { package: { type: 'string', description: 'npm package name, optionally pinned: "dsh-status-rotator" or "dsh-status-rotator@0.38.0".' } },
  required: ['package'],
  additionalProperties: false,
} as const
export const TOOL_DESCRIPTION =
  'Judge whether one npm plugin package fits THIS profile\'s DSH runtime, using the same declaration engine as `dsh-triage check`. ' +
  'Returns JSON: conclusion (go | risky | blocked | unknown), the reasons, the evidence tiers, and what to do next. ' +
  '`go` means only that the published declaration admits this runtime — it does not prove the plugin runs, and this is not a security judgement. ' +
  'It never installs, never executes candidate code and never reads credentials. Use it before adding a plugin to this profile.'

type S = string
export type ToolsRegistryLike = { register(definition: CompatVerdictTool): () => void; get?(name: S): CompatVerdictTool | undefined; schemas?(): readonly { readonly name?: S }[] }
export type CompatVerdictTool = Readonly<{ name: S; description: S; parameters: unknown; timeoutMs?: number; output: Readonly<{ schema: unknown; render: (args: unknown, value: S) => readonly Readonly<{ type: 'text'; text: S }>[] }>; execute(args: unknown, exec?: Readonly<{ signal?: AbortSignal }>): Promise<S> }>
export type CompatVerdictToolOptions = Readonly<{
  readEnv: () => Promise<{ readonly ok: true; readonly env: EnvFingerprint } | { readonly ok: false; readonly message: S }>
  stamp?: () => S; locale?: 'auto' | 'en' | 'zh'; redactionRoots?: readonly S[]
  judge?: (input: Parameters<typeof judgeFit>[0]) => Promise<FitResult>
}>

export const resolveLocale = (locale: 'auto' | 'en' | 'zh' | undefined, env: NodeJS.ProcessEnv = process.env): Locale =>
  locale === 'en' || locale === 'zh' ? locale : (env['DSH_TRIAGE_LOCALE'] ?? '').trim().toLowerCase() === 'en' ? 'en' : 'zh'

export const buildToolPayload = ({ result, at, locale, redactionRoots }: { readonly result: FitResult; readonly at: S; readonly locale: Locale; readonly redactionRoots: readonly S[] }): Record<S, unknown> => {
  const verdict: Verdict = redactVerdict(result.verdict, redactionRoots)
  return {
    schema_version: 1, tool: TOOL_NAME, generated_at: at, subject: { name: result.name, version: result.version },
    conclusion: verdict.conclusion, summary: renderVerdict(result.verdict, locale).split('\n'), verdict,
    admission: result.ok ? { status: result.admission.status, mode: result.admission.mode } : null,
    registry: result.ok ? { latest: result.drift.latest, next: result.drift.next, newest: result.drift.newest, newest_stable: result.drift.newestStable, standing: result.drift.standing, detail: result.drift.detail } : null,
    error: result.ok ? null : { kind: result.error.kind, code: result.error.code, detail: result.error.detail },
    limits: [
      'declaration layer only: `go` means the published manifest admits this runtime, not that the plugin runs',
      'no installation, no candidate code executed, no credentials read',
      'not a security judgement — this tool never says a plugin is safe',
      'one runtime (the profile this Host serves) on one machine',
    ],
  }
}

export const readPackageArgument = (args: unknown): S =>
  args !== null && typeof args === 'object' && typeof (args as { package?: unknown }).package === 'string' ? (args as { package: S }).package.trim() : ''

export function createCompatVerdictTool(options: CompatVerdictToolOptions): CompatVerdictTool {
  const stamp = options.stamp ?? ((): S => new Date().toISOString()), judge = options.judge ?? judgeFit
  const locale = resolveLocale(options.locale), redactionRoots = options.redactionRoots ?? [homedir()]
  return {
    name: TOOL_NAME, description: TOOL_DESCRIPTION, parameters: TOOL_PARAMETERS, timeoutMs: TOOL_TIMEOUT_MS,
    output: { schema: TOOL_OUTPUT_SCHEMA, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      const at = stamp(), spec = readPackageArgument(args), loaded = await options.readEnv()
      let result: FitResult
      if (loaded.ok) result = await judge({ spec, env: loaded.env, at, signal: exec?.signal })
      else {
        const env: EnvFingerprint = { dsh: null, node: process.version, platform: process.platform, arch: process.arch, profile: '<unreadable>', profileDir: `<unreadable: ${loaded.message}>`, bundles: [], installed: [] }
        result = unavailableFit({ name: splitCandidateSpec(spec).name, version: null, env, at, error: { kind: 'internal', code: 'profile-unreadable', detail: loaded.message } })
      }
      return JSON.stringify(buildToolPayload({ result, at, locale, redactionRoots }), null, 2)
    },
  }
}
