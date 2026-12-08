/** SVG evidence badges. */

import { compareAscii } from '@dsh-triage/core'

type S = string
export type BadgeEvidence = Readonly<{ package: S; version: S | null; conclusion: 'go' | 'blocked' | 'unknown' | null; dsh: S | null; bootToSampleMs: number | null; sampledAt: S | null; artifact: S | null }>
export type ProbeRecord = Readonly<{ generated_at?: unknown; candidate?: Readonly<{ package?: unknown; resolved?: Readonly<{ version?: unknown }> | null }>; conclusion?: unknown; runtime?: Readonly<{ version?: unknown }> | null; timings?: Readonly<{ bootToSampleMs?: unknown }> | null; sandbox?: Readonly<{ hook_config?: unknown }> | null }>

const COLORS: Record<string, string> = { go: '#2ea44f', blocked: '#cf222e', unknown: '#9a6700', 'not measured': '#6e7781' }
const escapeXml = (value: string): string => value.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;').replace(/'/gu, '&apos;')
const widthOf = (text: string): number => Math.round(text.length * 6.2 + 20)

export function badgeText(evidence: BadgeEvidence): { label: string; message: string; color: string } {
  const conclusion = evidence.conclusion ?? 'not measured'
  const message = evidence.conclusion === null ? 'not measured' : evidence.dsh === null ? conclusion : `${conclusion} · dsh ${evidence.dsh}`
  return { label: 'triage', message, color: COLORS[conclusion] ?? COLORS['not measured']! }
}

export function renderBadge(evidence: BadgeEvidence): string {
  const { label, message, color } = badgeText(evidence), lw = widthOf(label), mw = widthOf(message), tot = lw + mw
  const title = evidence.conclusion === null
    ? `dsh-triage: no usable measurement for ${evidence.package} (not measured)`
    : `dsh-triage: ${evidence.package}${evidence.version === null ? '' : `@${evidence.version}`} → ${evidence.conclusion}${evidence.dsh === null ? '' : ` on dsh ${evidence.dsh}`}${evidence.bootToSampleMs === null ? '' : `, boot→sample ${(evidence.bootToSampleMs / 1000).toFixed(1)}s`}${evidence.sampledAt === null ? '' : `, sampled ${evidence.sampledAt}`}${evidence.artifact === null ? '' : ` (${evidence.artifact})`}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${tot}" height="20" role="img" aria-label="${escapeXml(`${label}: ${message}`)}"><title>${escapeXml(title)}</title><linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient><clipPath id="r"><rect width="${tot}" height="20" rx="3" fill="#fff"/></clipPath><g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#555"/><rect x="${lw}" width="${mw}" height="20" fill="${color}"/><rect width="${tot}" height="20" fill="url(#s)"/></g><g fill="#fff" text-anchor="middle" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11"><text x="${Math.round(lw / 2)}" y="15">${escapeXml(label)}</text><text x="${lw + Math.round(mw / 2)}" y="15">${escapeXml(message)}</text></g></svg>\n`
}

export function summarizeEvidence(packageName: string, records: readonly { readonly artifact: string; readonly payload: ProbeRecord }[]): BadgeEvidence {
  const newest = records
    .filter((e) => e.payload.candidate?.package === packageName && (e.payload.sandbox?.hook_config === undefined || e.payload.sandbox?.hook_config === null))
    .sort((l, r) => compareAscii(String(r.payload.generated_at ?? ''), String(l.payload.generated_at ?? '')))[0]
  if (newest === undefined) return { package: packageName, version: null, conclusion: null, dsh: null, bootToSampleMs: null, sampledAt: null, artifact: null }
  const { conclusion, candidate, runtime, timings, generated_at } = newest.payload
  return {
    package: packageName,
    version: typeof candidate?.resolved?.version === 'string' ? candidate.resolved.version : null,
    conclusion: conclusion === 'go' || conclusion === 'blocked' || conclusion === 'unknown' ? conclusion : null,
    dsh: typeof runtime?.version === 'string' ? runtime.version : null,
    bootToSampleMs: typeof timings?.bootToSampleMs === 'number' ? timings.bootToSampleMs : null,
    sampledAt: typeof generated_at === 'string' ? generated_at : null,
    artifact: newest.artifact,
  }
}
