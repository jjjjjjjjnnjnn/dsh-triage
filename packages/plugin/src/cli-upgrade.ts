/** `dsh-triage upgrade` command. */

import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import {
  catalogFor, compareAscii, DIST_TAG_PACKAGE, distTagTargetOf, format, hasNewDenials, judgeUpgradeImpact,
  loadEnv, registryFactFor, renderUpgradeCard, renderUpgradeImpact, resolveDistTagTarget, rowTargets,
  upgradeTargetProblem, type DistTagTarget, type EnvFingerprint, type RowDeclaration, type UpgradeBundleInput,
  type UpgradeImpact, type UpgradeJudgement, type UpgradeRegistryFact, type UpgradeRegistryFailure,
} from '@dsh-triage/core'
import { fetchPackument } from '@dsh-triage/signals'
import type { Flags } from './cli-spec.js'
import { collectClaims, errMsg, EXIT_FINDINGS, EXIT_OK, EXIT_UNAVAILABLE, EXIT_USAGE, requireEnv, resolveDshHome, stampOf, writeJson } from './cli-shared.js'
import { loadComposition, resolveRows } from './load.js'

type S = string
type DistTagUse = Readonly<{ tag: DistTagTarget | S; version: S }>
type CompSnap = Readonly<{ profile: S; dsh: S | null; bundles: readonly UpgradeBundleInput[]; rows: readonly RowDeclaration[] }>
const err = (msg: S): void => {
  process.stderr.write(msg)
}
const fail = (msg: S, code = EXIT_USAGE): number => {
  err(msg)
  return code
}

export async function commandUpgrade(f: Flags): Promise<number> {
  if (f.to === null) return upgradeGuidance(f)
  const t = stampOf(f)
  let target = f.to.trim(), tag: DistTagUse | null = null
  const reqTag = distTagTargetOf(target)
  if (reqTag !== null) {
    const r = await resolveTag(reqTag, t)
    if (r === null) return EXIT_UNAVAILABLE
    target = r.version
    tag = r
    err(`target   ${tag.tag} → ${tag.version} (npm ${DIST_TAG_PACKAGE})\n`)
  }
  const prob = upgradeTargetProblem(target)
  if (prob !== null) return fail(`${prob}\n`)

  const warnings: S[] = []
  let env: EnvFingerprint, bundles: readonly UpgradeBundleInput[], rows: readonly RowDeclaration[], profileSource: 'live' | 'snapshot'
  if (f.snapshot !== null) {
    const s = readSnap(f.snapshot)
    if (!s.ok) return fail(`cannot use snapshot ${f.snapshot}: ${s.detail}\n`)
    env = { dsh: s.value.dsh, node: process.versions.node, platform: process.platform, arch: process.arch, profile: s.value.profile, profileDir: `<dsh-home>/profiles/${s.value.profile}`, bundles: s.value.bundles.map((b) => b.name), installed: [] }
    bundles = s.value.bundles
    rows = s.value.rows
    profileSource = 'snapshot'
  } else {
    const home = resolve(resolveDshHome(f)), le = await requireEnv(f, home)
    if (le === null) return EXIT_UNAVAILABLE
    const comp = await loadComposition(le, home), claims = collectClaims(comp, warnings)
    env = le
    bundles = comp.layers.map((l) => ({ name: l.name, version: l.version, manifest: l.manifest }))
    rows = await resolveRows(le, rowTargets(claims), { layers: comp.layers })
    profileSource = 'live'
  }
  if (rows.length === 0 && bundles.length === 0) return fail(`nothing sampled: profile "${env.profile}" has no bundles or rows\n${warnings.map((w) => `warn  ${w}\n`).join('')}`, EXIT_UNAVAILABLE)

  const input = { env, target, bundles, rows, generatedAt: t, profileSource } as const
  let judged: UpgradeJudgement = judgeUpgradeImpact(input)
  if (!judged.ok) return fail(`${judged.detail}\n`)
  if (f.registry) {
    const l = await regLookup(judged.impact, target, t)
    judged = judgeUpgradeImpact({ ...input, registry: l.facts, registryFailures: l.failures })
    if (!judged.ok) return fail(`${judged.detail}\n`)
    if (l.failures.length > 0) err(`registry: ${l.failures.length} lookup(s) failed\n`)
  }
  const imp = judged.impact
  if (f.json) {
    if (f.card) err('card: ignored with --json\n')
    if (f.out !== null) err('out: ignored because --json was given\n')
    writeJson(upgradePayload(imp, tag))
  } else if (f.card) {
    const card = renderUpgradeCard(imp, { locale: f.locale, redactRoots: [homedir(), f.dshHome ?? resolveDshHome(f)] })
    if (f.out === null) process.stdout.write(card)
    else {
      const w = writeCard(f.out, card)
      if (!w.ok) return fail(`${w.detail}\n`, w.reason === 'exists' ? EXIT_USAGE : EXIT_UNAVAILABLE)
      process.stdout.write(`${w.display}\n`)
    }
  } else process.stdout.write(renderUpgradeImpact(imp, f.locale))
  if (!f.json) for (const w of warnings) err(`warn  ${w}\n`)
  return f.strict && hasNewDenials(imp) ? EXIT_FINDINGS : EXIT_OK
}

