/** Lazy-loaded CLI command handlers. */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  catalogFor, evaluateAdmission, findEntryIdCollisions, findPresetDivergence, format, judgeUpdateOrder,
  loadEnv, redactPath, redactVerdict, renderVerdict, rowTargets, verdictFromAdmission,
  verdictsFromCollisions, verdictsFromDuplicateCopies, verdictsFromRowAdmission,
  type EnvFingerprint, type Locale, type UpdateOrder, type Verdict, type VersionDrift,
} from '@dsh-triage/core'
import { fetchPackument } from '@dsh-triage/signals'
import { auditExitOutcome, auditJsonPayload, auditRedactRoots, loadAuditData, type AuditData } from './audit-data.js'
import type { Flags } from './cli-spec.js'
import {
  collectClaims, errMsg, EXIT_FINDINGS, EXIT_OK, EXIT_UNAVAILABLE, EXIT_USAGE, exitFor, MAX_RENDERED_VERDICTS,
  requireEnv, resolveDshHome, safeEnv, safeVerdicts, sha256Hex, stampOf, writeJson,
} from './cli-shared.js'
import { findDuplicateCopies, loadComposition, resolveRows } from './load.js'
import { buildProfileSummary, formatProfileSummary, runtimeLabel } from './summary.js'

type S = string
type PNum = Promise<number>
const J = join
const out = (s: S): void => { process.stdout.write(s) }
const errOut = (s: S): void => { process.stderr.write(s) }
const fail = (s: S, code = EXIT_UNAVAILABLE): number => {
  errOut(s)
  return code
}
const resDir = (f: Flags): S => (f.results === null ? resolve('data', 'results') : resolve(f.results))
const splitSpec = (s: S) => {
  const t = s.trim()
  const at = t.lastIndexOf('@')
  return at <= 0 ? { name: t, version: null } : { name: t.slice(0, at), version: t.slice(at + 1) || null }
}
const emit = (json: boolean, payload: unknown, textFn: () => void): void => (json ? writeJson(payload) : textFn())
const emitCmd = (f: Flags, command: S, payload: Record<S, unknown>, textFn: () => void): void => emit(f.json, { schema_version: 1, command, ...payload }, textFn)
const withEnv = async (f: Flags, fn: (env: EnvFingerprint) => PNum): PNum => {
  const env = await requireEnv(f)
  return env === null ? EXIT_UNAVAILABLE : fn(env)
}
const withAudit = (f: Flags, fn: (env: EnvFingerprint, d: AuditData, home: S) => PNum | number): PNum =>
  withEnv(f, async (env) => {
    const home = resolveDshHome(f)
    const r = await loadAuditData({ env, dshHome: home, stamp: stampOf(f), snapshotPath: f.snapshot, noRedact: f.noRedact })
    return r.ok ? fn(env, r.data, home) : fail(`${r.message}\n`)
  })

type PFn = (f: Flags, spec?: S) => PNum

function needProbes<T>(f: Flags): { artifact: S; payload: T }[] | null {
  const dir = resDir(f)
  let list: S[]
  try { list = readdirSync(dir) } catch {
    errOut(`no evidence directory at ${dir}\n`)
    return null
  }
  const res: { artifact: S; payload: T }[] = []
  for (const e of list) if (e.startsWith('probe-') && e.endsWith('.json')) try { res.push({ artifact: e, payload: JSON.parse(readFileSync(J(dir, e), 'utf8')) as T }) } catch {}
  return res
}

function renderVerdicts(list: readonly Verdict[], loc: Locale, noun: S): void {
  for (const v of list.slice(0, MAX_RENDERED_VERDICTS)) out(`${renderVerdict(v, loc)}\n\n`)
  if (list.length > MAX_RENDERED_VERDICTS) out(`… ${list.length - MAX_RENDERED_VERDICTS} more ${noun}(s); pass --json for all.\n`)
}
const mapLn = <T>(xs: readonly T[], fn: (x: T) => S): S => xs.map(fn).join('')
const runUndo = (cmd: 'fix' | 'rescue', id: S, fn: (id: S) => { readonly restored: readonly S[] }, f: Flags, msg: S, errP: S): number => {
  try {
    const { restored } = fn(id)
    emitCmd(f, cmd, { undo: id, restored }, () => out(`${msg.replace('{n}', String(restored.length))}\n${mapLn(restored, (x) => `  ${x}\n`)}`))
    return EXIT_OK
  } catch (e) { return fail(`${errP}: ${errMsg(e)}\n`) }
}

