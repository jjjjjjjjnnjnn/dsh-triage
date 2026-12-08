/** Composition & node_modules loader. */

import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import {
  asarReadFiles, compareAscii, openAsarHeader, pushBucket,
  type AnyAsarArchive, type CopyLocation, type DuplicateCopy, type EnvFingerprint,
  type InstallOrigin, type RowDeclaration, type RowTarget,
} from '@dsh-triage/core'
import { errMsg } from './cli-shared.js'

type S = string
export type BundlePatchFile = Readonly<{ relative: S; path: S; scope: 'tree' | 'preset'; text: S | null }>
export type BundleLayer = Readonly<{ name: S; manifest: unknown; version: S | null; dir: S; provenance: 'kernel' | 'profile' | 'shared'; patchFiles: readonly BundlePatchFile[]; patchPath: S | null; patchText: S | null }>
export type CompositionEntry = Readonly<{ name: S; version: S | null; dir: S; manifest: unknown }>
export type PatchFile = Readonly<{ path: S; text: S | null }>
export type Composition = Readonly<{ layers: readonly BundleLayer[]; profilePatch: PatchFile; homePatch: PatchFile; errors: readonly S[] }>
export type RowResolutionContext = Readonly<{ layers: readonly Pick<BundleLayer, 'name' | 'dir'>[]; tree?: PackageTreeIndex }>
type Installed = { name: S; relativePath: S; dir: S; manifest: Record<S, unknown>; linked: boolean }
export type PackageTreeIndex = Readonly<{
  profileManifest: Record<S, unknown> | null; profileInstalled: readonly Installed[]
  sharedInstalled: readonly Installed[]; nestedInstalled: readonly Installed[]
  byRoot: ReadonlyMap<S, ReadonlyMap<S, Installed>>
  readText: (path: S) => Promise<S | null>; realpathCached: (dir: S) => Promise<S>; hasEntry?: HasEnt
}>

const INST_FIELDS = ['dependencies', 'optionalDependencies'] as const
const PROF_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const
type Rec = Record<S, unknown>
type Pr<T> = Promise<T>
type RText = (p: S) => Pr<S | null>
type HasEnt = (dir: S, name: S) => Pr<boolean>
type ResMan = { manifest: unknown; version: S | null }

async function mapPool<T, R>(items: readonly T[], fn: (x: T) => Promise<R>): Promise<R[]> {
  if (items.length === 0) return []
  const out = new Array<R>(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(32, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i]!)
    }
  }))
  return out
}

const J = join, rtFallback = (t?: PackageTreeIndex) => t?.readText ?? readTextOrNull
const readTextOrNull = (p: S): Pr<S | null> => readFile(p, 'utf8').then((t) => (t.charCodeAt(0) === 0xfeff ? t.slice(1) : t), () => null)
const parseJson = (t: S | null): unknown => {
  if (t === null) return null
  try { return JSON.parse(t) } catch { return null }
}
const asRec = (v: unknown): Rec | null => (v !== null && typeof v === 'object' ? (v as Rec) : null)
const cached = <V>(m: Map<S, Pr<V>>, k: S, fn: () => Pr<V>): Pr<V> => {
  let p = m.get(k)
  if (p === undefined) m.set(k, p = fn())
  return p
}
const ioCaches = () => {
  const texts = new Map<S, Pr<S | null>>(), reals = new Map<S, Pr<S>>(), dirs = new Map<S, Pr<Set<S> | null>>()
  const readDirSet = (d: S) => cached(dirs, d, () => readdir(d).then((xs) => new Set(xs), () => null))
  return {
    readText: (p: S) => cached(texts, p, () => readTextOrNull(p)),
    realpathCached: (d: S) => cached(reals, d, () => realpath(d).catch(() => d)),
    hasEntry: async (d: S, name: S) => (await readDirSet(d))?.has(name) ?? false,
  }
}
const readMan = async (dir: S, rt: RText): Pr<Rec | null> => asRec(parseJson(await rt(J(dir, 'package.json'))))
const nmRoots = (env: EnvFingerprint): [S, S] => [J(env.profileDir, 'node_modules'), J(dirname(env.profileDir), 'node_modules')]

