/** Audit data loader. */

import { readFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import {
  compareAscii, compareInventory, extractPresetDeclarations, findEntryIdCollisions,
  groupClaimsBySource, parseInventorySnapshot, parsePatchYaml, readProfileExemptions, redactEnv,
  redactPath, redactVerdict, rowTargets, verdictsFromInventory, verdictsFromRowAdmission,
  type DuplicateCopy, type EntryClaim, type EnvFingerprint, type InventorySnapshot, type PresetDeclaration, type Verdict,
} from '@dsh-triage/core'
import { discoverLocalArtifacts, type LocalArtifact } from '@dsh-triage/signals'
import { collectClaims, errMsg } from './cli-shared.js'
import { findDuplicateCopies, loadComposition, resolveRows, scanProfileTree } from './load.js'

type S = string
export type AuditDiff = Readonly<{ missing: readonly { entryId: S; module: S | null }[]; undeclared: readonly InventorySnapshot['entries'][number][]; ambiguous: readonly Readonly<{ entryId: S; candidates: readonly S[] }>[] }>
export type AuditLoadInput = Readonly<{ env: EnvFingerprint; dshHome: S; stamp: S; snapshotPath: S | null; noRedact: boolean }>
export type AuditLoad = { readonly ok: true; readonly data: AuditData } | { readonly ok: false; readonly message: S }
export type AuditData = Readonly<{
  env: EnvFingerprint; claims: readonly EntryClaim[]; grouped: ReadonlyMap<S, readonly EntryClaim[]>
  collisions: ReturnType<typeof findEntryIdCollisions>; artifacts: readonly LocalArtifact[]
  duplicates: readonly DuplicateCopy[]; duplicateFindings: readonly DuplicateCopy[]
  rows: Awaited<ReturnType<typeof resolveRows>>; bundles: readonly Readonly<{ name: S; version: S | null; manifest: unknown | null }>[]
  rowVerdicts: readonly Verdict[]; presetDeclarations: readonly PresetDeclaration[]
  snapshot: InventorySnapshot | null; inventoryVerdicts: readonly Verdict[]; diff: AuditDiff
  declared: readonly { entryId: S; module: S | null }[]; errors: readonly S[]
}>

export async function loadAuditData(input: AuditLoadInput): Promise<AuditLoad> {
  const [tree, artifacts] = await Promise.all([scanProfileTree(input.env), discoverLocalArtifacts({ root: input.env.profileDir })])
  const comp = await loadComposition(input.env, input.dshHome, { tree }), errors: S[] = []
  const claims = collectClaims(comp, errors), presetDeclarations = collectPresets(comp, errors), grouped = groupClaimsBySource(claims), collisions = findEntryIdCollisions(claims)
  const [duplicates, rows] = await Promise.all([findDuplicateCopies(input.env, { tree }), resolveRows(input.env, rowTargets(claims), { layers: comp.layers, tree })])
  const duplicateFindings = duplicates.filter((d) => d.kind === 'different-versions' && d.surface !== false)
  const rowVerdicts = verdictsFromRowAdmission({ env: input.env, rows, exemptions: readProfileExemptions(input.env.profileDir).exemptions, generatedAt: input.stamp })
  const declared = claims.map((c) => ({ entryId: c.id, module: c.name }))
  let snapshot: InventorySnapshot | null = null, inventoryVerdicts: readonly Verdict[] = [], diff: AuditDiff = { missing: [], undeclared: [], ambiguous: [] }

  if (input.snapshotPath !== null) {
    const src = input.noRedact ? input.snapshotPath : redactPath(input.snapshotPath, [homedir(), input.dshHome, tmpdir()])
    let raw: unknown
    try { raw = JSON.parse(readFileSync(input.snapshotPath, 'utf8')) } catch (e) { return { ok: false, message: `cannot read snapshot ${src}: ${errMsg(e)}` } }
    const parsed = parseInventorySnapshot(raw, { source: src, sampledAt: input.stamp, profile: input.env.profile })
    if (!parsed.ok) return { ok: false, message: `snapshot rejected: ${parsed.error.code} — ${parsed.error.detail}` }
    snapshot = parsed.value
    inventoryVerdicts = verdictsFromInventory({ env: input.env, snapshot, declared, generatedAt: input.stamp })
    diff = compareInventory(snapshot, declared)
  }

  return {
    ok: true,
    data: {
      env: input.env, claims, grouped, collisions, artifacts, duplicates, duplicateFindings, rows,
      bundles: comp.layers.map((l) => ({ name: l.name, version: l.version ?? null, manifest: l.manifest ?? null })),
      rowVerdicts, presetDeclarations, snapshot, inventoryVerdicts, diff, declared, errors,
    },
  }
}

type RedOpt = { noRedact: boolean; roots: readonly S[] }
export const auditRedactRoots = (dshHome: S): readonly S[] => [homedir(), dshHome]
export const redactedEnv = (env: EnvFingerprint, o: RedOpt): EnvFingerprint => (o.noRedact ? env : redactEnv(env, o.roots))
export const redactedVerdicts = (vs: readonly Verdict[], o: RedOpt): readonly Verdict[] => (o.noRedact ? vs : vs.map((v) => redactVerdict(v, o.roots)))

export function auditJsonPayload(d: AuditData, opts: RedOpt & { updateOrder?: readonly unknown[] }): Record<S, unknown> {
  const red = { noRedact: opts.noRedact, roots: opts.roots }, { snapshot: s, diff } = d
  const res: Record<S, unknown> = {
    schema_version: 1, command: 'audit', env: redactedEnv(d.env, red),
    claims: [...d.grouped.entries()].map(([source, entries]) => ({ source, entries })), collisions: d.collisions,
    localArtifacts: d.artifacts.map(({ path, kind, bytes, note }) => ({ path, kind, bytes, note })),
    duplicates: d.duplicates.map((x) => ({ name: x.name, kind: x.kind, surface: x.surface !== false, copies: x.copies.map(({ scope, path, version }) => ({ scope, path, version })) })),
    preset_declarations: d.presetDeclarations.map((p) => ({ preset_id: p.presetId, source: p.source, row_id: p.rowId, rows: p.rows.length, ids: p.rows.map((r) => r.id).sort(compareAscii), conditional: p.rows.filter((r) => r.enabled === 'conditional').map((r) => r.id) })),
    rows: d.rows.map((r) => ({ row_id: r.rowId, module: r.module, source: r.source, version: r.version, declared_by: (r.declaredBy ?? []).map(({ name, version, field }) => ({ name, version, field })) })),
    row_verdicts: redactedVerdicts(d.rowVerdicts, red),
    inventory: s === null ? null : {
      sampled_at: s.sampledAt, profile: s.profile, source: s.source, transport: s.transport, management_available: s.managementAvailable, unknown_keys: s.unknownKeys,
      entries: s.entries.map((e) => ({ entry_id: e.entryId, module: e.moduleName, enabled: e.enabled, phase: e.fiberPhase })),
      presets: s.presets.map((p) => ({ id: p.id, name: p.name, is_default: p.isDefault, broken: p.broken, rows: p.rows.map((r) => ({ entry_id: r.entryId, module: r.moduleName, enabled: r.enabled, condition: r.condition, phase: r.fiberPhase })) })),
      declared_without_module: d.declared.filter((r) => r.module === null).length, missing: diff.missing, ambiguous: diff.ambiguous,
      undeclared: diff.undeclared.map((e) => ({ entry_id: e.entryId, module: e.moduleName, phase: e.fiberPhase })), verdicts: redactedVerdicts(d.inventoryVerdicts, red),
    },
    errors: [...d.errors],
  }
  if (opts.updateOrder !== undefined) res['update_order'] = opts.updateOrder
  return res
}

export const auditExitOutcome = (d: AuditData): 'ok' | 'findings' =>
  d.collisions.length === 0 && d.duplicateFindings.length === 0 && d.inventoryVerdicts.every((v) => v.conclusion === 'go') && d.rowVerdicts.every((v) => v.conclusion === 'go' || v.conclusion === 'unknown') ? 'ok' : 'findings'

function collectPresets(comp: Awaited<ReturnType<typeof loadComposition>>, errors: S[]): readonly PresetDeclaration[] {
  const out: PresetDeclaration[] = []
  for (const l of comp.layers) {
    for (const f of l.patchFiles) {
      if (f.scope !== 'preset' || f.text === null) continue
      const source = `bundle:${l.name}/${f.relative}`
      const parsed = parsePatchYaml(f.text)
      if (!parsed.ok) {
        errors.push(`${source}: ${parsed.error.code} — ${parsed.error.detail}`)
        continue
      }
      out.push(...extractPresetDeclarations(parsed.value, source))
    }
  }
  return out
}