async function cmdBadge(f: Flags, spec: S | undefined): PNum {
  if (spec === undefined) return fail('usage: dsh-triage badge <pkg[@version]> [--results <dir>] [--out <file>] [--json]\n', EXIT_USAGE)
  const { name, version } = splitSpec(spec), files = needProbes<import('./badge.js').ProbeRecord>(f)
  if (files === null) return EXIT_UNAVAILABLE
  const { renderBadge, summarizeEvidence } = await import('./badge.js')
  const ev = summarizeEvidence(name, version === null ? files : files.filter((r) => r.payload.candidate?.resolved?.version === version)), svg = renderBadge(ev)
  if (f.json) emitCmd(f, 'badge', { subject: { name, version }, evidence: ev, svg_sha256: sha256Hex(svg), svg }, () => {})
  else if (f.out !== null) {
    writeFileSync(f.out, svg, 'utf8')
    out(`wrote ${f.out} (${ev.conclusion ?? 'not measured'})\n`)
  }
  else out(svg)
  return EXIT_OK
}

async function cmdIndex(f: Flags): PNum {
  const recs = needProbes<import('./index-source.js').MeasuredCandidate>(f)
  if (recs === null) return EXIT_UNAVAILABLE
  const wanted = new Map<S, Set<S>>(), failures: { package: S; detail: S }[] = [], stamp = stampOf(f)
  let rt: S | null = null
  for (const { payload: p } of recs) {
    const v = p.runtime?.version, nm = p.candidate?.package, ver = p.candidate?.resolved?.version
    if (typeof v === 'string' && (rt === null || v > rt)) rt = v
    if (typeof nm === 'string' && typeof ver === 'string' && p.candidate?.kind === 'registry' && p.conclusion === 'go') wanted.set(nm, (wanted.get(nm) ?? new Set()).add(ver))
  }
  const info = new Map<S, { pub: Record<S, S>; eng: Record<S, S | null> }>()
  for (const [nm, vers] of wanted) {
    const p = await fetchPackument(nm, { at: stamp })
    if (!p.ok) {
      failures.push({ package: nm, detail: `${p.error.code} — ${p.error.detail}` })
      continue
    }
    const eng: Record<S, S | null> = {}
    for (const v of vers) {
      const d = (p.value.versions.get(v)?.engines as { dsh?: unknown } | undefined)?.dsh
      eng[v] = typeof d === 'string' ? d : null
    }
    info.set(nm, { pub: { ...p.value.publishedAt }, eng })
  }
  const { buildMarketIndex, entriesFromEvidence } = await import('./index-source.js')
  const built = entriesFromEvidence(recs, (n, v) => {
    const ms = Date.parse(info.get(n)?.pub[v] ?? '')
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : null
  }, (n, v) => info.get(n)?.eng[v] ?? null)
  const { document, skipped } = buildMarketIndex(built.entries, { generatedFor: rt === null ? undefined : `dsh ${rt}` })
  const pl = { format: 1, generated_for: rt, plugins: document.plugins.length, versions: document.plugins.reduce((t, p) => t + p.versions.length, 0), skipped, excluded: built.excluded, fetch_failures: failures, document }, txt = `${JSON.stringify(document, null, 2)}\n`
  if (f.out !== null) {
    writeFileSync(f.out, txt, 'utf8')
    if (!f.json) {
      out(`wrote ${f.out} · ${pl.plugins} plugins / ${pl.versions} versions · skipped ${skipped.length} · excluded ${built.excluded.length}\n`)
      return EXIT_OK
    }
  }
  emitCmd(f, 'index', pl, () => out(txt))
  return EXIT_OK
}