async function resolveTag(tag: DistTagTarget, stamp: S): Promise<DistTagUse | null> {
  const p = await fetchPackument(DIST_TAG_PACKAGE, { at: stamp })
  if (!p.ok) {
    err(`cannot resolve --to ${tag}: ${DIST_TAG_PACKAGE} (${p.error.code}) — ${p.error.detail}\nhint: pass an exact version (e.g. --to 0.3.0), which never touches the network\n`)
    return null
  }
  const r = resolveDistTagTarget({ requested: tag, distTags: p.value.distTags })
  if (!r.ok) {
    err(`${r.detail}\nhint: pass exact version for offline mode\n`)
    return null
  }
  return { tag: r.tag, version: r.version }
}

async function upgradeGuidance(f: Flags): Promise<number> {
  const msgs = catalogFor(f.locale).messages, say = (id: S, p?: Readonly<Record<S, S | number>>) => (msgs[id] === undefined ? id : format(msgs[id]!, p))
  const er = await loadEnv({ dshHome: resolve(resolveDshHome(f)), profile: f.profile }), p = await fetchPackument(DIST_TAG_PACKAGE, { at: stampOf(f) })
  const next = p.ok ? p.value.distTags['next'] : undefined, latest = p.ok ? p.value.distTags['latest'] : undefined
  return fail(`${[
    say('upgrade.guidance.headline'),
    !er.ok ? say('upgrade.guidance.current-unknown', { detail: `${er.error.code} — ${er.error.detail}` }) : (er.value.dsh?.trim() ?? '') === '' ? say('upgrade.guidance.current-unknown', { detail: 'no dsh version declared' }) : say('upgrade.guidance.current', { version: er.value.dsh!.trim(), profile: er.value.profile }),
    !p.ok ? say('upgrade.guidance.targets-unknown', { detail: `npm ${p.error.code}` }) : next === undefined && latest === undefined ? say('upgrade.guidance.targets-unknown', { detail: 'no next/latest dist-tag' }) : say('upgrade.guidance.targets', { next: next ?? '—', latest: latest ?? '—', package: DIST_TAG_PACKAGE }),
    say('upgrade.guidance.next-step'),
  ].join('\n')}\n`)
}

function writeCard(rawPath: S, text: S): { ok: true; display: S } | { ok: false; reason: 'exists' | 'unwritable'; detail: S } {
  const target = resolve(rawPath)
  if (existsSync(target)) return { ok: false, reason: 'exists', detail: `refusing to overwrite existing file: ${rawPath}` }
  const tmp = `${target}.tmp-${process.pid}`
  try {
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(tmp, text, 'utf8')
    renameSync(tmp, target)
  } catch (e) {
    try { if (existsSync(tmp)) unlinkSync(tmp) } catch {}
    return { ok: false, reason: 'unwritable', detail: `cannot write ${rawPath}: ${errMsg(e)}` }
  }
  const rel = relative(process.cwd(), target)
  return { ok: true, display: rel !== '' && !rel.startsWith('..') && !isAbsolute(rel) ? rel : target }
}

