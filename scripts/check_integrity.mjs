#!/usr/bin/env node
/**
 * Workspace path & reference integrity checker (`dsh-triage`, R4).
 *
 * Zero third-party dependencies (Node built-ins only).
 * Validates:
 *   1. Root and workspace `package.json` (`bin`, `main`, `types`, `exports`, `files`, `node scripts/*.mjs`).
 *   2. `tsconfig*.json` (`extends`, `references`, `files`) and `.github/workflows/*.yml` (`node scripts/*.mjs`).
 *   3. Relative markdown links (`[text](path)`) in active root `*.md` and `docs/**` `.md` files (excluding `_archive/`).
 *   4. Zero dangling symlinks or unexpected `.tmp/` leftover directories.
 *
 * Usage:
 *   node scripts/check_integrity.mjs [--json] [--root <dir>]
 */
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, normalize, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function toPosix(p) {
  return p.replaceAll('\\', '/')
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function collectExportTargets(value, out = []) {
  if (typeof value === 'string') {
    out.push(value)
    return out
  }
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) collectExportTargets(child, out)
  }
  return out
}

function walkFiles(dir, predicate, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, predicate, out)
    else if (predicate(full, entry.name)) out.push(full)
  }
  return out
}

function findDanglingSymlinks(dir, rootDir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue
    const full = join(dir, entry.name)
    const lst = lstatSync(full)
    if (lst.isSymbolicLink()) {
      if (!existsSync(full)) out.push(toPosix(full.slice(rootDir.length + 1)))
      continue
    }
    if (lst.isDirectory()) findDanglingSymlinks(full, rootDir, out)
  }
  return out
}

