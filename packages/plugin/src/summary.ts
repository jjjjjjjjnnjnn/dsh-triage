/** Profile summary projection. */

import { catalogFor, format, type DshSource, type Locale, type Verdict } from '@dsh-triage/core'
import type { AuditData } from './audit-data.js'

type S = string
export type SummaryTone = 'ok' | 'attention' | 'broken'
export type IssueKind = 'denied' | 'unknown' | 'collision' | 'duplicate' | 'unreadable'
export type SummaryIssue = Readonly<{ id: S; kind: IssueKind; line: S; plain: S; fix: S | null }>
export type SummaryNextStep = Readonly<{ label: S; command: S }>
export type SummaryOptions = Readonly<{ locale: Locale; limit?: number }>
export type ProfileSummary = Readonly<{
  tone: SummaryTone; headline: S; plain: S
  counts: Readonly<{ rows: number; judged: number; go: number; denied: number; unknown: number; collisions: number; duplicateCopies: number; errors: number; actionable: number; unjudged: number }>
  issues: readonly SummaryIssue[]; more: number; next: readonly SummaryNextStep[]
}>

export const runtimeLabel = (env: { readonly dsh: S | null; readonly dshSource?: DshSource }): S =>
  env.dsh === null ? 'unknown' : env.dshSource === 'kernel-asar' || env.dshSource === 'kernel' || env.dshSource === 'inferred' ? `${env.dsh} (${env.dshSource})` : env.dsh

export function buildProfileSummary(d: AuditData, opts: SummaryOptions): ProfileSummary {
  const loc = opts.locale, limit = opts.limit ?? 5, c = copyOf(loc), iss = (id: S, kind: IssueKind, line: S, plain: S, fix: S | null = null): SummaryIssue => ({ id, kind, line, plain, fix })
  const denied = d.rowVerdicts.filter((v) => v.conclusion === 'blocked' || v.conclusion === 'risky'), unk = d.rowVerdicts.filter((v) => v.conclusion === 'unknown'), go = d.rowVerdicts.length - denied.length - unk.length
  const issues: SummaryIssue[] = [
    ...denied.map((v) => iss(v.subject.name, 'denied', firstReason(v, loc) ?? c.deniedFallback, c.plainDenied, v.remediation.find((r) => typeof r.command === 'string' && r.command !== '')?.command ?? null)),
    ...d.collisions.map((col) => iss(col.id, 'collision', c.collision.replace('{owners}', col.owners.join(', ')), c.plainCollision)),
    ...d.duplicateFindings.map((dup) => iss(dup.name, 'duplicate', c.duplicate.replace('{versions}', [...new Set(dup.copies.map((e) => e.version ?? 'unknown'))].join(' / ')), c.plainDuplicate)),
    ...unk.map((v) => iss(v.subject.name, 'unknown', firstReason(v, loc) ?? c.unknownFallback, c.plainUnknown)),
    ...d.errors.map((err) => iss('profile', 'unreadable', err, c.plainUnreadable)),
  ]
  const act = denied.length + d.collisions.length + d.duplicateFindings.length + d.errors.length, u = unk.length
  const tone: SummaryTone = denied.length > 0 || d.collisions.length > 0 ? 'broken' : act > 0 || u > 0 ? 'attention' : 'ok', empty = d.claims.length === 0, bn = String(denied.length + d.collisions.length)
  const pick = (em: S, br: S, at: S, ok: S): S =>
    empty ? em : tone === 'broken' ? br.replace('{n}', bn) : tone === 'attention' ? at.replace('{n}', String(act)).replace('{u}', String(u)) : ok

  return {
    tone: empty ? 'attention' : tone, headline: pick(c.emptyProfile, c.broken, c.attention, c.ok), plain: pick(c.plainEmpty, c.plainBroken, c.plainAttention, c.plainOk),
    counts: { rows: d.claims.length, judged: d.rowVerdicts.length, go, denied: denied.length, unknown: u, collisions: d.collisions.length, duplicateCopies: d.duplicateFindings.length, errors: d.errors.length, actionable: act, unjudged: u },
    issues: issues.slice(0, limit), more: Math.max(0, issues.length - limit),
    next: [{ label: c.nextWhy, command: 'dsh-triage why' }, { label: c.nextUpgrade, command: 'dsh-triage upgrade --to next' }, { label: c.nextPanel, command: 'dsh-triage serve' }],
  }
}

const fmtTpl = (s: S, m: Record<S, S | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(m[k] ?? ''))

