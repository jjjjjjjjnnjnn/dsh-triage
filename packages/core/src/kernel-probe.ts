/**
 * R101: probing the desktop shell's `app.asar` for the kernel version (M14-C1 / C4 / C5).
 *
 * WHY A SEPARATE MODULE: `env.ts` is the only file in `core` that touches the filesystem, and M14 adds a
 * different kind of read (a single 213 MB image, parsed by `asar.ts`). Keeping the "which copy do we
 * believe" decision in one small pure-ish function is what makes N1–N7 testable without a desktop install.
 *
 * ORDER (M14-C1, extended by M19): an explicit path wins (`DSH_TRIAGE_ASAR` is only for tests/probes),
 * then the two documented desktop locations, then — on Windows and only for the real account home — the
 * bounded discovery (uninstall registry entries named `DeepSeek Harness`, and the directories above a
 * `dsh` launcher found by `where`). Nothing is guessed; a discovered path must exist to be read (M19-C4),
 * and `runtime.json` is read only to record a disagreement (M14-C5), never as a version source.
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import { asarKernelPackages, asarReadManifest, parseAsarArchive } from './asar.js'
import type { KernelProbe } from './types.js'

/**
 * M19: inputs for the bounded Windows discovery. Production leaves these unset and the probe runs
 * `reg query` / `where`; tests inject the same shapes so every negative control can run on a machine
 * that has no custom desktop install and cannot write to the real registry (M19-C3, N1–N7).
 */
export interface KernelDiscoveryInput {
  /** Defaults to `process.platform`; only `win32` discovers anything (M19-C6). */
  readonly platform?: NodeJS.Platform
  /**
   * Directories named by an uninstall entry's `InstallLocation` (or the parent of `DisplayIcon`).
   * Providing this list replaces the registry read — it never merges with it.
   */
  readonly installLocations?: readonly string[]
  /** Launcher paths as `where dsh` / `where dsh.cmd` would print them. Replaces the `where` run. */
  readonly executables?: readonly string[]
  /** Called once when default discovery actually runs; N7 proves a fixture home never calls it. */
  readonly onDefaultDiscovery?: () => void
}

export interface KernelProbeInput {
  /** Explicit archive path; tests use this, production picks it up from the desktop layout. */
  readonly asarPath?: string | null
  /** `~/.dsh`, already resolved by the caller. */
  readonly dshHome?: string
  /** Skip the filesystem walk entirely (tests, and callers that must stay hermetically offline). */
  readonly disabled?: boolean
  /** Test/CLI seam for the bounded Windows discovery (M19). */
  readonly discovery?: KernelDiscoveryInput
}

export interface KernelProbeResult {
  readonly probe: KernelProbe
  /** Manifest of `@deepseek-ai/dsh` from the archive, or `null`. */
  readonly manifest: Record<string, unknown> | null
  /** Every `@deepseek-ai/*` manifest in the kernel scope; empty when the archive was not read (M14-C3). */
  readonly packages: ReadonlyMap<string, Record<string, unknown>>
}

const NONE: KernelProbeResult = {
  probe: { state: 'absent', path: null, detail: null, runtimeJsonVersion: null, disagrees: false },
  manifest: null,
  packages: new Map(),
}

/** The two real desktop locations, then bounded discovery, plus the env override that tests and probes use. */
function candidatePaths(input: KernelProbeInput, allowDefaultDiscovery: boolean): string[] {
  const explicit = (input.asarPath ?? '').trim()
  if (explicit !== '') return [explicit]
  const fromEnv = (process.env['DSH_TRIAGE_ASAR'] ?? '').trim()
  if (fromEnv !== '') return [fromEnv]

  const paths: string[] = []
  const programFiles = process.env['LOCALAPPDATA'] ?? ''
  if (programFiles !== '') {
    paths.push(join(programFiles, 'Programs', 'DeepSeek Harness', 'resources', 'app.asar'))
  }
  const programFilesX86 = process.env['PROGRAMFILES'] ?? ''
  if (programFilesX86 !== '') {
    paths.push(join(programFilesX86, 'DeepSeek Harness', 'resources', 'app.asar'))
  }
  /*
   * M19-C3: only when neither documented location exists do we look further, and only on Windows.
   * Keeping the two standard paths first and untouched is C2; a custom install is an addition, never
   * a replacement. The discovered candidates were already filtered by `existsSync` (C4), so an
   * entry pointing at a missing directory adds nothing and the result stays `absent` (N5).
   */
  if (allowDefaultDiscovery && !paths.some((path) => existsSync(path))) {
    for (const discovered of discoveredWindowsCandidates(input.discovery)) {
      if (!paths.includes(discovered)) paths.push(discovered)
    }
  }
  return paths
}

/** How many parent directories a launcher path is walked up (M19-C3: "最多 3 层"). Hop 0 is its own directory. */
const MAX_LAUNCHER_ANCESTORS = 3