export async function scanProfileTree(env: EnvFingerprint): Pr<PackageTreeIndex> {
  const { readText, realpathCached, hasEntry } = ioCaches(), [pNm, sNm] = nmRoots(env)
  const [profileManifest, pRes, sharedInstalled] = await Promise.all([readMan(env.profileDir, readText), listInstalled(pNm, readText, true), listInstalled(sNm, readText, false)])
  const byRoot = new Map<S, Map<S, Installed>>([[pNm, new Map(pRes.pkgs.map((p) => [p.name, p]))], [sNm, new Map(sharedInstalled.pkgs.map((p) => [p.name, p]))]])
  return { profileManifest, profileInstalled: pRes.pkgs, sharedInstalled: sharedInstalled.pkgs, nestedInstalled: pRes.nested, byRoot, readText, realpathCached, hasEntry }
}

export async function loadComposition(env: EnvFingerprint, dshHome: S, opts?: { readonly tree?: PackageTreeIndex }): Pr<Composition> {
  const errors: S[] = [], rt = rtFallback(opts?.tree), pPath = J(env.profileDir, 'cordis.patch.yml'), hPath = J(dshHome, 'cordis.patch.yml')
  const [{ layers }, pText, hText] = await Promise.all([loadBundleLayers(env, dshHome, errors, opts), rt(pPath), rt(hPath)])
  return { layers, profilePatch: { path: pPath, text: pText }, homePatch: { path: hPath, text: hText }, errors }
}

export function missingBundleMessage(name: S, s: { readonly kernel: boolean; readonly inferred: boolean }): S {
  const roots = ['the profile', 'the shared layer', ...(s.inferred ? ['the inferred anchor root'] : []), ...(s.kernel ? ['the kernel'] : [])]
  const list = roots.length === 2 ? `${roots[0]} or ${roots[1]}` : `${roots.slice(0, -1).join(', ')}, or ${roots.at(-1)}`
  return `bundle ${name} is listed in dsh.profile.bundles but no copy was found in ${list}${s.kernel ? '' : ' (the kernel root is unresolved)'}`
}

export function moduleRoots(env: EnvFingerprint): readonly { readonly root: S; readonly provenance: BundleLayer['provenance'] }[] {
  const roots: Array<{ root: S; provenance: BundleLayer['provenance'] }> = []
  const add = (root: S | undefined, provenance: BundleLayer['provenance']) => { if (root && !roots.some((e) => e.root === root)) roots.push({ root, provenance }) }
  for (const r of env.kernelRoots ?? []) add(r, 'kernel')
  for (const e of env.inferredRoots ?? []) add(e.root, e.provenance)
  const [pNm, sNm] = nmRoots(env)
  add(pNm, 'profile')
  add(sNm, 'shared')
  return roots
}

async function assembleLayer(name: S, manifest: unknown, dir: S, provenance: BundleLayer['provenance'], readPatch: (rel: S) => Pr<{ path: S; text: S | null }>, errs: S[], badErr: S, missSuffix: S): Pr<BundleLayer | null> {
  const rels = readBundlePatchPaths(manifest)
  if (rels.length === 0 && bundlePatchField(manifest) !== undefined) {
    errs.push(badErr)
    return null
  }
  const patchFiles = await Promise.all(rels.map(async (rel): Pr<BundlePatchFile> => {
    const r = await readPatch(rel)
    if (r.text === null) errs.push(`bundle ${name} declares patch ${rel} ${missSuffix}`)
    return { relative: rel, path: r.path, scope: patchScopeOf(rel), text: r.text }
  }))
  const first = patchFiles.find((f) => f.scope === 'tree') ?? null
  return { name, manifest, version: readVersion(manifest), dir, provenance, patchFiles, patchPath: first?.path ?? null, patchText: first?.text ?? null }
}