function extractMarkdownLinks(markdown) {
  const links = []
  let inFence = false
  for (const rawLine of markdown.split(/\r?\n/)) {
    const trimmed = rawLine.trimStart()
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    // Strip inline code spans so literal examples like `[x](y)` in prose don't false-trigger.
    const line = rawLine.replace(/`[^`]*`/g, '')
    for (const match of line.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
      const inner = String(match[1] ?? '').trim()
      if (!inner) continue
      const target = inner.replace(/^<|>$/g, '').split(/\s+"/)[0].split('#')[0].trim()
      if (!target) continue
      if (/^(?:https?:|mailto:|data:|tel:)/i.test(target)) continue
      links.push(target)
    }
  }
  return links
}

export function checkWorkspaceIntegrity(rootDir = DEFAULT_ROOT) {
  const root = resolve(rootDir)
  const errors = []
  const checked = { manifests: 0, tsconfigs: 0, workflows: 0, markdownFiles: 0, markdownLinks: 0 }

  // 1. Root + workspace package.json manifests
  const pkgPaths = ['package.json']
  const pkgsDir = join(root, 'packages')
  if (existsSync(pkgsDir)) {
    for (const entry of readdirSync(pkgsDir, { withFileTypes: true })) {
      if (entry.isDirectory() && existsSync(join(pkgsDir, entry.name, 'package.json'))) {
        pkgPaths.push(`packages/${entry.name}/package.json`)
      }
    }
  }

  for (const relPkg of pkgPaths) {
    const absPkg = join(root, relPkg)
    const pkgDir = dirname(absPkg)
    const pkg = readJsonSafe(absPkg)
    if (pkg === null) {
      errors.push(`${relPkg}: invalid or unreadable JSON`)
      continue
    }
    checked.manifests += 1

    const checkPkgRel = (field, target) => {
      if (typeof target !== 'string' || target.length === 0) return
      const resolved = resolve(pkgDir, target)
      if (!existsSync(resolved)) errors.push(`${relPkg} (${field}): missing "${target}"`)
    }

    checkPkgRel('main', pkg.main)
    checkPkgRel('types', pkg.types)
    if (typeof pkg.bin === 'string') checkPkgRel('bin', pkg.bin)
    else if (pkg.bin && typeof pkg.bin === 'object') {
      for (const [k, v] of Object.entries(pkg.bin)) checkPkgRel(`bin.${k}`, v)
    }
    if (pkg.exports && typeof pkg.exports === 'object') {
      for (const target of collectExportTargets(pkg.exports)) checkPkgRel('exports', target)
    }
    if (Array.isArray(pkg.files)) {
      for (const entry of pkg.files) checkPkgRel('files', entry)
    }
    if (pkg.scripts && typeof pkg.scripts === 'object') {
      for (const [name, cmd] of Object.entries(pkg.scripts)) {
        if (typeof cmd !== 'string') continue
        for (const m of cmd.matchAll(/\bnode\s+(?:\.\/)?(scripts\/[^\s"'`&;|]+)/g)) {
          const target = m[1]
          if (!existsSync(join(root, target))) errors.push(`${relPkg} (scripts.${name}): missing "${target}"`)
        }
      }
    }
  }

  // 2. tsconfig*.json
  for (const relTs of ['tsconfig.json', 'tsconfig.base.json', 'tsconfig.tests.json']) {
    const absTs = join(root, relTs)
    if (!existsSync(absTs)) continue
    const cfg = readJsonSafe(absTs)
    if (cfg === null) {
      errors.push(`${relTs}: invalid JSON`)
      continue
    }
    checked.tsconfigs += 1
    if (typeof cfg.extends === 'string') {
      if (!existsSync(resolve(dirname(absTs), cfg.extends))) errors.push(`${relTs} (extends): missing "${cfg.extends}"`)
    }
    if (Array.isArray(cfg.references)) {
      for (const ref of cfg.references) {
        if (typeof ref?.path === 'string' && !existsSync(resolve(dirname(absTs), ref.path))) {
          errors.push(`${relTs} (references): missing "${ref.path}"`)
        }
      }
    }
    if (Array.isArray(cfg.files)) {
      for (const f of cfg.files) {
        if (typeof f === 'string' && !existsSync(resolve(dirname(absTs), f))) {
          errors.push(`${relTs} (files): missing "${f}"`)
        }
      }
    }
  }

  // 3. .github/workflows/*.yml
  const wfDir = join(root, '.github', 'workflows')
  if (existsSync(wfDir)) {
    for (const name of readdirSync(wfDir)) {
      if (!/\.ya?ml$/.test(name)) continue
      checked.workflows += 1
      const relWf = `.github/workflows/${name}`
      const text = readFileSync(join(wfDir, name), 'utf8')
      for (const m of text.matchAll(/\bnode\s+(?:\.\/)?(scripts\/[^\s"'`\\]+)/g)) {
        const target = m[1]
        if (!existsSync(join(root, target))) errors.push(`${relWf}: missing script "${target}"`)
      }
    }
  }

  // 4. Relative markdown links in active root *.md and docs/**/*.md
  const mdFiles = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.md')) mdFiles.push(join(root, entry.name))
  }
  walkFiles(join(root, 'docs'), (_full, name) => name.endsWith('.md'), mdFiles)

  for (const absMd of mdFiles) {
    checked.markdownFiles += 1
    const relMd = toPosix(absMd.slice(root.length + 1))
    const mdDir = dirname(absMd)
    const text = readFileSync(absMd, 'utf8')
    for (const target of extractMarkdownLinks(text)) {
      checked.markdownLinks += 1
      const resolved = resolve(mdDir, normalize(target))
      if (!existsSync(resolved)) {
        errors.push(`${relMd}: broken link "${target}"`)
      }
    }
  }

  // 5. Temp leftover & dangling symlinks
  const tmpDir = join(root, '.tmp')
  if (existsSync(tmpDir) && statSync(tmpDir).isDirectory()) {
    errors.push('.tmp: unexpected temporary directory exists at workspace root')
  }
  for (const sub of ['packages', 'scripts', 'tests', 'docs', 'data', '.github']) {
    for (const link of findDanglingSymlinks(join(root, sub), root)) {
      errors.push(`${link}: dangling symlink`)
    }
  }

  return { ok: errors.length === 0, checked, errors }
}

const isEntry = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntry) {
  const argv = process.argv.slice(2)
  const json = argv.includes('--json')
  const rootIdx = argv.indexOf('--root')
  const targetRoot = rootIdx !== -1 && argv[rootIdx + 1] ? resolve(argv[rootIdx + 1]) : DEFAULT_ROOT
  const result = checkWorkspaceIntegrity(targetRoot)
  if (json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  } else if (result.ok) {
    process.stdout.write(
      `INTEGRITY OK · ${result.checked.manifests} manifests · ${result.checked.tsconfigs} tsconfigs · ` +
        `${result.checked.workflows} workflows · ${result.checked.markdownFiles} md (${result.checked.markdownLinks} links)\n`,
    )
  } else {
    process.stderr.write(`INTEGRITY FAILED (${result.errors.length} issue(s)):\n`)
    for (const err of result.errors) process.stderr.write(`  - ${err}\n`)
  }
  process.exit(result.ok ? 0 : 1)
}