/** Registry values are sometimes quoted; do not let the quotes become part of a path. */
function stripQuotes(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

/** `DisplayIcon` may carry an icon index (`C:\app\app.exe,0`); take the path half. */
function stripIconIndex(raw: string): string {
  let value = stripQuotes(raw)
  const comma = value.lastIndexOf(',')
  if (comma !== -1 && /^\d+$/.test(value.slice(comma + 1).trim())) {
    value = value.slice(0, comma).trim()
  }
  return stripQuotes(value)
}

/**
 * M19-C3: bounded discovery. Two sources only — the uninstall registry entries whose `DisplayName`
 * says `DeepSeek Harness`, and the directories above the `dsh` launcher that `where` found. No drive
 * letters are scanned and no user directory is walked.
 */
function discoveredWindowsCandidates(discovery: KernelDiscoveryInput | undefined): string[] {
  const platform = discovery?.platform ?? process.platform
  if (platform !== 'win32') return []
  discovery?.onDefaultDiscovery?.()

  const installLocations = discovery?.installLocations ?? readWindowsInstallLocations()
  const executables = discovery?.executables ?? readWindowsDshExecutables()
  const found: string[] = []
  const addIfPresent = (candidate: string): void => {
    if (existsSync(candidate) && !found.includes(candidate)) found.push(candidate)
  }

  for (const location of installLocations) {
    const directory = stripQuotes(location)
    if (directory === '') continue
    addIfPresent(join(directory, 'resources', 'app.asar'))
  }
  for (const executable of executables) {
    const file = stripQuotes(executable)
    if (file === '') continue
    let directory = dirname(file)
    for (let hop = 0; hop <= MAX_LAUNCHER_ANCESTORS; hop += 1) {
      const candidate = join(directory, 'resources', 'app.asar')
      if (existsSync(candidate)) {
        addIfPresent(candidate)
        break
      }
      const parent = dirname(directory)
      if (parent === directory) break
      directory = parent
    }
  }
  return found
}

const UNINSTALL_KEYS = [
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
] as const

interface UninstallEntry {
  displayName: string | null
  installLocation: string | null
  displayIcon: string | null
}

function emptyUninstallEntry(): UninstallEntry {
  return { displayName: null, installLocation: null, displayIcon: null }
}

/**
 * Read only the three `Uninstall` hives and only the fields M19 allows: `DisplayName`,
 * `InstallLocation`, `DisplayIcon`. Everything else in the output is ignored.
 */
function readWindowsInstallLocations(): string[] {
  if (process.platform !== 'win32') return []
  const locations: string[] = []
  for (const key of UNINSTALL_KEYS) {
    let output: string
    try {
      output = execFileSync('reg.exe', ['query', key, '/s'], {
        encoding: 'utf8',
        timeout: 2500,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      })
    } catch {
      continue
    }
    locations.push(...parseUninstallEntries(output))
  }
  return locations
}

export function parseUninstallEntries(output: string): string[] {
  const locations: string[] = []
  let entry = emptyUninstallEntry()
  const flush = (): void => {
    if (entry.displayName === null || !/deepseek harness/i.test(entry.displayName)) return
    const directory =
      entry.installLocation !== null
        ? stripQuotes(entry.installLocation)
        : entry.displayIcon !== null
          ? dirname(stripIconIndex(entry.displayIcon))
          : ''
    if (directory !== '') locations.push(directory)
  }
  for (const line of output.split(/\r?\n/)) {
    if (/^HKEY_/i.test(line)) {
      flush()
      entry = emptyUninstallEntry()
      continue
    }
    const match = /^\s+(.+?)\s{2,}REG_[A-Z_]+\s{2,}(.*)$/.exec(line)
    if (match === null) continue
    const name = match[1] ?? ''
    const value = match[2] ?? ''
    if (name === 'DisplayName') entry.displayName = value
    else if (name === 'InstallLocation') entry.installLocation = value
    else if (name === 'DisplayIcon') entry.displayIcon = value
  }
  flush()
  return locations
}

/** `where dsh` / `where dsh.cmd`; an exit code of 1 means "not found", which is not an error here. */
function readWindowsDshExecutables(): string[] {
  if (process.platform !== 'win32') return []
  const executables: string[] = []
  for (const name of ['dsh', 'dsh.cmd']) {
    let output: string
    try {
      output = execFileSync('where.exe', [name], {
        encoding: 'utf8',
        timeout: 2000,
        windowsHide: true,
      })
    } catch {
      continue
    }
    for (const line of output.split(/\r?\n/)) {
      const path = stripQuotes(line)
      if (path !== '') executables.push(path)
    }
  }
  return executables
}

/** `desktopVersion` out of `~/.dsh/dsh-runtimes/<name>/runtime.json`, recorded only (M14-C5). */
function readRuntimeJsonVersion(dshHome: string | undefined): string | null {
  if (dshHome === undefined || dshHome === '') return null
  const root = join(dshHome, 'dsh-runtimes')
  if (!existsSync(root)) return null
  let entries: string[]
  try {
    entries = readdirSync(root)
  } catch {
    return null
  }
  for (const entry of entries) {
    const file = join(root, entry, 'runtime.json')
    if (!existsSync(file)) continue
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (parsed !== null && typeof parsed === 'object') {
        const version = (parsed as Record<string, unknown>)['desktopVersion']
        if (typeof version === 'string' && version.trim() !== '') return version.trim()
      }
    } catch {
      continue
    }
  }
  return null
}