export async function loadBundleLayers(env: EnvFingerprint, _dshHome: S, errors: S[] = [], opts?: { readonly tree?: PackageTreeIndex }): Pr<{ readonly layers: readonly BundleLayer[] }> {
  const roots = moduleRoots(env), arc = kernelArchiveOf(env), rt = rtFallback(opts?.tree), byRoot = opts?.tree?.byRoot
  const kernelMan = new Map<S, Rec>(), kernelPatches = new Map<S, S | null>()
  if (arc !== null) {
    const miss: { name: S; path: S[] }[] = []
    for (const name of env.bundles) {
      const hit = env.kernelManifests?.get(name)
      if (hit !== undefined) kernelMan.set(name, hit)
      else miss.push({ name, path: ['dsh', 'node_modules', ...name.split('/'), 'package.json'] })
    }
    if (miss.length > 0) {
      const bufs = asarReadFiles(arc, miss.map((m) => m.path))
      for (let i = 0; i < miss.length; i++) {
        const man = asRec(parseJson(bufs[i]?.toString('utf8') ?? null))
        if (man !== null) kernelMan.set(miss[i]!.name, man)
      }
    }
    const patchReq: { key: S; path: S[] }[] = [], seenK = new Set<S>()
    for (const [name, man] of kernelMan) {
      const base = ['dsh', 'node_modules', ...name.split('/')]
      for (const rel of readBundlePatchPaths(man)) {
        const key = `${name}\u0000${rel}`
        if (!seenK.has(key)) {
          seenK.add(key)
          patchReq.push({ key, path: [...base, ...rel.replaceAll('\\', '/').split('/').filter((s) => s !== '' && s !== '.')] })
        }
      }
    }
    if (patchReq.length > 0) {
      const bufs = asarReadFiles(arc, patchReq.map((q) => q.path))
      for (let i = 0; i < patchReq.length; i++) kernelPatches.set(patchReq[i]!.key, bufs[i]?.toString('utf8') ?? null)
    }
  }
  const per = await mapPool(env.bundles, async (name): Pr<{ layer: BundleLayer | null; errs: S[] }> => {
    const errs: S[] = [], kMan = arc === null ? undefined : kernelMan.get(name)
    if (kMan !== undefined) return { layer: await assembleLayer(name, kMan, '', 'kernel', async (rel) => ({ path: '', text: kernelPatches.get(`${name}\u0000${rel}`) ?? null }), errs, `bundle ${name} says dsh.bundle.patch is invalid (in archive)`, 'but the desktop archive does not contain it'), errs }
    let dir: S | null = null, prov: BundleLayer['provenance'] = 'profile', man: unknown
    for (const { root, provenance } of roots) {
      const idx = byRoot?.get(root)?.get(name)
      if (idx !== undefined) {
        dir = idx.dir
        prov = provenance
        man = idx.manifest
        break
      }
      if (byRoot?.has(root)) continue
      const candidate = J(root, ...name.split('/')), text = await rt(J(candidate, 'package.json'))
      if (text !== null) {
        dir = candidate
        prov = provenance
        try { man = JSON.parse(text) } catch (e) { return { layer: null, errs: [`bundle ${name} package.json invalid JSON: ${errMsg(e)}`] } }
        break
      }
    }
    if (dir === null) return { layer: null, errs: [missingBundleMessage(name, { kernel: (env.kernelRoots ?? []).length > 0, inferred: (env.inferredRoots ?? []).length > 0 })] }
    const foundDir = dir
    return { layer: await assembleLayer(name, man, foundDir, prov, async (rel) => ({ path: J(foundDir, rel), text: await rt(J(foundDir, rel)) }), errs, `bundle ${name} declares a dsh.bundle.patch that is neither a string nor a list of strings`, 'but the file is not readable'), errs }
  })
  const layers: BundleLayer[] = []
  for (const item of per) {
    errors.push(...item.errs)
    if (item.layer !== null) layers.push(item.layer)
  }
  return { layers }
}

function kernelArchiveOf(env: EnvFingerprint): AnyAsarArchive | null {
  if (env.dshSource !== 'kernel-asar' || env.kernelProbe?.state !== 'read' || env.kernelProbe.path === null) return null
  const o = openAsarHeader(env.kernelProbe.path)
  return 'code' in o ? null : o
}

export const patchScopeOf = (rel: S): 'tree' | 'preset' => (rel.replaceAll('\\', '/').split('/').includes('presets') ? 'preset' : 'tree')
const bundlePatchField = (m: unknown): unknown => asRec(asRec(asRec(m)?.['dsh'])?.['bundle'])?.['patch']

export function readBundlePatchPaths(manifest: unknown): readonly S[] {
  const p = bundlePatchField(manifest)
  if (typeof p === 'string') return p === '' ? [] : [p]
  return Array.isArray(p) && p.every((x): x is S => typeof x === 'string' && x !== '') ? p : []
}

export const readBundlePatchPath = (m: unknown): S | null => readBundlePatchPaths(m)[0] ?? null
export const readVersion = (m: unknown): S | null => {
  const v = asRec(m)?.['version']
  return typeof v === 'string' ? v : null
}
export const loadPatchText = (p: S): Pr<S | null> => readTextOrNull(p)

export function declarerDirOf(src: S, layers: readonly Pick<BundleLayer, 'name' | 'dir'>[]): S | null {
  if (!src.startsWith('bundle:')) return null
  const rest = src.slice(7)
  let best: Pick<BundleLayer, 'name' | 'dir'> | null = null
  for (const l of layers) if ((rest === l.name || rest.startsWith(`${l.name}/`)) && (best === null || l.name.length > best.name.length)) best = l
  return best === null || best.dir === '' ? null : best.dir
}

