/** Env fingerprint loader. */

import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { probeKernelArchive } from './kernel-probe.js'
import { type CoreError, type Result, compareAscii, err, errMsg, isRecord, ok, parseJson } from './result.js'
import type { DshSource, EnvFingerprint, InstalledPackage } from './types.js'

type S = string
export type LoadEnvInput = Readonly<{ dshHome?: S; profile?: S; nodeVersion?: S; platform?: S; arch?: S; anchorEntry?: S | null; asarPath?: S | null; skipKernelProbe?: boolean }>
export type ProfileManifest = Readonly<{ name: S | null; dependencies: readonly S[]; bundles: readonly S[] }>
export type KernelAnchor = Readonly<{ nodeModules: S | null; dshDir: S | null; source: DshSource; via: S | null }>

const UNRESOLVED: KernelAnchor = { nodeModules: null, dshDir: null, source: 'unresolved', via: null }, J = join

export const defaultDshHome = (env: NodeJS.ProcessEnv = process.env): S => {
  const c = env['DSH_HOME']
  return c !== undefined && c.trim() !== '' ? c : J(homedir(), '.dsh')
}
export const resolveProfileDir = (dshHome: S, profile: S): S => J(dshHome, 'profiles', profile)
export const profileDirOf = (profileDir: S): { readonly profileDir: S; readonly dshHome: S } => ({ profileDir, dshHome: dirname(dirname(profileDir)) })

export function kernelAnchorRoots(a: KernelAnchor): readonly S[] {
  const roots: S[] = []
  if (a.dshDir !== null) roots.push(J(a.dshDir, 'node_modules'))
  if (a.nodeModules !== null && !roots.includes(a.nodeModules)) roots.push(a.nodeModules)
  return roots
}
const norm = (v: S): S => v.replace(/[\\/]+$/, '').toLowerCase()
const sameRoot = (a: S | null, b: S): boolean => a !== null && norm(a) === norm(b)
const readErrno = (e: unknown): S | undefined => (e as NodeJS.ErrnoException).code

async function readPkgVer(dir: S): Promise<Result<S | null, CoreError>> {
  const path = J(dir, 'package.json')
  try {
    const p: unknown = parseJson(await readFile(path, 'utf8'))
    return isRecord(p) ? ok(typeof p['version'] === 'string' ? p['version'] : null) : err({ code: 'manifest-invalid', detail: 'package.json is not an object', path })
  } catch (e) {
    return readErrno(e) === 'ENOENT' ? err({ code: 'manifest-missing', detail: 'package.json not found', path }) : err({ code: 'io-error', detail: errMsg(e), path })
  }
}

async function firstPkgVer(roots: readonly S[], parts: readonly S[]): Promise<S | null> {
  for (const r of roots) {
    const res = await readPkgVer(J(r, ...parts))
    if (res.ok && res.value !== null) return res.value
  }
  return null
}

const DSH_PARTS = ['@deepseek-ai', 'dsh'] as const
const hasDsh = async (nm: S): Promise<boolean> => (await firstPkgVer([nm], DSH_PARTS)) !== null
const dirExists = (p: S): Promise<boolean> => stat(p).then((s) => s.isDirectory(), () => false)

export async function resolveKernelAnchor(input: { readonly anchorEntry?: S | null; readonly profileNodeModules?: S; readonly sharedNodeModules?: S; readonly profileNmExists?: boolean; readonly sharedNmExists?: boolean } = {}): Promise<KernelAnchor> {
  const known = new Set([input.profileNodeModules, input.sharedNodeModules].filter((v): v is S => typeof v === 'string' && v !== '').map(norm))
  const entry = input.anchorEntry === undefined ? process.argv[1] : input.anchorEntry
  if (typeof entry === 'string' && entry !== '') {
    let dir = dirname(entry)
    for (let d = 0; d < 40; d++) {
      const nm = J(dir, 'node_modules')
      if (await hasDsh(nm)) return { nodeModules: nm, dshDir: J(nm, '@deepseek-ai', 'dsh'), source: known.has(norm(nm)) ? 'inferred' : 'kernel', via: entry }
      const p = dirname(dir)
      if (p === dir) break
      dir = p
    }
  }
  for (const [nm, exists] of [[input.profileNodeModules, input.profileNmExists], [input.sharedNodeModules, input.sharedNmExists]] as const) {
    if (nm !== undefined && exists !== false && (await hasDsh(nm))) return { nodeModules: nm, dshDir: J(nm, '@deepseek-ai', 'dsh'), source: 'inferred', via: nm }
  }
  return UNRESOLVED
}