/**
 * Read the kernel's manifests out of the desktop archive.
 *
 * SCOPING (added after the first attempt broke eight existing tests): the probe only looks at this machine's
 * desktop shell when the profile being judged lives under the DEFAULT home. A caller that points `DSH_HOME`
 * at a fixture (every peer test, the probe sandbox, a CI run) must not have its answer changed by an archive
 * that has nothing to do with that profile — otherwise "the runtime is 0.2.2-rc.1" becomes true of a temp
 * directory holding fake packages. Callers that DO want the archive on a custom home pass `asarPath` or set
 * `DSH_TRIAGE_ASAR`.
 *
 * A present-but-broken archive is `unreadable`, never "absent" — the distinction matters because
 * `unreadable` means "we know there is a kernel and we could not see it", which is a worse honest answer
 * than silently falling back (M14-C4/N5).
 */
export function probeKernelArchive(input: KernelProbeInput = {}): KernelProbeResult {
  if (input.disabled === true) return NONE

  const runtimeJsonVersion = readRuntimeJsonVersion(input.dshHome)
  /*
   * SCOPING (see SCOPING above): default-path discovery only applies to a REAL desktop install. Two
   * signals must both say so:
   *   1. nobody overrode the home (`$DSH_HOME` unset) — every fixture and CI run pins it, and
   *      `os.homedir()` itself follows `$USERPROFILE`, so comparing paths is not enough;
   *   2. the resolved home is the account's own `~/.dsh`.
   * `disagrees` below uses the same rule for `runtime.json`. M19-C5: the bounded Windows discovery
   * lives inside this branch too, so a fixture home never reads the registry or runs `where` (N7).
   */
  const explicit = (input.asarPath ?? '').trim() !== '' || (process.env['DSH_TRIAGE_ASAR'] ?? '').trim() !== ''
  const homeOverridden = (process.env['DSH_HOME'] ?? '').trim() !== ''
  const isAccountHome =
    input.dshHome === undefined ||
    input.dshHome === '' ||
    resolve(input.dshHome).toLowerCase() === resolve(join(homedir(), '.dsh')).toLowerCase()
  const allowDefaultDiscovery = !explicit && !homeOverridden && isAccountHome
  if (!explicit && !allowDefaultDiscovery) {
    return {
      probe: {
        state: 'absent',
        path: null,
        detail: 'the home is not this account\'s default, so the desktop archive is not probed',
        runtimeJsonVersion,
        disagrees: false,
      },
      manifest: null,
      packages: new Map(),
    }
  }
  const candidates = candidatePaths(input, allowDefaultDiscovery)
  const existing = candidates.find((path) => existsSync(path))
  if (existing === undefined) {
    return {
      probe: { state: 'absent', path: null, detail: null, runtimeJsonVersion, disagrees: false },
      manifest: null,
      packages: new Map(),
    }
  }

  let buffer: Buffer
  try {
    buffer = readFileSync(existing)
  } catch (error) {
    return {
      probe: {
        state: 'unreadable',
        path: existing,
        detail: error instanceof Error ? error.message : String(error),
        runtimeJsonVersion,
        disagrees: false,
      },
      manifest: null,
      packages: new Map(),
    }
  }

  const parsed = parseAsarArchive(buffer)
  if ('code' in parsed) {
    return {
      probe: { state: 'unreadable', path: existing, detail: `${parsed.code}: ${parsed.detail}`, runtimeJsonVersion, disagrees: false },
      manifest: null,
      packages: new Map(),
    }
  }

  const manifest = asarReadManifest(parsed, ['dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'])
  if (manifest === null) {
    return {
      probe: { state: 'unreadable', path: existing, detail: 'no dsh package.json inside the archive', runtimeJsonVersion, disagrees: false },
      manifest: null,
      packages: new Map(),
    }
  }

  const version = typeof manifest['version'] === 'string' ? manifest['version'].trim() : ''
  const packages = asarKernelPackages(parsed)
  return {
    probe: {
      state: 'read',
      path: existing,
      detail: null,
      runtimeJsonVersion,
      // Both are kept, neither is chosen (M14-C5/N7).
      disagrees: runtimeJsonVersion !== null && version !== '' && runtimeJsonVersion !== version,
    },
    manifest,
    packages,
  }
}

/** The archive's parent directory, for messages that must name where we looked. */
export function asarDirectoryOf(path: string): string {
  return dirname(path)
}