const cmdWhy = (f: Flags): PNum => withEnv(f, async (env) => {
  const stamp = stampOf(f), comp = await loadComposition(env, resolveDshHome(f)), errors = [...comp.errors], claims = collectClaims(comp, errors), rows = await resolveRows(env, rowTargets(claims), { layers: comp.layers })
  const verdicts: Verdict[] = [
    ...comp.layers.map((l) => verdictFromAdmission({ subject: { name: l.name, version: l.version, kind: 'plugin' }, env, admission: evaluateAdmission(l.manifest, env.dsh), generatedAt: stamp, manifest: l.manifest })),
    ...verdictsFromCollisions({ env, collisions: findEntryIdCollisions(claims), generatedAt: stamp }),
    ...verdictsFromRowAdmission({ env, rows, generatedAt: stamp }),
    ...verdictsFromDuplicateCopies({ env, duplicates: await findDuplicateCopies(env), generatedAt: stamp }),
  ]
  const findings = verdicts.filter((v) => f.all || v.conclusion !== 'go')
  emitCmd(f, 'why', { env: safeEnv(f, env), verdicts: safeVerdicts(f, findings), errors, scanned: { bundles: comp.layers.length, entries: claims.length } }, () => {
    out(`scanned ${comp.layers.length} bundles · ${claims.length} rows · ${rows.length} targets · dsh ${runtimeLabel(env)} · profile ${env.profile}\n${errors.map((e) => `warn  ${e}\n`).join('')}`)
    if (findings.length === 0) out('no denials or collisions found.\n')
    else {
      renderVerdicts(findings, f.locale, 'finding')
      if (findings.some((v) => v.conclusion === 'unknown')) out('note  "unknown" means no @deepseek-ai/dsh* peer range exists (dsh.compatibility is secondary only).\n')
    }
  })
  return findings.length === 0 && !f.json ? EXIT_OK : exitFor(f, findings)
})

const cmdCheck = (f: Flags, spec: S | undefined): PNum => {
  if (spec === undefined || spec.trim() === '') return Promise.resolve(fail('usage: dsh-triage check <pkg[@version]>\n', EXIT_USAGE))
  return withEnv(f, async (env) => {
    const stamp = stampOf(f), [{ judgeFit }, { localPriorFor, renderPrior }, { recordOutcomes }] = await Promise.all([import('./fit.js'), import('./outcomes/prior.js'), import('./outcomes/store.js')])
    const res = await judgeFit({ spec, env, at: stamp })
    if (!res.ok) return fail(res.error.kind === 'registry' ? `cannot read ${res.name}: ${res.error.code} (${res.error.detail})\n` : `${res.error.detail}\n`)
    const { name, version: ver, packument: pk, admission: adm, drift, verdict: v } = res, prior = f.explain ? localPriorFor({ env, packageName: name, version: ver }) : null
    recordOutcomes({ source: 'check', subjects: [{ verdict: v, version: ver }], at: stamp, probe: null, flag: f.outcomes, stderr: errOut })
    emitCmd(f, 'check', {
      verdict: safeVerdicts(f, [v])[0], admission: adm,
      registry: { dist_tags: pk.distTags, published_at_newest: drift.newestPublishedAt, drift: { latest: drift.latest, next: drift.next, newest: drift.newest, newest_stable: drift.newestStable, standing: drift.standing, detail: drift.detail } },
      ...(prior === null ? {} : { prior }),
    }, () => out(`${renderVerdict(v, f.locale)}\n${f.explain ? `${renderDrift(drift, f.locale)}\n` : ''}${prior === null ? '' : renderPrior(prior, f.locale)}${adm.status === 'admitted' ? 'note  declaration passes; runtime behaviour unproven.\n' : ''}`))
    return exitFor(f, [v])
  })
}

const say = (loc: Locale, id: S, p?: Record<S, S | number>): S => {
  const m = catalogFor(loc).messages[id]
  return m === undefined ? `?${id}` : format(m, p)
}
const DRIFT_IDS: Record<S, S> = { 'latest-behind': 'registry.latest-behind', 'prerelease-ahead': 'registry.prerelease-ahead', 'latest-missing': 'registry.latest-missing', 'latest-unpublished': 'registry.latest-unpublished', 'latest-deprecated': 'registry.latest-deprecated', unknown: 'registry.drift-unknown' }
function renderDrift(d: VersionDrift, loc: Locale): S {
  const published = d.newestPublishedAt === null ? ' (publish date unknown)' : ` (published ${d.newestPublishedAt.slice(0, 10)})`
  const params = { latest: d.latest ?? '—', next: d.next ?? '—', newest: d.newest ?? '—', published }
  return `explain  ${say(loc, 'registry.tags', params)}\nexplain  ${say(loc, DRIFT_IDS[d.standing] ?? 'registry.drift-none', { ...params, detail: d.detail })}`
}

function applySafe<T>(apply: boolean, count: number, dry: T, run: () => T): { ok: true; value: T } | { ok: false; detail: S } {
  if (!apply || count <= 0) return { ok: true, value: dry }
  try { return { ok: true, value: run() } } catch (e) { return { ok: false, detail: errMsg(e) } }
}