export function nodeModulesSearchPath(fromDir: S): readonly S[] {
  const parts = fromDir.split(sep), dirs: S[] = []
  for (let i = parts.length - 1; i >= 0; i--) {
    if (parts[i] === 'node_modules') continue
    const prefix = parts.slice(0, i + 1).join(sep)
    if (prefix !== '') dirs.push(J(prefix, 'node_modules'))
  }
  return dirs
}

export async function resolveRows(env: EnvFingerprint, targets: readonly RowTarget[], ctx?: RowResolutionContext): Pr<readonly RowDeclaration[]> {
  const tree = ctx?.tree, io = tree ?? ioCaches(), roots = moduleRoots(env).map((e) => e.root)
  const flatC = new Map<S, Pr<ResMan | null>>(), decC = new Map<S, Pr<ResMan | null>>()
  const declarers = await findDeclarers(env, new Set(targets.map((t) => t.module)), { tree }), km = env.dshSource === 'kernel-asar' ? env.kernelManifests : undefined

  return mapPool(targets, async (t): Pr<RowDeclaration> => {
    const decBy = declarers.get(t.module), fk = km?.get(t.module)
    const mk = (manifest: unknown, version: S | null, unv = false): RowDeclaration => ({
      rowId: t.rowId, module: t.module, source: t.source, manifest, version,
      ...(unv ? { unverifiable: true } : {}), ...(decBy === undefined ? {} : { declaredBy: decBy }),
    })
    if (fk !== undefined) return mk(fk, readVersion(fk))
    if (km !== undefined && t.module.startsWith('@deepseek-ai/')) return mk(null, null, true)
    let res = await cached(flatC, t.module, () => resolveModMan(env.profileDir, t.module, roots, io.readText, tree?.byRoot, io.hasEntry))
    if (res === null && ctx !== undefined) {
      const real = await io.realpathCached(declarerDirOf(t.source, ctx.layers) ?? env.profileDir)
      res = t.module.startsWith('.') || isAbsolute(t.module)
        ? await resolveModMan(real, t.module, [], io.readText, tree?.byRoot, io.hasEntry)
        : await cached(decC, `${t.module}\u0000${real}`, () => resolveModMan(real, t.module, nodeModulesSearchPath(real), io.readText, tree?.byRoot, io.hasEntry))
    }
    return mk(res?.manifest ?? null, res?.version ?? null)
  })
}

export async function findDeclarers(env: EnvFingerprint, modules: ReadonlySet<S>, opts?: { readonly tree?: PackageTreeIndex }): Pr<ReadonlyMap<S, readonly InstallOrigin[]>> {
  const out = new Map<S, InstallOrigin[]>()
  if (modules.size === 0) return out
  const tree = opts?.tree, [pNm, sNm] = nmRoots(env)
  const [pm, inst] = tree !== undefined
    ? [tree.profileManifest, [...tree.profileInstalled, ...tree.sharedInstalled]]
    : await Promise.all([readMan(env.profileDir, readTextOrNull), Promise.all([listInstalled(pNm, readTextOrNull, false), listInstalled(sNm, readTextOrNull, false)]).then(([a, b]) => [...a.pkgs, ...b.pkgs])])
  const scan = (name: S, manifest: Rec, fields: readonly InstallOrigin['field'][]) => {
    const version = readVersion(manifest)
    for (const field of fields) {
      const rec = asRec(manifest[field])
      if (rec === null) continue
      for (const mod of Object.keys(rec)) {
        if (modules.has(mod) && !out.get(mod)?.some((o) => o.name === name && o.field === field)) pushBucket(out, mod, { name, version, field })
      }
    }
  }
  if (pm !== null) scan(String(pm['name'] ?? '(profile)'), pm, PROF_FIELDS)
  for (const p of inst) scan(p.name, p.manifest, INST_FIELDS)
  for (const b of out.values()) b.sort((a, x) => compareAscii(a.name, x.name) || compareAscii(a.field, x.field))
  return out
}

