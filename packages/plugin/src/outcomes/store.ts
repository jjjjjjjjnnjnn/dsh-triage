/** Local outcome store. */

import { randomBytes } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import process from 'node:process'
import {
  assertOutcomeLine, sanitizeOutcome, type Conclusion, type EnvFingerprint, type OutcomeArch, type OutcomeKey,
  type OutcomeOs, type OutcomeProbe, type OutcomeProfileKind, type OutcomeRecord, type OutcomeSource, type TimingBucket, type Verdict,
} from '@dsh-triage/core'
import { effectiveOutcomeMode, errorCodeOf, outcomesPathOf, type OutcomeMode, type StoreEnv } from './config.js'

type S = string
export const MAX_RECORDS_PER_RUN = 200
export type OutcomeSubject = Readonly<{ verdict: Verdict; version: S | null }>
export type ProbeFacts = Readonly<{ totalMs: number | null; bootMs: number | null; profile: S }>
export type RecordOutcomesInput = Readonly<{
  source: OutcomeSource; subjects: readonly OutcomeSubject[]; at: S; probe: ProbeFacts | null
  flag: OutcomeMode | null; env?: StoreEnv; platform?: S; stderr: (line: S) => void; idFactory?: () => S
}>
export type OutcomeRecordingReport = Readonly<{ mode: OutcomeMode; root: S | null; written: number; rejected: number; skipped: number }>
export type ReadOutcomesResult = Readonly<{ records: readonly OutcomeRecord[]; rejected: number; lines: number; read: boolean }>

export const outcomeOsOf = (p: S): OutcomeOs => (p === 'win32' || p === 'darwin' || p === 'linux' || p === 'freebsd' ? p : 'other')
export const outcomeArchOf = (a: S): OutcomeArch => (a === 'x64' || a === 'arm64' || a === 'ia32' ? a : 'other')
export const nodeMajorOf = (v: S): number => {
  const n = Number.parseInt(v.split('.')[0] ?? '', 10)
  return Number.isInteger(n) ? n : 0
}
export const profileKindOf = (p: S): OutcomeProfileKind => {
  const s = p.trim().toLowerCase()
  return s.includes('headless') ? 'headless' : s.includes('tui') ? 'tui' : s.includes('web') ? 'web' : 'unknown'
}
export const timingBucketOf = (ms: number | null): TimingBucket | null =>
  ms === null || !Number.isFinite(ms) || ms < 0 ? null : ms < 5_000 ? 'lt5s' : ms < 20_000 ? '5to20s' : ms < 60_000 ? '20to60s' : 'gte60s'
export const outcomeKeyFor = (v: Verdict, version: S | null): OutcomeKey => outcomeKeyOfEnv(v.env, v.subject.name, version)
export const outcomeKeyOfEnv = (env: EnvFingerprint, packageName: S, version: S | null): OutcomeKey => ({
  package: packageName, version: version ?? '', dsh: env.dsh, os: outcomeOsOf(env.platform), arch: outcomeArchOf(env.arch),
  node_major: nodeMajorOf(env.node), profile_kind: profileKindOf(env.profile),
})

export function recordOutcomes(input: RecordOutcomesInput): OutcomeRecordingReport {
  const rep = { mode: 'off' as OutcomeMode, root: null as S | null, written: 0, rejected: 0, skipped: 0 }
  try {
    const reading = effectiveOutcomeMode({ flag: input.flag, env: input.env ?? process.env, platform: input.platform ?? process.platform })
    rep.mode = reading.mode
    rep.root = reading.root
    for (const p of reading.problems) input.stderr(`outcomes: off (${p})\n`)
    if (reading.mode === 'off' || reading.root === null) return rep
    if (input.subjects.length > MAX_RECORDS_PER_RUN) {
      input.stderr(`outcomes: skipped (subjects=${input.subjects.length} > cap ${MAX_RECORDS_PER_RUN})\n`)
      return rep
    }
    const lines: S[] = [], mkId = input.idFactory ?? (() => randomBytes(16).toString('hex')), uniqS = (xs: S[]) => [...new Set(xs)].sort()
    for (const s of input.subjects) {
      if (s.version === null) {
        rep.skipped++
        input.stderr('outcomes: skipped (no exact version)\n')
        continue
      }
      const key = outcomeKeyFor(s.verdict, s.version), pr = input.probe, tot = input.source === 'probe' && pr !== null ? timingBucketOf(pr.totalMs) : null
      const res = sanitizeOutcome({
        schema_version: 1, id: mkId(), at: input.at, source: input.source, package: key.package, version: key.version,
        dsh_version: key.dsh, os: key.os, arch: key.arch, node_major: key.node_major, profile_kind: key.profile_kind, conclusion: s.verdict.conclusion,
        reason_message_ids: uniqS(s.verdict.reasons.map((r) => r.messageId)),
        evidence_tiers: uniqS(s.verdict.evidence.map((e) => e.tier)),
        probe: tot === null ? null : { total_ms_bucket: tot, boot_ms_bucket: profileKindOf(pr!.profile) === 'web' ? timingBucketOf(pr!.bootMs) : null },
      })
      if (!res.ok) {
        rep.rejected++
        input.stderr(`outcomes: 1 record rejected (${res.reason}: ${res.field ?? 'record'})\n`)
        continue
      }
      lines.push(JSON.stringify(res.record))
    }
    if (lines.length === 0) return rep
    mkdirSync(reading.root, { recursive: true })
    const path = outcomesPathOf(reading.root)
    for (const line of lines) {
      appendFileSync(path, `${line}\n`, { flag: 'a', encoding: 'utf8' })
      rep.written++
    }
    return rep
  } catch (e) {
    input.stderr(`outcomes: could not record (${errorCodeOf(e)})\n`)
    return rep
  }
}

export function readOutcomeRecords(root: S): ReadOutcomesResult {
  let text: S
  try { text = readFileSync(outcomesPathOf(root), 'utf8') } catch { return { records: [], rejected: 0, lines: 0, read: false } }
  const records: OutcomeRecord[] = []
  let rejected = 0, lines = 0
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line === '') continue
    lines++
    const parsed = assertOutcomeLine(line)
    if (!parsed.ok) rejected++
    else records.push(parsed.record)
  }
  return { records, rejected, lines, read: true }
}

export function countConclusions(records: readonly OutcomeRecord[]): Record<Conclusion, number> {
  const counts: Record<Conclusion, number> = { go: 0, risky: 0, blocked: 0, unknown: 0 }
  for (const r of records) counts[r.conclusion]++
  return counts
}