async function cmdRescue(f: Flags): PNum {
  const { applyRescue, classifyBundles, readProfileBundles, undoRescue } = await import('./rescue.js'), zh = f.locale === 'zh'
  if (f.undo !== null) return runUndo('rescue', f.undo, undoRescue, f, zh ? '已还原 {n} 个文件：' : 'restored {n} file(s):', zh ? '无法撤销' : 'cannot undo')
  return withEnv(f, async (env) => {
    const r = readProfileBundles(env.profileDir)
    if (!r.ok) return fail(`${r.reason}\n`)
    const pl = classifyBundles({ profile: env.profile, declared: r.declared, installed: env.installed, manifestSha256: r.manifestSha256, field: r.field })
    const ap = applySafe(f.apply, pl.removable.length, { journal: '', backupDir: null, changes: [], removed: [], dryRun: true } as ReturnType<typeof applyRescue>, () => applyRescue({ plan: pl, profileDir: env.profileDir, stamp: stampOf(f), dryRun: false }))
    if (!ap.ok) return fail(`${zh ? '无法应用' : 'cannot apply'}: ${ap.detail}\n`)
    const run = ap.value
    emitCmd(f, 'rescue', { plan: pl, run: f.noRedact ? run : { ...run, journal: '', backupDir: null } }, () => {
      const b = pl.empty
        ? `${pl.field === 'absent' ? 'package.json has no dsh.profile.bundles field (check if --dsh-home points somewhere else).' : 'dsh.profile.bundles is empty; nothing to trim.'}\n`
        : `${pl.removable.length}/${pl.bundles.length} trimmable (${pl.thirdParty} third-party · ${pl.unresolved} unresolved)\n${mapLn(pl.bundles, (e) => `  ${e.removable ? '✓' : '·'} ${e.name}@${e.version ?? '?'}  [${e.origin}] · ${e.spec ?? '—'}\n      ${e.detail}\n${e.removable ? `      undo: position ${e.restore.at + 1}\n` : ''}`)}`
      const tail = run.dryRun
        ? `${zh ? '\n未修改任何文件' : '\nnothing to trim; nothing was written'}${pl.removable.length > 0 ? ' — pass `dsh-triage rescue --apply`' : ''}\n${zh ? '注：裁剪只改声明，不证明启动成功；用 probe --execute 实测。' : 'note: trimming does not prove the host boots; check with probe --execute.'}\n`
        : `\nremoved ${run.removed.length}: ${run.removed.join(', ')}\nbackup: ${run.backupDir}\nundo: dsh-triage rescue --undo ${run.journal}\n`
      out(`rescue ${zh ? '计划' : 'plan'} · profile ${pl.profile} · ${pl.manifestSha256.slice(0, 12)}…\n${b}${tail}`)
    })
    return !run.dryRun || pl.removable.length === 0 ? EXIT_OK : EXIT_FINDINGS
  })
}

async function cmdFix(f: Flags): PNum {
  const { applyExemptionFixes, planFixes, readProfileDependencies, runtimeSupportsExemptions, undoFix } = await import('./fix.js')
  if (f.undo !== null) return runUndo('fix', f.undo, undoFix, f, 'restored {n} file(s):', 'cannot undo')
  return withAudit(f, (env, d, home) => {
    const pl = planFixes(d, { exemptionSupport: runtimeSupportsExemptions(env.profileDir), installable: readProfileDependencies(env.profileDir) })
    const ap = applySafe(f.apply, pl.applicable, { journal: '', changes: [], skipped: [], dryRun: true } as ReturnType<typeof applyExemptionFixes>, () => applyExemptionFixes(pl, { stamp: stampOf(f), dryRun: false }))
    if (!ap.ok) return fail(`cannot apply: ${ap.detail}\n`)
    const run = ap.value, rd = (p: S) => redactPath(p, [homedir(), home])
    const safeRun = f.noRedact ? run : { ...run, journal: run.journal === '' ? '' : rd(run.journal), changes: run.changes.map((c) => ({ ...c, file: rd(c.file), backup: rd(c.backup) })) }
    emitCmd(f, 'fix', { plan: f.noRedact ? pl : { ...pl, profileDir: rd(pl.profileDir) }, run: safeRun }, () => out(`${pl.items.length === 0 ? 'nothing to fix.\n' : `${pl.applicable} of ${pl.items.length} fixable\n${mapLn(pl.items, (i) => `  ${i.status === 'ready' ? '✓' : '·'} ${i.id}  [${i.action}/${i.status}]\n      ${i.detail}\n${i.status !== 'ready' && i.command !== null ? `      ${i.command}\n` : ''}`)}`}${pl.exemptionSupport ? '' : `\nruntime (dsh ${pl.runtime ?? '?'}) does not read compatibility.json.\n`}${run.dryRun ? (pl.applicable > 0 ? '\nplan only — pass `dsh-triage fix --apply`\n' : '') : `\nwrote ${run.changes.length} change(s); undo: dsh-triage fix --undo ${run.journal}\n`}`))
    return pl.items.length === 0 || (!run.dryRun && pl.applicable === run.changes.length) ? EXIT_OK : EXIT_FINDINGS
  })
}