async function regLookup(impact: UpgradeImpact, target: S, stamp: S): Promise<{ facts: readonly UpgradeRegistryFact[]; failures: readonly UpgradeRegistryFailure[] }> {
  const wanted = [...new Set(impact.units.filter((u) => (u.bucket === 'would-be-denied' || u.bucket === 'cannot-tell') && u.version !== null).map((u) => u.name))].sort(compareAscii).slice(0, 12)
  const facts: UpgradeRegistryFact[] = [], failures: UpgradeRegistryFailure[] = []
  for (const name of wanted) {
    const p = await fetchPackument(name, { at: stamp })
    if (!p.ok) failures.push({ package: name, code: p.error.code, detail: p.error.detail })
    else {
      const fact = registryFactFor({ packageName: name, versions: p.value.versions, target, publishedAt: p.value.publishedAt })
      if (fact !== null) facts.push(fact)
    }
  }
  return { facts, failures }
}

const upgradePayload = (imp: UpgradeImpact, distTag: DistTagUse | null): Record<S, unknown> => ({
  schema_version: 1, command: 'upgrade', profile: imp.profile, profile_source: imp.profile_source, current: imp.current, current_valid: imp.current_valid, target: imp.target,
  target_source: distTag === null ? 'explicit' : 'dist-tag', dist_tag: distTag === null ? null : { tag: distTag.tag, version: distTag.version, package: DIST_TAG_PACKAGE },
  target_relation: imp.target_relation, buckets: imp.buckets, counts: imp.counts, registry: imp.registry,
  units: imp.units.map(({ verdict, ...rest }) => ({ ...rest, conclusion: verdict?.conclusion ?? null, evidence_tiers: verdict === null ? [] : [...new Set(verdict.evidence.map((i) => i.tier))].sort(compareAscii) })),
  generated_at: imp.generated_at,
})

const bad = (detail: S) => ({ ok: false as const, detail })

function readSnap(path: S): { ok: true; value: CompSnap } | { ok: false; detail: S } {
  let raw: unknown
  try { raw = JSON.parse(readFileSync(path, 'utf8')) } catch (e) { return bad(`not readable as JSON (${errMsg(e)})`) }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return bad('expected JSON object')
  const rec = raw as Record<S, unknown>, prof = rec['profile'], dsh = rec['dsh'], str = (v: unknown): v is S => typeof v === 'string'
  if (rec['schema_version'] !== 1) return bad('schema_version must be 1')
  if (!str(prof) || prof.trim() === '') return bad('profile must be a non-empty string')
  if (dsh !== undefined && dsh !== null && (!str(dsh) || upgradeTargetProblem(dsh) !== null)) return bad('dsh must be exact version or null')
  const checkArr = <T>(k: 'bundles' | 'rows', req: readonly S[], map: (r: Record<S, unknown>, v: S | null, m: unknown) => T) => {
    const arr = rec[k], list: T[] = []
    if (!Array.isArray(arr)) return bad(`${k} must be array`)
    for (let i = 0; i < arr.length; i++) {
      const entry = arr[i], w = `${k}[${i}]`
      if (entry === null || typeof entry !== 'object') return bad(`${w} is not an object`)
      const r = entry as Record<S, unknown>, mv = r['manifest'], vv = r['version']
      for (const f of req) if (!str(r[f]) || (r[f] as S).trim() === '') return bad(`${w}.${f} must be a non-empty string`)
      if (mv === undefined) return bad(`${w}.manifest is required`)
      if (mv !== null && (typeof mv !== 'object' || Array.isArray(mv))) return bad(`${w}.manifest must be object or null`)
      if (vv !== undefined && vv !== null && !str(vv)) return bad(`${w}.version must be string or null`)
      list.push(map(r, (vv as S | null | undefined) ?? null, mv))
    }
    return { ok: true as const, list }
  }
  const bs = checkArr('bundles', ['name'], (r, v, m) => ({ name: r['name'] as S, version: v, manifest: m }))
  if (!bs.ok) return bs
  const rs = checkArr('rows', ['rowId', 'module', 'source'], (r, v, m) => ({ rowId: r['rowId'] as S, module: r['module'] as S, source: r['source'] as S, version: v, manifest: m }))
  return !rs.ok ? rs : { ok: true, value: { profile: prof.trim(), dsh: str(dsh) ? dsh : null, bundles: bs.list, rows: rs.list } }
}
