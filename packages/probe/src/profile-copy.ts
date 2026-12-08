/** Sandbox profile copier. */

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'

type S = string
export type ProfileCopyResult = Readonly<{ copied: readonly S[]; missing: readonly S[] }>
export type LocalDependencyTarget = Readonly<{ name: S; spec: S; field: S; target: S }>

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const
const WORKSPACE_FILE = 'pnpm-workspace.yaml', J = join
const isFile = (p: S): boolean => { try { return statSync(p).isFile() } catch { return false } }
const isObj = (v: unknown): v is Record<S, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

export function copyProfileDeclarations(input: { readonly sourceDir: S; readonly targetDir: S; readonly files: readonly S[] }): ProfileCopyResult {
  mkdirSync(input.targetDir, { recursive: true })
  const copied: S[] = [], missing: S[] = []
  for (const file of input.files) {
    const src = J(input.sourceDir, file)
    if (!isFile(src)) missing.push(file)
    else {
      copyFileSync(src, J(input.targetDir, file))
      copied.push(file)
    }
  }
  return { copied, missing }
}

export function localDependencyTargets(manifest: unknown, profileDir: S): readonly LocalDependencyTarget[] {
  if (!isObj(manifest)) return []
  const found: LocalDependencyTarget[] = []
  for (const field of DEPENDENCY_FIELDS) {
    const block = manifest[field]
    if (!isObj(block)) continue
    for (const [name, value] of Object.entries(block)) {
      if (typeof value !== 'string') continue
      const spec = value.trim(), prefix = spec.startsWith('link:') ? 'link:' : spec.startsWith('file:') ? 'file:' : null
      if (prefix === null) continue
      const raw = spec.slice(prefix.length).trim()
      if (raw !== '') found.push({ name, spec, field, target: isAbsolute(raw) ? resolve(raw) : resolve(profileDir, raw) })
    }
  }
  return found
}

export const danglingLocalDependencies = (targets: readonly LocalDependencyTarget[]): readonly LocalDependencyTarget[] =>
  targets.filter((t) => {
    try {
      statSync(t.target)
      return false
    } catch { return true }
  })

export function readProfileManifest(profileDir: S): unknown {
  const path = J(profileDir, 'package.json')
  if (!isFile(path)) return null
  try { return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) } catch { return null }
}

export const copiedFilesPresent = (input: { readonly targetDir: S; readonly files: readonly S[] }): readonly S[] => input.files.filter((file) => existsSync(J(input.targetDir, file)))

export function applySandboxBuildPolicy(input: { readonly targetDir: S; readonly copiedFiles: readonly S[] }): 'source' | 'sandbox' {
  if (input.copiedFiles.includes(WORKSPACE_FILE)) return 'source'
  writeFileSync(J(input.targetDir, WORKSPACE_FILE), '# written by dsh-triage probe (T-304): do not fail the install over unapproved builds.\nstrictDepBuilds: false\n', 'utf8')
  return 'sandbox'
}