type OrderRow = Readonly<{ name: S; version: S; verdict: UpdateOrder['verdict']; installed_published_at: S | null; candidate: { version: S; published_at: S; days_older: number } | null; latest_lags: boolean; detail: S }>
async function updateOrders(env: EnvFingerprint, at: S): Promise<readonly OrderRow[]> {
  const targets = env.installed.filter((p) => p.version !== null), rows: OrderRow[] = []
  for (let i = 0; i < targets.length; i += 4) {
    rows.push(...await Promise.all(targets.slice(i, i + 4).map(async (pkg): Promise<OrderRow> => {
      const version = pkg.version as S, p = await fetchPackument(pkg.name, { at })
      const o: UpdateOrder = !p.ok
        ? { verdict: 'unmeasured', installed: version, installedPublishedAt: null, candidate: null, latestLags: false, detail: `registry unreadable (${p.error.code})` }
        : judgeUpdateOrder({ latest: p.value.distTags['latest'] ?? null, next: p.value.distTags['next'] ?? null, versions: [...p.value.versions.keys()], publishedAt: p.value.publishedAt }, version)
      return { name: pkg.name, version, verdict: o.verdict, installed_published_at: o.installedPublishedAt, candidate: o.candidate === null ? null : { version: o.candidate.version, published_at: o.candidate.publishedAt, days_older: o.candidate.daysOlder }, latest_lags: o.latestLags, detail: o.detail }
    })))
  }
  return rows
}

function fmtPre(p: import('@dsh-triage/core').InventoryPreset): S {
  const head = `  ${p.id}${p.isDefault ? ' (default)' : ''}`
  if (p.broken !== null) return `${head}  broken: ${p.broken}\n`
  const rows = p.rows.filter((r) => !(r.enabled === true && r.fiberPhase === 'active'))
  return `${head}  ${p.rows.length} rows\n${mapLn(rows, (r) => `      ${(r.entryId ?? '(no id)').padEnd(28)} ${String(r.enabled).padEnd(12)} phase=${r.fiberPhase ?? 'none'}\n`)}`
}

