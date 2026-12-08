/**
 * Mechanized static invariants (R2 / §2.3).
 *
 * Replaces prose rules in `AGENTS.md`, `PROJECT_RULES.md`, `.agents/rules/reproducibility.md`,
 * and `docs/08-conventions.md` with executable compile/static checks + negative-control self-tests.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))

export interface SourceEntry {
  path: string
  text: string
}

function walkTsOrMjs(relDir: string, ext: '.ts' | '.mjs'): SourceEntry[] {
  const start = join(ROOT, relDir)
  if (!existsSync(start)) return []
  const out: SourceEntry[] = []
  const visit = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue
      const rel = `${prefix}/${entry.name}`
      const full = join(dir, entry.name)
      if (entry.isDirectory()) visit(full, rel)
      else if (entry.isFile() && entry.name.endsWith(ext)) {
        out.push({ path: rel, text: readFileSync(full, 'utf8') })
      }
    }
  }
  visit(start, relDir)
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/** Strip line/block comments and string/template literals to avoid false positives in prose/messages. */
export function stripCommentsAndStrings(src: string): string {
  let out = ''
  let i = 0
  const n = src.length
  while (i < n) {
    const ch = src[i]
    const next = src[i + 1]
    if (ch === '/' && next === '/') {
      while (i < n && src[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i += 1
      i += 2
      out += ' '
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      i += 1
      while (i < n) {
        if (src[i] === '\\') {
          i += 2
          continue
        }
        if (src[i] === quote) {
          i += 1
          break
        }
        i += 1
      }
      out += '""'
      continue
    }
    out += ch
    i += 1
  }
  return out
}

/** Strip only comments while keeping string literals intact (for import specifier scanning). */
export function stripComments(src: string): string {
  let out = ''
  let i = 0
  const n = src.length
  while (i < n) {
    const ch = src[i]
    const next = src[i + 1]
    if (ch === '/' && next === '/') {
      while (i < n && src[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i += 1
      i += 2
      out += ' '
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch
      out += quote
      i += 1
      while (i < n) {
        const c = src[i] ?? ''
        out += c
        if (c === '\\') {
          out += src[i + 1] ?? ''
          i += 2
          continue
        }
        i += 1
        if (c === quote) break
      }
      continue
    }
    out += ch
    i += 1
  }
  return out
}

export function extractModuleSpecifiers(src: string): string[] {
  const clean = stripComments(src)
  const specs: string[] = []
  const staticImport = /^\s*(?:import|export)\s+(?:type\s+)?(?:[^'"`\n;]*?\bfrom\s*)?['"]([^'"]+)['"]/gm
  for (const m of clean.matchAll(staticImport)) {
    if (m[1] !== undefined) specs.push(m[1])
  }
  const dynamicImport = /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  for (const m of clean.matchAll(dynamicImport)) {
    if (m[1] !== undefined) specs.push(m[1])
  }
  return specs
}

const ALLOWED_CORE_FS_FILES = new Set(['env.ts', 'kernel-probe.ts', 'asar.ts', 'exemption.ts'])

export function findForbiddenCoreFsImports(entries: SourceEntry[]): string[] {
  const violations: string[] = []
  for (const entry of entries) {
    const file = basename(entry.path)
    if (ALLOWED_CORE_FS_FILES.has(file)) continue
    for (const spec of extractModuleSpecifiers(entry.text)) {
      if (spec === 'node:fs' || spec === 'node:fs/promises' || spec === 'fs' || spec === 'fs/promises') {
        violations.push(`${entry.path}: imports ${spec}`)
      }
    }
  }
  return violations
}

export function findWallClockOrRandomInCore(entries: SourceEntry[]): string[] {
  const violations: string[] = []
  for (const entry of entries) {
    const code = stripCommentsAndStrings(entry.text)
    if (/\bDate\.now\s*\(/.test(code)) violations.push(`${entry.path}: uses Date.now()`)
    if (/\bMath\.random\s*\(/.test(code)) violations.push(`${entry.path}: uses Math.random()`)
  }
  return violations
}

export function findLocaleCompare(entries: SourceEntry[]): string[] {
  const violations: string[] = []
  for (const entry of entries) {
    const code = stripCommentsAndStrings(entry.text)
    if (/\.localeCompare\s*\(/.test(code)) violations.push(`${entry.path}: uses localeCompare()`)
  }
  return violations
}

export function findTypeSafetyRegressions(entries: SourceEntry[]): string[] {
  const violations: string[] = []
  for (const entry of entries) {
    if (/@ts-ignore|@ts-expect-error/.test(entry.text)) {
      violations.push(`${entry.path}: contains @ts-ignore or @ts-expect-error`)
    }
    const code = stripCommentsAndStrings(entry.text)
    if (/:\s*any\b|\bas\s+any\b|<any>/.test(code)) {
      violations.push(`${entry.path}: contains explicit any`)
    }
    if (/\benum\s+[A-Za-z_]\w*\s*\{/.test(code)) {
      violations.push(`${entry.path}: uses non-erasable enum`)
    }
  }
  return violations
}

const NETWORK_MODULES = new Set(['node:http', 'node:https', 'node:net', 'node:dgram', 'node:tls', 'http', 'https', 'net', 'dgram', 'tls', 'undici', 'axios', 'node-fetch', 'got'])

export function findNetworkUsage(entries: SourceEntry[]): string[] {
  const violations: string[] = []
  for (const entry of entries) {
    for (const spec of extractModuleSpecifiers(entry.text)) {
      if (NETWORK_MODULES.has(spec)) violations.push(`${entry.path}: imports network module ${spec}`)
    }
    const code = stripCommentsAndStrings(entry.text)
    if (/\bfetch\s*\(|\bXMLHttpRequest\b/.test(code)) {
      violations.push(`${entry.path}: calls fetch/XMLHttpRequest`)
    }
  }
  return violations
}

export function findUnexpectedCoreDependencies(
  corePkgDeps: Record<string, string>,
  entries: SourceEntry[],
): string[] {
  const allowed = new Set(['semver', 'yaml'])
  const violations: string[] = []
  for (const dep of Object.keys(corePkgDeps)) {
    if (!allowed.has(dep)) violations.push(`packages/core/package.json: unexpected dependency "${dep}"`)
  }
  for (const entry of entries) {
    for (const spec of extractModuleSpecifiers(entry.text)) {
      if (spec.startsWith('node:') || spec.startsWith('./') || spec.startsWith('../')) continue
      const pkgName = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : (spec.split('/')[0] ?? spec)
      if (!allowed.has(pkgName)) {
        violations.push(`${entry.path}: imports disallowed 3rd-party module "${spec}"`)
      }
    }
  }
  return violations
}

export function findGateThirdPartyDeps(entries: SourceEntry[]): string[] {
  const violations: string[] = []
  for (const entry of entries) {
    for (const spec of extractModuleSpecifiers(entry.text)) {
      if (spec.startsWith('node:') || spec.startsWith('./') || spec.startsWith('../')) continue
      if (spec.includes('/dist/')) continue
      violations.push(`${entry.path}: gate script imports disallowed dependency "${spec}"`)
    }
  }
  return violations
}

test('core/src only imports node:fs inside env/kernel-probe/asar/exemption', () => {
  const coreEntries = walkTsOrMjs('packages/core/src', '.ts')
  assert.ok(coreEntries.length > 0)
  assert.deepEqual(findForbiddenCoreFsImports(coreEntries), [])
  // Negative control
  const mutated = findForbiddenCoreFsImports([{ path: 'packages/core/src/admission.ts', text: "import { readFileSync } from 'node:fs'\n" }])
  assert.equal(mutated.length, 1)
})

test('core/src contains zero Date.now() or Math.random() calls', () => {
  const coreEntries = walkTsOrMjs('packages/core/src', '.ts')
  assert.deepEqual(findWallClockOrRandomInCore(coreEntries), [])
  // Negative controls
  assert.equal(findWallClockOrRandomInCore([{ path: 'packages/core/src/verdict.ts', text: 'const t = Date.now()\n' }]).length, 1)
  assert.equal(findWallClockOrRandomInCore([{ path: 'packages/core/src/verdict.ts', text: 'const r = Math.random()\n' }]).length, 1)
})

test('deterministic paths contain zero localeCompare() calls', () => {
  const deterministicTargets: SourceEntry[] = [
    ...walkTsOrMjs('packages/core/src', '.ts'),
    ...['load.ts', 'audit-data.ts', 'badge.ts', 'index-source.ts']
      .map((name) => `packages/plugin/src/${name}`)
      .filter((rel) => existsSync(join(ROOT, rel)))
      .map((rel) => ({ path: rel, text: readFileSync(join(ROOT, rel), 'utf8') })),
    ...['packages/probe/src/exec.ts', 'packages/signals/src/local.ts']
      .filter((rel) => existsSync(join(ROOT, rel)))
      .map((rel) => ({ path: rel, text: readFileSync(join(ROOT, rel), 'utf8') })),
  ]
  assert.ok(deterministicTargets.length > 0)
  assert.deepEqual(findLocaleCompare(deterministicTargets), [])
  // Negative control
  const hits = findLocaleCompare([{ path: 'packages/core/src/verdict.ts', text: 'items.sort((a, b) => a.localeCompare(b))\n' }])
  assert.equal(hits.length, 1)
})

test('packages/*/src enforce erasableSyntaxOnly and zero any/@ts-ignore regressions', () => {
  const tsconfig = JSON.parse(readFileSync(join(ROOT, 'tsconfig.base.json'), 'utf8')) as {
    compilerOptions?: { strict?: boolean; noUncheckedIndexedAccess?: boolean; erasableSyntaxOnly?: boolean }
  }
  assert.equal(tsconfig.compilerOptions?.strict, true)
  assert.equal(tsconfig.compilerOptions?.noUncheckedIndexedAccess, true)
  assert.equal(tsconfig.compilerOptions?.erasableSyntaxOnly, true)

  const pkgSources = [
    ...walkTsOrMjs('packages/core/src', '.ts'),
    ...walkTsOrMjs('packages/signals/src', '.ts'),
    ...walkTsOrMjs('packages/probe/src', '.ts'),
    ...walkTsOrMjs('packages/plugin/src', '.ts'),
  ]
  assert.deepEqual(findTypeSafetyRegressions(pkgSources), [])
  // Negative controls
  assert.equal(findTypeSafetyRegressions([{ path: 'packages/core/src/x.ts', text: 'const x: any = 1\n' }]).length, 1)
  assert.equal(findTypeSafetyRegressions([{ path: 'packages/core/src/x.ts', text: '// @ts-ignore\nconst x = 1\n' }]).length, 1)
  assert.equal(findTypeSafetyRegressions([{ path: 'packages/core/src/x.ts', text: 'enum Kind { A }\n' }]).length, 1)
})

test('packages/core/src and outcomes import zero network clients', () => {
  const targets = [
    ...walkTsOrMjs('packages/core/src', '.ts'),
    ...walkTsOrMjs('packages/plugin/src/outcomes', '.ts'),
  ]
  assert.deepEqual(findNetworkUsage(targets), [])
  // Negative controls
  assert.equal(findNetworkUsage([{ path: 'packages/core/src/outcome.ts', text: "import https from 'node:https'\n" }]).length, 1)
  assert.equal(findNetworkUsage([{ path: 'packages/core/src/outcome.ts', text: 'void fetch("https://example.com")\n' }]).length, 1)
})

test('packages/core only declares and imports semver + yaml + node built-ins', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'packages/core/package.json'), 'utf8')) as {
    dependencies?: Record<string, string>
  }
  const coreEntries = walkTsOrMjs('packages/core/src', '.ts')
  assert.deepEqual(findUnexpectedCoreDependencies(pkg.dependencies ?? {}, coreEntries), [])
  // Negative controls
  assert.equal(findUnexpectedCoreDependencies({ semver: '^7.0.0', axios: '^1.0.0' }, []).length, 1)
  assert.equal(findUnexpectedCoreDependencies({}, [{ path: 'packages/core/src/x.ts', text: "import lodash from 'lodash'\n" }]).length, 1)
})

test('scripts/gate_*.mjs import zero third-party runtime dependencies', () => {
  const gateFiles = readdirSync(join(ROOT, 'scripts'))
    .filter((name) => /^gate_.*\.mjs$/.test(name))
    .sort()
    .map((name) => ({ path: `scripts/${name}`, text: readFileSync(join(ROOT, 'scripts', name), 'utf8') }))
  assert.ok(gateFiles.length >= 8)
  assert.deepEqual(findGateThirdPartyDeps(gateFiles), [])
  // Negative control
  assert.equal(findGateThirdPartyDeps([{ path: 'scripts/gate_fake.mjs', text: "import chalk from 'chalk'\n" }]).length, 1)
})

test('Rule 3 ablation guard: redaction and privacy gates handle empty roots and catch flattened home paths', async () => {
  const govScript = readFileSync(join(ROOT, 'scripts/gate_governance.mjs'), 'utf8')
  assert.ok(govScript.includes('[A-Za-z]-Users-'), 'gate_governance.mjs must catch flattened C-Users-<name> paths')
  const redactDist = join(ROOT, 'packages/core/dist/redact.js')
  if (existsSync(redactDist)) {
    const mod = await import(new URL(`file:///${redactDist.replace(/\\/g, '/')}`).href) as {
      redactPath: (value: string, roots: readonly string[]) => string
    }
    assert.equal(mod.redactPath('C:\\Users\\alice\\.dsh\\profiles\\p', []), 'C:\\Users\\alice\\.dsh\\profiles\\p')
    assert.equal(mod.redactPath('C:\\Users\\alice\\.dsh\\profiles\\p', ['C:\\Users\\alice']), '~\\.dsh\\profiles\\p')
  }
})