export async function findDuplicateCopies(env: EnvFingerprint, opts?: { readonly tree?: PackageTreeIndex }): Pr<readonly DuplicateCopy[]> {
  const tree = opts?.tree, [pNm, sNm] = nmRoots(env)
  const [pList, sList, nList] = tree !== undefined
    ? [tree.profileInstalled, tree.sharedInstalled, tree.nestedInstalled]
    : await listInstalled(pNm, readTextOrNull, true).then(async (p) => [p.pkgs, (await listInstalled(sNm, readTextOrNull, false)).pkgs, p.nested] as const)
  const bundles = new Set(env.bundles), copies = new Map<S, CopyLocation[]>()
  for (const [list, scope] of [[pList, 'profile'], [sList, 'shared'], [nList, 'nested']] as const) {
    for (const pkg of list) pushBucket(copies, pkg.name, { path: pkg.relativePath, version: readVersion(pkg.manifest), scope, ...(pkg.linked ? { linked: true } : {}) })
  }
  const out: DuplicateCopy[] = []
  for (const [name, list] of [...copies.entries()].sort(([a], [b]) => compareAscii(a, b))) {
    if (list.length < 2 || new Set(list.map((c) => c.version).filter((v): v is S => v !== null)).size < 2) continue
    out.push({ name, copies: [...list].sort((a, b) => compareAscii(a.path, b.path)), kind: 'different-versions', surface: bundles.has(name) || name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-') })
  }
  return out
}

const okDir = async (e: { isDirectory(): boolean; isSymbolicLink(): boolean }, dir: S) =>
  e.isDirectory() || (e.isSymbolicLink() && (await stat(dir).then((s) => s.isDirectory(), () => false)))
const readDirs = (root: S) => readdir(root, { withFileTypes: true }).catch(() => [])

async function listInstalled(root: S, rt: RText, withNested = false): Pr<{ pkgs: Installed[]; nested: Installed[] }> {
  const targets: Array<{ dir: S; name: S; linked: boolean }> = []
  await mapPool(await readDirs(root), async (e) => {
    if (e.name.startsWith('.')) return
    const dir = J(root, e.name), linked = e.isSymbolicLink()
    if (!e.name.startsWith('@')) {
      if (e.isDirectory() || linked) targets.push({ dir, name: e.name, linked })
      return
    }
    if (!(await okDir(e, dir))) return
    await mapPool(await readDirs(dir), async (c) => {
      if (c.isDirectory() || c.isSymbolicLink()) targets.push({ dir: J(dir, c.name), name: `${e.name}/${c.name}`, linked: c.isSymbolicLink() })
    })
  })
  const parts = root.split(/[\\/]/), idx = parts.lastIndexOf('profiles'), nested: Installed[] = []
  const pkgs = await mapPool(targets, async (t): Pr<Installed | null> => {
    const [man, sub] = await Promise.all([
      readMan(t.dir, rt),
      withNested ? listInstalled(J(t.dir, 'node_modules'), rt, false) : Promise.resolve(null),
    ])
    if (sub !== null && sub.pkgs.length > 0) nested.push(...sub.pkgs)
    if (man === null) return null
    const name = typeof man['name'] === 'string' && man['name'] !== '' ? man['name'] : t.name
    return { name, relativePath: [...(idx === -1 ? [] : parts.slice(idx)), ...name.split('/')].join('/'), dir: t.dir, manifest: man, linked: t.linked }
  })
  return { pkgs: pkgs.filter((p): p is Installed => p !== null), nested }
}

async function resolveModMan(
  profileDir: S, spec: S, roots: readonly S[], rt: RText,
  byRoot?: ReadonlyMap<S, ReadonlyMap<S, Installed>>, hasEnt?: HasEnt,
): Pr<ResMan | null> {
  const toRes = (t: S | null): ResMan | null => {
    const m = parseJson(t)
    return m === null ? null : { manifest: m, version: readVersion(m) }
  }
  if (spec.startsWith('.') || resolve(spec) === spec) {
    let cur = resolve(profileDir, spec)
    const stop = resolve(profileDir)
    for (let d = 0; d < 8 && cur !== stop; d++) {
      const t = await rt(J(cur, 'package.json'))
      if (t !== null) return toRes(t)
      const parent = dirname(cur)
      if (parent === cur) break
      cur = parent
    }
    return null
  }
  const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : (spec.split('/')[0] ?? spec)
  if (pkg.trim() === '' || pkg === '@') return null
  const parts = pkg.split('/')
  for (const root of roots) {
    const idx = byRoot?.get(root)?.get(pkg)
    if (idx !== undefined) return { manifest: idx.manifest, version: readVersion(idx.manifest) }
    if (byRoot?.has(root)) continue
    if (hasEnt !== undefined && !(await hasEnt(root, parts[0]!))) continue
    const t = await rt(J(root, ...parts, 'package.json'))
    if (t !== null) return toRes(t)
  }
  return null
}
