/** Desktop `app.asar` probe. */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, win32 } from 'node:path'
import { asarReadManifest, openKernelAsar } from './asar.js'
import { parseJson } from './result.js'
import type { KernelProbe } from './types.js'

type S = string
export type KernelDiscoveryInput = Readonly<{ platform?: NodeJS.Platform; installLocations?: readonly S[]; executables?: readonly S[]; onDefaultDiscovery?: () => void }>
export type KernelProbeInput = Readonly<{ asarPath?: S | null; dshHome?: S; readonly disabled?: boolean; discovery?: KernelDiscoveryInput }>
export type KernelProbeResult = Readonly<{ probe: KernelProbe; manifest: Record<S, unknown> | null; packages: ReadonlyMap<S, Record<S, unknown>> }>

const EMPTY_PKGS = new Map<S, Record<S, unknown>>(), J = join, ex = existsSync
const probeFail = (state: 'absent' | 'unreadable', path: S | null, detail: S | null, runtimeJsonVersion: S | null): KernelProbeResult => ({
  probe: { state, path, detail, runtimeJsonVersion, disagrees: false }, manifest: null, packages: EMPTY_PKGS,
})
const NONE = probeFail('absent', null, null, null)
const UNINSTALL_KEYS = [
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
] as const

const stripQuotes = (raw: S): S => {
  const t = raw.trim()
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1).trim() : t
}
const stripIcon = (raw: S): S => {
  const v = stripQuotes(raw), c = v.lastIndexOf(',')
  return stripQuotes(c !== -1 && /^\d+$/.test(v.slice(c + 1).trim()) ? v.slice(0, c) : v)
}

export function parseUninstallEntries(output: S): S[] {
  const locs: S[] = []
  let dn: S | null = null, il: S | null = null, di: S | null = null
  const flush = (): void => {
    if (dn === null || !/deepseek harness/i.test(dn)) return
    const dir = il !== null ? stripQuotes(il) : di !== null ? win32.dirname(stripIcon(di)) : ''
    if (dir !== '') locs.push(dir)
  }
  for (const line of output.split(/\r?\n/)) {
    if (/^HKEY_/i.test(line)) {
      flush()
      dn = il = di = null
      continue
    }
    const m = /^\s+(.+?)\s{2,}REG_[A-Z_]+\s{2,}(.*)$/.exec(line)
    if (m === null) continue
    if (m[1] === 'DisplayName') dn = m[2] ?? ''
    else if (m[1] === 'InstallLocation') il = m[2] ?? ''
    else if (m[1] === 'DisplayIcon') di = m[2] ?? ''
  }
  flush()
  return locs
}

const winQuery = (cmd: S, args: readonly S[], timeout: number, maxBuffer?: number): S | null => {
  if (process.platform !== 'win32') return null
  try { return execFileSync(cmd, args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer }) } catch { return null }
}

function windowsCandidates(discovery: KernelDiscoveryInput | undefined): S[] {
  if ((discovery?.platform ?? process.platform) !== 'win32') return []
  discovery?.onDefaultDiscovery?.()
  const locs = discovery?.installLocations ?? UNINSTALL_KEYS.flatMap((k) => parseUninstallEntries(winQuery('reg.exe', ['query', k, '/s'], 2500, 8 * 1024 * 1024) ?? ''))
  const exes = discovery?.executables ?? ['dsh', 'dsh.cmd'].flatMap((n) => (winQuery('where.exe', [n], 2000) ?? '').split(/\r?\n/).map(stripQuotes).filter(Boolean))
  const found: S[] = [], add = (c: S) => { if (ex(c) && !found.includes(c)) found.push(c) }
  for (const l of locs) {
    const t = stripQuotes(l)
    if (t !== '') add(J(t, 'resources', 'app.asar'))
  }
  for (const exe of exes) {
    let dir = dirname(stripQuotes(exe))
    if (stripQuotes(exe) === '') continue
    for (let hop = 0; hop <= 3; hop++) {
      const c = J(dir, 'resources', 'app.asar'), p = dirname(dir)
      if (ex(c)) {
        add(c)
        break
      }
      if (p === dir) break
      dir = p
    }
  }
  return found
}

function candidatePaths(input: KernelProbeInput, allowDiscovery: boolean): S[] {
  const exp = (input.asarPath ?? '').trim() || (process.env['DSH_TRIAGE_ASAR'] ?? '').trim()
  if (exp !== '') return [exp]
  const paths = [process.env['LOCALAPPDATA'] ? J(process.env['LOCALAPPDATA'], 'Programs') : '', process.env['PROGRAMFILES'] ?? ''].filter(Boolean).map((b) => J(b, 'DeepSeek Harness', 'resources', 'app.asar'))
  if (allowDiscovery && !paths.some(ex)) for (const d of windowsCandidates(input.discovery)) if (!paths.includes(d)) paths.push(d)
  return paths
}

function readRuntimeJsonVersion(dshHome: S | undefined): S | null {
  if (!dshHome) return null
  const root = J(dshHome, 'dsh-runtimes')
  let entries: S[]
  try { entries = readdirSync(root) } catch { return null }
  for (const e of entries) {
    try {
      const p: unknown = parseJson(readFileSync(J(root, e, 'runtime.json'), 'utf8'))
      const v = p !== null && typeof p === 'object' ? (p as Record<S, unknown>)['desktopVersion'] : null
      if (typeof v === 'string' && v.trim() !== '') return v.trim()
    } catch {}
  }
  return null
}

export function probeKernelArchive(input: KernelProbeInput = {}): KernelProbeResult {
  if (input.disabled === true) return NONE
  const rjv = readRuntimeJsonVersion(input.dshHome)
  const exp = ((input.asarPath ?? '').trim() || (process.env['DSH_TRIAGE_ASAR'] ?? '').trim()) !== ''
  const homeOv = (process.env['DSH_HOME'] ?? '').trim() !== ''
  const acctHome = !input.dshHome || resolve(input.dshHome).toLowerCase() === resolve(J(homedir(), '.dsh')).toLowerCase()
  const allow = !exp && !homeOv && acctHome
  if (!exp && !allow) return probeFail('absent', null, "the home is not this account's default, so the desktop archive is not probed", rjv)
  const existing = candidatePaths(input, allow).find((p) => existsSync(p))
  if (existing === undefined) return probeFail('absent', null, null, rjv)
  const opened = openKernelAsar(existing)
  if ('code' in opened) return probeFail('unreadable', existing, `${opened.code}: ${opened.detail}`, rjv)
  const { archive: parsed, packages } = opened
  const manifest = packages.get('@deepseek-ai/dsh') ?? asarReadManifest(parsed, ['dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'])
  if (manifest === null) return probeFail('unreadable', existing, 'no dsh package.json inside the archive', rjv)
  const ver = typeof manifest['version'] === 'string' ? manifest['version'].trim() : ''
  return { probe: { state: 'read', path: existing, detail: null, runtimeJsonVersion: rjv, disagrees: rjv !== null && ver !== '' && rjv !== ver }, manifest, packages }
}

export const asarDirectoryOf = (path: string): string => dirname(path)