export function formatProfileSummary(s: ProfileSummary, opts: { locale: Locale; env: { dsh: S | null; dshSource?: DshSource; profile: S; platform: S; arch: S } }): S {
  const c = copyOf(opts.locale), { counts: n } = s
  const lines = [
    `${c.title} · dsh ${runtimeLabel(opts.env)} · profile ${opts.env.profile} · ${opts.env.platform}/${opts.env.arch}`,
    '', `${c.headline}  ${s.plain}`, `  ${s.headline}`,
    `  ${fmtTpl(c.counts, n)}`,
  ]
  if (n.rows > n.judged) lines.push(`  ${fmtTpl(c.unjudged, { n: n.rows - n.judged })}`)
  if (s.issues.length > 0) {
    lines.push('', c.issues)
    for (const i of s.issues) {
      lines.push(`  ${i.kind === 'denied' || i.kind === 'collision' ? '✗' : i.kind === 'duplicate' ? '!' : '?'} ${i.id}  ${i.line}`)
      if (i.fix !== null) lines.push(`      ${c.fix} ${i.fix}`)
    }
    if (s.more > 0) lines.push(`  … ${s.more} ${c.more}`)
  }
  lines.push('', c.next, ...s.next.map((x) => `  ${x.command.padEnd(36)} ${x.label}`))
  return `${lines.join('\n')}\n`
}

function firstReason(v: Verdict, locale: Locale): S | null {
  const msgs = catalogFor(locale).messages
  for (const r of v.reasons) {
    if (r.severity !== 'block' && r.severity !== 'warn') continue
    const t = msgs[r.messageId]
    return typeof t === 'string' ? format(t, r.params) : r.code
  }
  return null
}

const Z_W = '未明确', Z_S = '未声明', Z_Y = '异常'
const PAIRS = {
  title: ['triage', '分诊台'], headline: ['Verdict', '诊断结论'],
  counts: ['{rows} rows ({judged} judged) · {go} go · {denied} denied · {unknown} cannot-tell · {collisions} collisions', `{rows} 项配置（{judged} 项已分析）· {go} 正常 · {denied} 存在${Z_Y} · {unknown} ${Z_W} · {collisions} 冲突`],
  unjudged: ['other {n} rows have no DSH range (silence ≠ pass)', `其余 {n} 项${Z_S}任何 DSH 依赖区间（${Z_S}不代表兼容）`],
  issues: ['What to look at', '待处理问题'], fix: ['fix', '修复建议'],
  more: ['more (`audit --json`)', '条未显示（见 `audit --json`）'],
  next: ['Next', '后续建议'], broken: ['{n} broken', `检测到 {n} 项兼容性${Z_Y}`],
  attention: ['{n} need you · {u} unjudged', '{n} 项需要处理 · {u} 项无法判定（不代表不兼容）'],
  ok: ['No problems found', '环境配置正常'],
  emptyProfile: ['no rows found — check --dsh-home/--profile', '当前 Profile 未检索到任何插件配置：请检查 --dsh-home 或 --profile。'],
  collision: ['entry id collision ({owners})', 'Entry ID 冲突（{owners}）'],
  duplicate: ['multiple versions ({versions})', '重复安装多版本（{versions}）'],
  deniedFallback: ['denied by admission', '不满足准入条件'],
  plainOk: ['All good here.', '运行环境良好：已分析插件均兼容。'],
  plainAttention: ['{n} need attention; {u} unjudged.', `{n} 项需处理；另有 {u} 项${Z_S}版本区间。`],
  plainBroken: ['{n} row(s) will break on start.', `检测到 {n} 项兼容${Z_Y}：启动后可能被拦截。`],
  plainEmpty: ['No plugins found — check directory.', '未检索到插件，请检查目录配置。'],
  plainDenied: ['Blocked at start-up.', '依赖版本不满足，启动时将被拦截。'],
  plainCollision: ['Entry id collision.', '多个插件声明了相同标识符。'],
  plainDuplicate: ['Multiple copies installed.', '检测到多版本重复安装。'],
  plainUnknown: ['No DSH range declared.', `${Z_S} DSH 版本区间，无法评估。`],
  plainUnreadable: ['Config file unreadable.', '配置文件解析失败。'],
  unknownFallback: ['not enough evidence', `${Z_S}依赖区间，无法推演`],
  nextWhy: ['row-by-row attribution', '逐项排查原因'], nextUpgrade: ['what next dsh would deny', '预检新版本兼容性'], nextPanel: ['open local panel', '启动本地面板'],
} as const

function copyOf(locale: Locale): { readonly [K in keyof typeof PAIRS]: string } {
  const idx = locale === 'en' ? 0 : 1
  const out = {} as Record<keyof typeof PAIRS, string>
  for (const k of Object.keys(PAIRS) as (keyof typeof PAIRS)[]) out[k] = PAIRS[k][idx]
  return out
}