function renderAuditFull(d: AuditData, loc: Locale): void {
  const { env, grouped, collisions, artifacts, duplicates, snapshot: s, diff, rowVerdicts } = d, c = new Map(rowVerdicts.map((v) => [v.subject.name, v.conclusion] as const)), unk = 'unknown'
  const rf = rowVerdicts.filter((v) => v.conclusion === 'blocked' || v.conclusion === 'risky'), ru = rowVerdicts.filter((v) => v.conclusion === unk)
  const parts = [`\ncapability ledger · dsh ${env.dsh ?? unk} · profile ${env.profile}\n`]
  for (const [src, list] of grouped) {
    parts.push(`\n${src}  (${list.length} rows)\n`, mapLn(list, (x) => {
      const fl = [x.group && 'group', x.disabled && 'disabled'].filter(Boolean).join(', '), ph = s?.entries.find((e) => e.entryId === x.id), con = x.name === null ? undefined : c.get(x.name)
      return `  ${x.id}${x.name === null ? '' : `  ->  ${x.name}`}${fl ? `  [${fl}]` : ''}${ph == null ? '' : `  phase=${ph.fiberPhase ?? 'none'}${ph.enabled ? '' : ' (disabled)'}`}${con === undefined ? '' : `  ${con}`}\n`
    }))
  }
  out(`${parts.join('')}\nrow admission: ${rowVerdicts.length - rf.length - ru.length} go · ${rf.length} blocked/risky · ${ru.length} ${unk}\n`)
  renderVerdicts(rf, loc, 'row finding')
  const tail = [
    ru.length > 0 ? `${ru.length} row(s) unjudged.\n` : '',
    `\ncollisions: ${collisions.length}\n${mapLn(collisions, (x) => `  ${x.id} (${x.kind}) owners: ${x.owners.join(', ')}\n`)}`,
    artifacts.length > 0 ? `\nlocal artifacts (${artifacts.length}):\n${mapLn(artifacts, (a) => `  [${a.kind}] ${a.path} (${a.bytes} B)\n`)}` : '',
    duplicates.length > 0 ? `\nduplicate copies (${duplicates.length}):\n${mapLn(duplicates, (x) => `  ${x.kind === 'different-versions' ? 'warn' : 'info'}  ${x.name}  (${[...new Set(x.copies.map((cp) => cp.version ?? unk))].join(' vs ')})\n${mapLn(x.copies, (cp) => `      ${cp.scope.padEnd(7)} ${cp.path} @ ${cp.version ?? unk}\n`)}`)}${d.duplicateFindings.length > 0 ? '  prefer peerDependencies to avoid duplicate copies\n' : ''}` : '',
  ]
  if (s !== null) {
    tail.push(`\nruntime inventory · ${s.sampledAt} · transport ${s.transport ?? 'unstated'} · ${s.entries.length} entries\n${s.unknownKeys.length > 0 ? `warn  unknown keys: ${s.unknownKeys.join(', ')}\n` : ''}`)
    if (s.presets.length > 0) {
      const div = findPresetDivergence(s.presets)
      tail.push(`\nagent presets (${s.presets.length})\n${mapLn(s.presets, fmtPre)}  cross-preset divergence: ${div.length}\n${mapLn(div, (i) => `    divergent ${i.entryId}  ${i.summary}\n`)}`)
    }
    const noMod = d.declared.filter((r) => r.module === null).length
    tail.push(noMod > 0 ? `warn  ${noMod} declared row(s) have no module\n` : '', `  missing: ${diff.missing.length} · ambiguous: ${diff.ambiguous.length} · undeclared: ${diff.undeclared.length}\n`, mapLn(diff.missing, (r) => `    - ${r.entryId} -> ${r.module ?? '(no module)'}\n`), mapLn(diff.ambiguous, (r) => `    ? ${r.entryId} -> ${r.candidates.join(', ')}\n`), mapLn(diff.undeclared, (e) => `    + ${e.entryId} -> ${e.moduleName} (${e.fiberPhase ?? 'none'})\n`))
  }
  out(tail.join(''))
  if (s !== null) renderVerdicts(d.inventoryVerdicts, loc, 'finding')
}

const cmdAudit = (f: Flags): PNum => withAudit(f, async (env, d, home) => {
  const uo = f.registry ? await updateOrders(env, stampOf(f)) : undefined
  emit(f.json, auditJsonPayload(d, { noRedact: f.noRedact, roots: auditRedactRoots(home), ...(uo === undefined ? {} : { updateOrder: uo }) }), () => {
    out(formatProfileSummary(buildProfileSummary(d, { locale: f.locale }), { locale: f.locale, env }))
    if (uo !== undefined) out(`\nupdate order\n${mapLn(uo, (r) => `  ${r.verdict.padEnd(11)} ${r.name}@${r.version}${r.candidate === null ? '' : ` → ${r.candidate.version}`}\n`)}`)
    if (f.all) renderAuditFull(d, f.locale)
    else out('\n(full ledger behind --all; `audit --json` has all fields)\n')
  })
  return auditExitOutcome(d) === 'ok' ? EXIT_OK : EXIT_FINDINGS
})

