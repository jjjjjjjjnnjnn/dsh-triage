/** Local prior helper. */

import process from 'node:process'
import { catalogFor, computeLocalPrior, format, type EnvFingerprint, type Locale, type LocalPrior } from '@dsh-triage/core'
import { readOutcomeConfig } from './config.js'
import { outcomeKeyOfEnv, readOutcomeRecords } from './store.js'

export function localPriorFor(opts: { readonly env: EnvFingerprint; readonly packageName: string; readonly version: string; readonly processEnv?: Readonly<Record<string, string | undefined>>; readonly platform?: string }): LocalPrior | null {
  try {
    const reading = readOutcomeConfig(opts.processEnv ?? process.env, opts.platform ?? process.platform)
    if (reading.root === null) return null
    const read = readOutcomeRecords(reading.root)
    return read.records.length === 0 ? null : computeLocalPrior(read.records, outcomeKeyOfEnv(opts.env, opts.packageName, opts.version))
  } catch { return null }
}

export function renderPrior(prior: LocalPrior, locale: Locale): string {
  const tpl = catalogFor(locale).messages['prior.annotation-only']
  const note = tpl === undefined ? 'prior.annotation-only' : format(tpl)
  const pct = prior.agreement === null ? '—' : `${Math.round(prior.agreement * 1000) / 10}%`
  const counts = `go ${prior.counts.go} · risky ${prior.counts.risky} · blocked ${prior.counts.blocked} · unknown ${prior.counts.unknown}`
  return `prior    ${prior.key.package}@${prior.key.version} · dsh ${prior.key.dsh ?? 'unknown'} · ${prior.key.os}/${prior.key.arch} · node ${prior.key.node_major} · ${prior.key.profile_kind} · n=${prior.n} · ${counts} · majority ${prior.majority ?? '—'} · agreement ${pct}\n         ${note}\n`
}
