/** Format-1 market index. */

import { compareAscii, pushBucket } from '@dsh-triage/core'

type S = string
type LocTitle = Readonly<{ en: S; zh?: S }>
export type IndexEntry = Readonly<{ name: S; version: S; publishTimestamp: number; dshRange: S | null; title?: LocTitle }>
export type MarketIndexDocument = Readonly<{
  format: 1; title: Readonly<{ en: S; zh: S }>; description: Readonly<{ en: S; zh: S }>
  metadata: Readonly<{ categories: Record<S, unknown>; labels: Record<S, unknown>; sortKeys: Record<S, unknown> }>
  plugins: readonly Readonly<{ name: S; title?: LocTitle; metadata: Readonly<{ keywords: readonly S[] }>; versions: readonly Readonly<{ version: S; publishTimestamp: number; source: Readonly<{ type: 'npm' }>; engines?: Readonly<{ dsh?: S }> }>[] }>[]
}>
export type MeasuredCandidate = Readonly<{
  generated_at?: unknown; conclusion?: unknown
  candidate?: Readonly<{ package?: unknown; kind?: unknown; resolved?: Readonly<{ version?: unknown }> | null }>
  runtime?: Readonly<{ version?: unknown }> | null; sandbox?: Readonly<{ hook_config?: unknown }> | null
}>

const EXACT_SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u
const usableRange = (range: S | null): S | null => {
  if (range === null) return null
  const t = range.trim()
  return t === '' || t.startsWith('workspace:') ? null : t
}

export function buildMarketIndex(entries: readonly IndexEntry[], options: { readonly generatedFor?: S } = {}): { document: MarketIndexDocument; skipped: { name: S; version: S; reason: S }[] } {
  const skipped: { name: S; version: S; reason: S }[] = [], byName = new Map<S, IndexEntry[]>()
  for (const e of entries) {
    const bad = !EXACT_SEMVER.test(e.version) ? 'not an exact SemVer version' : !Number.isInteger(e.publishTimestamp) || e.publishTimestamp <= 0 ? 'no per-version publish timestamp' : null
    if (bad !== null) {
      skipped.push({ name: e.name, version: e.version, reason: bad })
      continue
    }
    pushBucket(byName, e.name, e)
  }
  const plugins = [...byName.entries()].sort(([l], [r]) => compareAscii(l, r)).map(([name, list]) => ({
    name, ...(list[0]!.title === undefined ? {} : { title: list[0]!.title }), metadata: { keywords: ['dsh-plugin'] },
    versions: [...list].sort((l, r) => (l.version === r.version ? 0 : l.version < r.version ? 1 : -1)).map((e) => {
      const dsh = usableRange(e.dshRange)
      return { version: e.version, publishTimestamp: e.publishTimestamp, source: { type: 'npm' as const }, ...(dsh === null ? {} : { engines: { dsh } }) }
    }),
  }))
  const forRt = options.generatedFor ?? 'the local runtime'
  return {
    document: {
      format: 1, title: { en: 'Triage-verified DSH plugins', zh: '分诊台实测通过的 DSH 插件' },
      description: {
        en: `Only versions a local dsh-triage run reached "go" on, measured against ${forRt}. An absent package was never measured here — not a judgement.`,
        zh: `只收录在本地 dsh-triage 实测得到 go 的版本，测量基准是 ${forRt}。没出现的包=这里没测过，不是判定。`,
      },
      metadata: { categories: {}, labels: {}, sortKeys: {} }, plugins,
    },
    skipped,
  }
}

export function entriesFromEvidence(
  records: readonly { readonly artifact: S; readonly payload: MeasuredCandidate }[],
  publishTimes: (name: S, version: S) => number | null,
  ranges: (name: S, version: S) => S | null,
): { entries: IndexEntry[]; excluded: { package: S; reason: S }[] } {
  const newest = new Map<S, { version: S; generatedAt: S }>(), reasons = new Map<S, S>()
  for (const r of records) {
    const p = r.payload, name = p.candidate?.package
    if (typeof name !== 'string') continue
    const ver = p.candidate?.resolved?.version, at = String(p.generated_at ?? '')
    const reason = p.candidate?.kind !== 'registry' ? 'not a registry candidate (no npm version to list)'
      : p.sandbox?.hook_config != null ? 'recorded through a diagnostic hook'
      : p.conclusion !== 'go' ? `conclusion was ${String(p.conclusion)}`
      : typeof ver !== 'string' ? 'no resolved version recorded' : null
    if (reason !== null) {
      if (at >= (newest.get(`${name}|why`)?.generatedAt ?? '')) {
        reasons.set(name, reason)
        newest.set(`${name}|why`, { version: '', generatedAt: at })
      }
      continue
    }
    const cur = newest.get(name)
    if (cur === undefined || at > cur.generatedAt) newest.set(name, { version: ver as S, generatedAt: at })
  }
  const entries: IndexEntry[] = [], excluded: { package: S; reason: S }[] = []
  for (const [name, c] of [...newest.entries()].filter(([k]) => !k.endsWith('|why')).sort(([l], [r]) => compareAscii(l, r))) {
    const ts = publishTimes(name, c.version)
    if (ts === null) excluded.push({ package: name, reason: 'the registry published no timestamp for that version' })
    else entries.push({ name, version: c.version, publishTimestamp: ts, dshRange: ranges(name, c.version) })
  }
  for (const [name, reason] of [...reasons.entries()].sort(([l], [r]) => compareAscii(l, r))) {
    if (!entries.some((e) => e.name === name)) excluded.push({ package: name, reason })
  }
  return { entries, excluded }
}