async function cmdProbe(f: Flags, spec: S | undefined): PNum {
  if (spec === undefined || spec.trim() === '') return fail('usage: dsh-triage probe <pkg[@version]>\n', EXIT_USAGE)
  const [{ buildProbePlan, executeProbe, findFreePort, judgeProbe, probeVerdict }, pr, { recordOutcomes }] = await Promise.all([import('@dsh-triage/probe'), import('./probe-run.js'), import('./outcomes/store.js')])
  const dshHome = pr.realDshHomeOf(f.dshHome), port = await findFreePort(), scratch = pr.probeScratchRoot()
  const plan = buildProbePlan({ candidate: pr.normalizeCandidateSpec(spec), realDshHome: dshHome, workRoot: scratch, dshBin: f.dshMain ?? 'dsh', profile: f.profileExplicit ? f.profile : undefined, copyProfile: f.copyProfile ?? undefined, basePort: port ?? undefined })
  if (!plan.ok) return fail(`cannot build probe plan: ${plan.error.code} (${plan.error.detail})\n`, plan.error.code === 'invalid-profile' ? EXIT_USAGE : EXIT_UNAVAILABLE)
  const pv = plan.value, ps = pv.profileSource
  if (ps !== null && !existsSync(J(ps.dir, 'package.json'))) return fail(`profile "${ps.name}" has no package.json at ${ps.dir}\n`, EXIT_USAGE)
  if (!f.execute) {
    emitCmd(f, 'probe', { dryRun: true, plan: pv }, () => out(
      `probe plan (dry-run) for ${pv.candidate}\nsandbox   DSH_HOME=${pv.sandboxHome}\nprofile   ${pv.profile}\norigin    ${pv.profileOrigin}\nport      ${pv.port}\n` +
      `${mapLn(pv.steps, (s) => `  ${s.id.padEnd(14)} ${s.argv.join(' ')}\n`)}${mapLn(pv.assertions.filter((a) => !a.measured), (a) => `unmeasured  ${a.id}: ${a.expect} (not measured by M3)\n`)}${mapLn(pv.warnings, (w) => `warn  ${w}\n`)}` +
      'note  nothing was spawned (dry-run); pass --execute --dsh-main <path> to run\n',
    ))
    return EXIT_OK
  }
  if (f.dshMain === null) return fail('probe --execute needs --dsh-main <path>\n', EXIT_USAGE)
  const pkg = pr.candidatePackageName(spec)
  if (pkg === null) return fail(`cannot determine which package "${spec}" refers to\n`, EXIT_USAGE)
  const stamp = stampOf(f), mb = ps === null ? [] : pr.sandboxBundles(ps.dir)
  const run = await executeProbe(
    { plan: pv, dshMain: f.dshMain, candidatePackage: pkg, skipHttp: f.noHttp || undefined },
    pr.realProbeDeps({ baseEnv: process.env, browser: f.browser ?? undefined, readinessTimeoutMs: f.readinessTimeoutMs ?? undefined, unsettledReadinessMs: f.unsettledReadinessMs ?? undefined }),
  )
  const j = judgeProbe({ run, at: stamp }), roots = [homedir(), dshHome, scratch], vp = splitSpec(spec).version ?? '', pc = run.profileCopy, rd = (x: S) => redactPath(x, roots)
  const env: EnvFingerprint = { dsh: run.runtimeVersion, node: process.versions.node, platform: process.platform, arch: process.arch, profile: pv.profile, profileDir: pv.sandboxProfileDir, bundles: mb.length > 0 ? mb : pr.sandboxBundles(pv.sandboxProfileDir), installed: [] }
  const verdict = probeVerdict({ run, judgement: j, env, at: stamp }), totalMs = run.steps.reduce((s, x) => s + (Number.isFinite(x.ms) ? x.ms : 0), 0)
  recordOutcomes({ source: 'probe', subjects: [{ verdict, version: /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(vp) ? vp : null }], at: stamp, probe: { totalMs, bootMs: run.timings.bootToSampleMs, profile: pv.profile }, flag: f.outcomes, stderr: errOut })
  const cp = { origin: run.profileOrigin, source: ps === null ? null : rd(run.profileSourceDir ?? ''), copy: ps === null || pc === null ? null : { files: [...pc.copied], missing: [...pc.missing], install: pc.install, dangling_links: pc.danglingLinks.map((l) => ({ name: l.name, spec: l.spec, target: rd(l.target) })) } }
  emitCmd(f, 'probe', { dryRun: false, candidate: { spec, package: pkg }, profile: cp, steps: run.steps, timings: run.timings, assertions: j.assertions, verdict: f.noRedact ? verdict : redactVerdict(verdict, roots) }, () => out(`probe ${pkg} · DSH_HOME=${pv.sandboxHome}\n${mapLn(run.steps, (s) => `  ${s.status === 'passed' ? 'ok  ' : s.status === 'skipped' ? 'skip' : 'FAIL'} ${s.id.padEnd(10)} ${String(s.ms).padStart(6)}ms  ${s.detail ?? ''}\n`)}${mapLn(j.assertions, (a) => `  ${a.status.padEnd(10)} ${a.id}${a.detail === null ? '' : ` (${a.detail})`}\n`)}\n${renderVerdict(verdict, f.locale)}\nnote  not a security or feature verdict\n`))
  return verdict.conclusion === 'blocked' || verdict.conclusion === 'risky' ? EXIT_FINDINGS : EXIT_OK
}