export function parseProfileManifest(raw: unknown): Result<ProfileManifest, CoreError> {
  if (!isRecord(raw)) return err({ code: 'manifest-invalid', detail: 'profile package.json is not an object' })
  const deps = raw['dependencies'], dsh = isRecord(raw['dsh']) ? raw['dsh'] : null, prof = dsh !== null && isRecord(dsh['profile']) ? dsh['profile'] : null
  const rawB = prof?.['bundles']
  return ok({
    name: typeof raw['name'] === 'string' ? raw['name'] : null,
    dependencies: isRecord(deps) ? Object.keys(deps).sort(compareAscii) : [],
    bundles: Array.isArray(rawB) ? rawB.filter((e): e is S => typeof e === 'string') : [],
  })
}

export async function loadEnv(input: LoadEnvInput = {}): Promise<Result<EnvFingerprint, CoreError>> {
  const dshHome = input.dshHome ?? defaultDshHome(), profile = input.profile ?? 'web', profileDir = resolveProfileDir(dshHome, profile), pkgPath = J(profileDir, 'package.json')
  let text: S
  try { text = await readFile(pkgPath, 'utf8') } catch (e) {
    return readErrno(e) === 'ENOENT' ? err({ code: 'profile-not-found', detail: `no profile manifest under ${profileDir}`, path: profileDir }) : err({ code: 'io-error', detail: errMsg(e), path: profileDir })
  }
  let parsed: unknown
  try { parsed = parseJson(text) } catch (e) { return err({ code: 'manifest-invalid', detail: errMsg(e), path: pkgPath }) }
  const man = parseProfileManifest(parsed)
  if (!man.ok) return man

  const sharedNm = J(dshHome, 'profiles', 'node_modules'), profileNm = J(profileDir, 'node_modules')
  const kernel = probeKernelArchive({ asarPath: input.asarPath ?? null, dshHome, disabled: input.skipKernelProbe === true })
  const kVer = kernel.probe.state === 'read' && typeof kernel.manifest?.['version'] === 'string' ? String(kernel.manifest['version']).trim() : null
  const [pNmOk, sNmOk] = await Promise.all([dirExists(profileNm), dirExists(sharedNm)])
  const anchor = await resolveKernelAnchor({ anchorEntry: input.anchorEntry, profileNodeModules: profileNm, sharedNodeModules: sharedNm, profileNmExists: pNmOk, sharedNmExists: sNmOk })
  const kRoots = anchor.source === 'kernel' ? kernelAnchorRoots(anchor) : []
  const infRoots: { root: S; provenance: 'profile' | 'shared' }[] =
    anchor.source === 'inferred' && anchor.dshDir !== null ? [{ root: J(anchor.dshDir, 'node_modules'), provenance: sameRoot(anchor.nodeModules, profileNm) ? 'profile' : 'shared' }] : []
  const paths = [...kRoots, ...infRoots.map((e) => e.root), ...(pNmOk ? [profileNm] : []), ...(sNmOk ? [sharedNm] : [])]
  const [runtime, installed] = await Promise.all([
    kVer !== null ? Promise.resolve(kVer) : firstPkgVer(paths, DSH_PARTS),
    readInstalled(man.value, paths),
  ])
  return ok({
    dsh: runtime, node: input.nodeVersion ?? process.versions.node, platform: input.platform ?? process.platform, arch: input.arch ?? process.arch,
    profile, profileDir, bundles: man.value.bundles, installed,
    dshSource: runtime === null ? 'unresolved' : kVer !== null ? 'kernel-asar' : anchor.source,
    kernelRoots: kRoots, ...(infRoots.length === 0 ? {} : { inferredRoots: infRoots }), kernelProbe: kernel.probe,
    kernelManifests: kVer !== null ? kernel.packages : undefined,
  })
}

async function readInstalled(man: ProfileManifest, roots: readonly S[]): Promise<readonly InstalledPackage[]> {
  const names = [...new Set([...man.dependencies, ...man.bundles, '@deepseek-ai/dsh'])].sort(compareAscii)
  if (roots.length === 0) return names.map((name): InstalledPackage => ({ name, version: null }))
  return Promise.all(names.map(async (name): Promise<InstalledPackage> => ({ name, version: await firstPkgVer(roots, name.split('/')) })))
}