async function cmdServe(f: Flags): PNum {
  const dir = resDir(f), dshHome = resolveDshHome(f), host = f.host ?? '127.0.0.1'
  if ((host === '0.0.0.0' || host === '::' || host === '[::]') && f.allowHosts.length === 0) return fail(`--host ${host} requires --allow-host <name[:port]>\n`, EXIT_USAGE)
  const [{ startPanel }, { allowedHosts }] = await Promise.all([import('./serve.js'), import('./host-allow.js')])
  const audit = f.noAudit ? null : async (): Promise<import('./serve.js').AuditSnapshot> => {
    const le = await loadEnv({ dshHome, profile: f.profile })
    if (!le.ok) return { ok: false, message: `${le.error.code} — ${le.error.detail}` }
    const l = await loadAuditData({ env: le.value, dshHome, stamp: new Date().toISOString(), snapshotPath: null, noRedact: false })
    return !l.ok ? { ok: false, message: l.message } : { ok: true, payload: auditJsonPayload(l.data, { noRedact: false, roots: auditRedactRoots(dshHome) }), summary: buildProfileSummary(l.data, { locale: f.locale, limit: 50 }) }
  }
  const panel = await startPanel({ resultsDir: dir, port: f.port ?? 0, host, allowHosts: f.allowHosts, allowExecute: f.allowExecute, locale: f.locale, audit }), readOnly = !f.allowExecute
  emitCmd(f, 'serve', { url: panel.url, port: panel.port, resultsDir: dir, readOnly }, () => out(`panel   ${panel.url}\nresults ${dir}\nmode    ${readOnly ? 'read-only' : 'actions requested'}\nhosts   ${allowedHosts({ boundHost: host, port: panel.port, allowHosts: f.allowHosts }).join(', ')} (ADR-0014)\n`))
  await new Promise<void>((done) => {
    const stop = () => panel.server.close(() => done())
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  })
  return EXIT_OK
}

async function cmdOutcomes(f: Flags): PNum {
  const at = stampOf(f)
  if ([f.enable, f.disable, f.purge].filter(Boolean).length > 1) return fail('usage: dsh-triage outcomes [--status | --enable | --disable | --purge]\n', EXIT_USAGE)
  if (f.purge) {
    const { purgeOutcomes, renderPurge } = await import('./outcomes/purge.js'), r = purgeOutcomes({ at })
    if (!r.ok) return fail(`cannot purge outcomes (${r.detail})\n`, EXIT_FINDINGS)
    emit(f.json, r.report, () => out(renderPurge(r.report)))
    return EXIT_OK
  }
  if (f.enable || f.disable) {
    const { writeOutcomeMode } = await import('./outcomes/config.js'), mode = f.enable ? 'local' : 'off', w = writeOutcomeMode(mode)
    if (!w.ok) return fail(`cannot write outcome config (${w.detail})\n`, EXIT_FINDINGS)
    emit(f.json, { schema_version: 1, mode, changed: w.changed }, () => out(`outcomes ${mode}${w.changed ? '' : ' (already set)'}\n`))
    return EXIT_OK
  }
  const { readOutcomeConfig } = await import('./outcomes/config.js'), { outcomeStatus, renderStatus } = await import('./outcomes/purge.js')
  for (const p of readOutcomeConfig().problems) errOut(`outcomes: off (${p})\n`)
  const rep = outcomeStatus({})
  emit(f.json, rep, () => out(renderStatus(rep)))
  return EXIT_OK
}

const CMDS: Readonly<Record<S, PFn>> = {
  status: (f) => withAudit(f, (env, d) => {
    const s = buildProfileSummary(d, { locale: f.locale })
    emitCmd(f, 'status', { env: safeEnv(f, env), ...s }, () => out(formatProfileSummary(s, { locale: f.locale, env })))
    return auditExitOutcome(d) === 'ok' ? EXIT_OK : EXIT_FINDINGS
  }),
  env: (f) => withEnv(f, async (env) => {
    emit(f.json, { schema_version: 1, env: safeEnv(f, env) }, () => out(`dsh        ${env.dsh ?? 'unknown'}\nnode       ${env.node} · ${env.platform}/${env.arch}\nprofile    ${env.profile} (${env.profileDir})\nbundles    ${env.bundles.length}\n${env.bundles.map((b) => `  - ${b}\n`).join('')}`))
    return EXIT_OK
  }),
  fix: cmdFix, rescue: cmdRescue, why: cmdWhy, audit: cmdAudit, check: cmdCheck,
  probe: cmdProbe, badge: cmdBadge, index: cmdIndex, serve: cmdServe, outcomes: cmdOutcomes,
}

export async function runCommand(cmd: S, pos: readonly S[], f: Flags): PNum {
  const fn = CMDS[cmd]
  return fn === undefined ? fail(`unknown command "${cmd}"; see --help\n`, EXIT_USAGE) : fn(f, pos[0])
}
