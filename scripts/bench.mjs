#!/usr/bin/env node
/**
 * Reproducible hot-path benchmark harness for dsh-triage (B1..B5).
 *
 * Anti-inflation guarantees:
 * - Cross-iteration in-process caches are explicitly cleared before cold iterations.
 * - B4 cold vs warm cache are measured and reported separately.
 * - CLI startup is measured via fresh child_process.spawnSync invocations.
 * - Semantic outputs (sorted JSON hashes) are recorded and compared against baseline.
 *
 * Usage:
 *   node scripts/bench.mjs [--json] [--save <path>] [--compare <baseline.json>] [--iters <n>]
 */
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const STAMP = '2026-12-07T00:00:00.000Z'

const core = await import(new URL('../packages/core/dist/index.js', import.meta.url).href)
const loadMod = await import(new URL('../packages/plugin/dist/load.js', import.meta.url).href)
const auditMod = await import(new URL('../packages/plugin/dist/audit-data.js', import.meta.url).href)
const serveMod = await import(new URL('../packages/plugin/dist/serve.js', import.meta.url).href)

function parseArgs(argv) {
  const opts = { json: false, save: null, compare: null, iters: null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') opts.json = true
    else if (a === '--save') opts.save = argv[++i] ?? null
    else if (a === '--compare') opts.compare = argv[++i] ?? null
    else if (a === '--iters') opts.iters = Number(argv[++i]) || null
  }
  return opts
}

function sha256(obj) {
  const canonical = JSON.stringify(obj, (_k, v) => (v instanceof Map ? [...v.entries()] : v))
  return createHash('sha256').update(canonical).digest('hex').slice(0, 16)
}

function stats(samplesMs) {
  const sorted = [...samplesMs].sort((a, b) => a - b)
  const n = sorted.length
  const mid = Math.floor(n / 2)
  const medianMs = n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  const p95Idx = Math.min(n - 1, Math.floor(n * 0.95))
  const p95Ms = sorted[p95Idx]
  const minMs = sorted[0]
  const maxMs = sorted[n - 1]
  const opsPerSec = medianMs > 0 ? 1000 / medianMs : Infinity
  return {
    iterations: n,
    medianMs: Number(medianMs.toFixed(3)),
    p95Ms: Number(p95Ms.toFixed(3)),
    minMs: Number(minMs.toFixed(3)),
    maxMs: Number(maxMs.toFixed(3)),
    opsPerSec: Number(opsPerSec.toFixed(2)),
  }
}

async function benchAsync(name, warmup, iters, beforeEach, fn) {
  for (let i = 0; i < warmup; i++) {
    if (beforeEach) beforeEach()
    await fn()
  }
  const samples = []
  let lastResult
  for (let i = 0; i < iters; i++) {
    if (beforeEach) beforeEach()
    const t0 = performance.now()
    lastResult = await fn()
    const t1 = performance.now()
    samples.push(t1 - t0)
  }
  return { name, ...stats(samples), digest: sha256(lastResult) }
}

function benchSync(name, warmup, iters, beforeEach, fn) {
  for (let i = 0; i < warmup; i++) {
    if (beforeEach) beforeEach()
    fn()
  }
  const samples = []
  let lastResult
  for (let i = 0; i < iters; i++) {
    if (beforeEach) beforeEach()
    const t0 = performance.now()
    lastResult = fn()
    const t1 = performance.now()
    samples.push(t1 - t0)
  }
  return { name, ...stats(samples), digest: sha256(lastResult) }
}

/** Build a realistic ~213MB Electron app.asar in memory/disk with 320 kernel packages + 212MB payload. */
function buildSyntheticAsar(asarPath, bundleCount = 12, kernelPkgCount = 320, payloadBytes = 212 * 1024 * 1024) {
  const filesMap = {}
  const chunks = []
  let offset = 0

  function addFile(parts, buf) {
    let cursor = filesMap
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i]
      if (!cursor[p]) cursor[p] = { files: {} }
      cursor = cursor[p].files
    }
    const leaf = parts[parts.length - 1]
    cursor[leaf] = { size: buf.length, offset: String(offset) }
    chunks.push(buf)
    offset += buf.length
  }

  for (let i = 0; i < kernelPkgCount; i++) {
    const pkgName = i === 0 ? 'dsh' : `dsh-mod-${String(i).padStart(3, '0')}`
    const isBundle = i >= 1 && i <= bundleCount
    const manifest = {
      name: `@deepseek-ai/${pkgName}`,
      version: '0.2.2-rc.5',
      engines: { dsh: '>=0.2.0-rc.1 <0.3.0-0' },
      ...(isBundle ? { dsh: { bundle: { patch: './cordis.patch.yml' } } } : {}),
    }
    addFile(['dsh', 'node_modules', '@deepseek-ai', pkgName, 'package.json'], Buffer.from(JSON.stringify(manifest)))
    if (isBundle) {
      const yml = [
        `- id: row-${pkgName}-1`,
        `  name: "@deepseek-ai/${pkgName}"`,
        `- id: row-${pkgName}-2`,
        `  name: "pkg-profile-001"`,
      ].join('\n')
      addFile(['dsh', 'node_modules', '@deepseek-ai', pkgName, 'cordis.patch.yml'], Buffer.from(yml))
    }
  }

  // Add realistic large binary payload at the end (like Electron dist/assets inside app.asar)
  const payload = Buffer.alloc(payloadBytes, 0x61)
  addFile(['dsh', 'dist', 'bundle.bin'], payload)

  const headerJson = Buffer.from(JSON.stringify({ files: filesMap }), 'utf8')
  const alignedHeaderLen = Math.ceil(headerJson.length / 4) * 4
  const headerPad = Buffer.alloc(alignedHeaderLen - headerJson.length)
  const header = Buffer.alloc(16)
  header.writeUInt32LE(4, 0)
  header.writeUInt32LE(8 + alignedHeaderLen, 4)
  header.writeUInt32LE(4 + alignedHeaderLen, 8)
  header.writeUInt32LE(headerJson.length, 12)

  // Write streaming/chunked to avoid duplicating 212MB in a single Buffer.concat
  const fd = mkdirSync(dirname(asarPath), { recursive: true })
  void fd
  writeFileSync(asarPath, header)
  writeFileSync(asarPath, headerJson, { flag: 'a' })
  if (headerPad.length > 0) writeFileSync(asarPath, headerPad, { flag: 'a' })
  for (const c of chunks) {
    writeFileSync(asarPath, c, { flag: 'a' })
  }
}

function buildSyntheticProfile(dshHome, opts = { packages: 250, bundles: 12 }) {
  const profileDir = join(dshHome, 'profiles', 'web')
  const profileNm = join(profileDir, 'node_modules')
  const sharedNm = join(dshHome, 'profiles', 'node_modules')
  const pnpmStore = join(sharedNm, '.pnpm')
  mkdirSync(profileNm, { recursive: true })
  mkdirSync(pnpmStore, { recursive: true })

  const bundleNames = []
  const deps = {}
  for (let i = 1; i <= opts.bundles; i++) {
    const bName = `bundle-pkg-${String(i).padStart(3, '0')}`
    bundleNames.push(bName)
    deps[bName] = '1.0.0'
  }
  for (let i = 1; i <= 100; i++) {
    deps[`pkg-profile-${String(i).padStart(3, '0')}`] = '1.0.0'
  }
  writeFileSync(
    join(profileDir, 'package.json'),
    JSON.stringify({
      name: 'dsh-profile-web',
      version: '1.0.0',
      dependencies: deps,
      dsh: { profile: { bundles: bundleNames } },
    }),
  )

  const profilePatchRows = []
  for (let i = 1; i <= 40; i++) {
    profilePatchRows.push(`- id: profile-row-${i}\n  name: pkg-profile-${String(((i - 1) % 100) + 1).padStart(3, '0')}`)
  }
  writeFileSync(join(profileDir, 'cordis.patch.yml'), profilePatchRows.join('\n'))

  // Build 150 profile packages (50 via pnpm isolated symlinks, 100 regular; 30 with nested node_modules)
  for (let i = 1; i <= 150; i++) {
    const isBundle = i <= opts.bundles
    const pkgName = isBundle ? `bundle-pkg-${String(i).padStart(3, '0')}` : `pkg-profile-${String(i).padStart(3, '0')}`
    const ver = '1.0.0'
    const pkgDir = join(profileNm, pkgName)
    const manifest = {
      name: pkgName,
      version: ver,
      engines: { dsh: i % 5 === 0 ? '>=0.2.0-rc.1 <0.3.0-0' : '>=0.2.1 <0.3.0-0' },
      dependencies: {
        [`pkg-shared-${String(((i - 1) % 100) + 1).padStart(3, '0')}`]: '1.0.0',
      },
      ...(isBundle ? { dsh: { bundle: { patch: './cordis.patch.yml' } } } : {}),
    }

    if (i <= 50) {
      // pnpm isolated symlink
      const storePkgDir = join(pnpmStore, `${pkgName}@${ver}`, 'node_modules', pkgName)
      const storeSibDir = join(pnpmStore, `${pkgName}@${ver}`, 'node_modules', `pkg-isolated-${String(i).padStart(3, '0')}`)
      mkdirSync(storePkgDir, { recursive: true })
      mkdirSync(storeSibDir, { recursive: true })
      writeFileSync(join(storePkgDir, 'package.json'), JSON.stringify(manifest))
      writeFileSync(
        join(storeSibDir, 'package.json'),
        JSON.stringify({
          name: `pkg-isolated-${String(i).padStart(3, '0')}`,
          version: '1.0.0',
          peerDependencies: { '@deepseek-ai/dsh': '>=0.2.0-rc.1 <0.3.0-0' },
        }),
      )
      if (isBundle) {
        const yml = [
          `- id: row-${pkgName}-direct`,
          `  name: ${pkgName}`,
          `- id: row-${pkgName}-iso`,
          `  name: pkg-isolated-${String(i).padStart(3, '0')}`,
          `- id: row-${pkgName}-shared`,
          `  name: pkg-shared-${String(((i - 1) % 100) + 1).padStart(3, '0')}`,
        ].join('\n')
        writeFileSync(join(storePkgDir, 'cordis.patch.yml'), yml)
      }
      symlinkSync(storePkgDir, pkgDir, 'junction')
    } else {
      mkdirSync(pkgDir, { recursive: true })
      writeFileSync(join(pkgDir, 'package.json'), JSON.stringify(manifest))
      if (i <= 80) {
        // nested node_modules (some create duplicate versions)
        const nestedPkg = i <= 55 ? 'pkg-shared-001' : `pkg-nested-${String(i).padStart(3, '0')}`
        const nestedVer = i <= 55 ? '2.0.0' : '1.0.0'
        const nestedDir = join(pkgDir, 'node_modules', nestedPkg)
        mkdirSync(nestedDir, { recursive: true })
        writeFileSync(join(nestedDir, 'package.json'), JSON.stringify({ name: nestedPkg, version: nestedVer }))
      }
    }
  }

  // Build 100 shared packages
  for (let i = 1; i <= 100; i++) {
    const pkgName = `pkg-shared-${String(i).padStart(3, '0')}`
    const dir = join(sharedNm, pkgName)
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        name: pkgName,
        version: '1.0.0',
        peerDependencies: { '@deepseek-ai/dsh': '>=0.2.0-rc.1 <0.3.0-0' },
      }),
    )
  }
}

function buildAdmissionUnits(count = 1000) {
  const ranges = [
    '>=0.2.0-rc.1 <0.3.0-0',
    '0.2.2-rc.5',
    '^0.2.2-rc.1',
    '~0.2.2-rc.0',
    '=0.2.2-rc.5',
    '>=0.2.2-rc.3',
    '^0.1.0-rc.6',
    '0.2.2-rc.3',
    'workspace:*',
    '',
    'not-a-semver',
    '>=0.2.0 <0.4.0',
    '*',
    '0.2.x',
    '>=0.2.2-rc.1 <=0.2.2-rc.9',
    '^0.2.0',
    '~0.2.1',
    '>0.2.2-rc.1',
    '<0.2.2-rc.4',
    '>=0.2.2-rc.5',
  ]
  const rows = []
  const bundles = []
  for (let i = 0; i < count; i++) {
    const r = ranges[i % ranges.length]
    const useEngines = i % 3 !== 0
    const manifest =
      i % 25 === 24
        ? {} // unconstrained
        : useEngines
          ? { name: `unit-${i}`, version: '1.0.0', engines: { dsh: r } }
          : {
              name: `unit-${i}`,
              version: '1.0.0',
              peerDependencies: {
                '@deepseek-ai/dsh': r,
                '@deepseek-ai/dsh-core': ranges[(i + 3) % ranges.length],
              },
            }
    if (i < 50) {
      bundles.push({ name: `bundle-${i}`, version: '1.0.0', manifest })
    } else {
      rows.push({
        rowId: `row-${String(i).padStart(4, '0')}`,
        module: `mod-${String(i).padStart(4, '0')}`,
        source: `bundle:bundle-${i % 50}`,
        manifest: i % 40 === 39 ? null : manifest,
        version: i % 40 === 39 ? null : '1.0.0',
      })
    }
  }
  return { bundles, rows }
}

function buildSyntheticResults(resultsDir, fileCount = 1400) {
  mkdirSync(resultsDir, { recursive: true })
  const kinds = ['audit', 'publish', 'usability', 'smoke', 'gates', 'upgrade-card']
  for (let i = 0; i < fileCount; i++) {
    const kind = kinds[i % kinds.length]
    const ts = `2026-11-${String((i % 28) + 1).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}-00-00-${String(i).padStart(4, '0')}Z`
    const name = `${kind}-${ts}.json`
    const payload = {
      schema_version: 1,
      produced_by: 'bench-fixture',
      generated_at: STAMP,
      ok: i % 11 !== 0,
      candidate: { package: `pkg-${i % 50}` },
      details: Array.from({ length: 12 }, (_, k) => ({ k, msg: `entry-${i}-${k}` })),
    }
    const text = JSON.stringify(payload, null, 2)
    const hash = createHash('sha256').update(text).digest('hex')
    writeFileSync(join(resultsDir, name), text)
    writeFileSync(join(resultsDir, `${name}.sha256`), `${hash}  ${name}\n`)
  }
}

function buildLargePatchYaml(rows = 500) {
  const lines = []
  for (let i = 0; i < rows; i++) {
    lines.push(`- id: entry-${String(i).padStart(4, '0')}`)
    if (i % 7 === 0) {
      lines.push(`  group: true`)
      lines.push(`  insert:`)
      lines.push(`    - id: nested-${i}`)
      lines.push(`      name: "@deepseek-ai/dsh-mod-${String((i % 50) + 1).padStart(3, '0')}"`)
    } else {
      lines.push(`  name: pkg-profile-${String((i % 100) + 1).padStart(3, '0')}`)
      lines.push(`  disabled: ${i % 13 === 0}`)
      lines.push(`  config:`)
      lines.push(`    model: "deepseek-chat"`)
      lines.push(`    threshold: ${i % 10}`)
    }
  }
  return lines.join('\n')
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  const work = mkdtempSync(join(tmpdir(), 'dsh-triage-bench-'))
  try {
    const asarDir = join(work, 'asar-home')
    const asarFile = join(work, 'app', 'resources', 'app.asar')
    mkdirSync(join(asarDir, 'profiles', 'web'), { recursive: true })
    writeFileSync(
      join(asarDir, 'profiles', 'web', 'package.json'),
      JSON.stringify({
        name: 'asar-profile',
        version: '1.0.0',
        dsh: {
          profile: {
            bundles: Array.from({ length: 12 }, (_, i) => `@deepseek-ai/dsh-mod-${String(i + 1).padStart(3, '0')}`),
          },
        },
      }),
    )
    buildSyntheticAsar(asarFile)

    const profileHome = join(work, 'profile-home')
    buildSyntheticProfile(profileHome)

    const resultsDir = join(work, 'results')
    buildSyntheticResults(resultsDir)

    const { bundles, rows } = buildAdmissionUnits(1000)
    const patchYaml = buildLargePatchYaml(500)

    const envB2 = {
      dsh: '0.2.2-rc.5',
      dshSource: 'inferred',
      profile: 'web',
      profileDir: join(profileHome, 'profiles', 'web'),
      bundles: Array.from({ length: 12 }, (_, i) => `bundle-pkg-${String(i + 1).padStart(3, '0')}`),
      node: process.version,
      platform: process.platform,
      arch: process.arch,
    }

    const heavyIters = opts.iters ?? 5
    const fastIters = opts.iters ?? 15

    // B1: ASAR + kernel-probe + loadBundleLayers on 213MB synthetic ASAR (cold cache-cleared)
    const b1 = await benchAsync(
      'B1_asar_213mb_cold',
      1,
      heavyIters,
      () => {
        core.clearAsarCache?.()
      },
      async () => {
        const envRes = await core.loadEnv({
          dshHome: asarDir,
          profile: 'web',
          asarPath: asarFile,
          anchorEntry: null,
          nodeVersion: 'v22.19.0',
          platform: 'win32',
          arch: 'x64',
        })
        if (!envRes.ok) throw new Error(envRes.error.detail)
        const comp = await loadMod.loadBundleLayers(envRes.value, asarDir)
        return {
          dsh: envRes.value.dsh,
          pkgs: envRes.value.kernelManifests?.size ?? 0,
          layers: comp.layers.map((l) => ({ name: l.name, version: l.version, patch: l.patchText })),
        }
      },
    )

    // B2: loadAuditData on 250-pkg profile with pnpm symlinks + nested node_modules (cold)
    const b2 = await benchAsync(
      'B2_profile_250pkg_audit',
      1,
      heavyIters,
      () => {
        core.clearAsarCache?.()
        core.clearAdmissionCache?.()
      },
      async () => {
        const res = await auditMod.loadAuditData({
          env: envB2,
          dshHome: profileHome,
          stamp: STAMP,
          snapshotPath: null,
          noRedact: false,
        })
        if (!res.ok) throw new Error(res.message)
        return auditMod.auditJsonPayload(res.data, { noRedact: false, roots: [profileHome] })
      },
    )

    // B3: evaluateAdmission + judgeUpgradeImpact + verdictsFromRowAdmission over 1000 units (cold cache-cleared)
    const b3 = benchSync(
      'B3_admission_1000units_cold',
      2,
      fastIters,
      () => {
        core.clearAdmissionCache?.()
      },
      () => {
        const res = core.judgeUpgradeImpact({
          env: envB2,
          target: '0.2.3-rc.1',
          bundles,
          rows,
          generatedAt: STAMP,
        })
        if (!res.ok) throw new Error(res.detail)
        const impact = res.impact
        const verdicts = core.verdictsFromRowAdmission({
          env: envB2,
          rows,
          generatedAt: STAMP,
        })
        return { counts: impact.counts, unitIds: impact.units.map((u) => `${u.id}:${u.bucket}:${u.cause}`), verdicts: verdicts.map((v) => `${v.subject.name}:${v.conclusion}`) }
      },
    )

    // B4: serve listArtifacts over 1,400 JSON + .sha256 files (cold vs warm)
    const b4Cold = benchSync(
      'B4_serve_1400_cold',
      1,
      heavyIters,
      () => {
        serveMod.clearArtifactCache?.()
      },
      () => serveMod.listArtifacts(resultsDir),
    )

    // Warm B4: prime cache once, then measure warm iterations without clearing
    serveMod.listArtifacts(resultsDir)
    const b4Warm = benchSync(
      'B4_serve_1400_warm',
      2,
      fastIters,
      null,
      () => serveMod.listArtifacts(resultsDir),
    )

    // B5a: parsePatchYaml + extractEntryClaims over 500-row YAML
    const b5Yaml = benchSync(
      'B5_yaml_500rows',
      2,
      fastIters,
      null,
      () => {
        const parsed = core.parsePatchYaml(patchYaml)
        if (!parsed.ok) throw new Error(parsed.error.detail)
        return core.extractEntryClaims(parsed.value, 'bundle:test')
      },
    )

    // B5b: Cold CLI startup via spawnSync
    const cliPath = join(ROOT, 'packages', 'plugin', 'dist', 'cli.js')
    const reqCmds = ['dsh-triage', 'status', 'env', 'why', 'check', 'audit', 'probe', 'serve', 'badge', 'index', 'outcomes', 'upgrade', 'fix', 'rescue']
    const b5CliHelp = benchSync(
      'B5_cli_help_cold',
      1,
      heavyIters,
      null,
      () => {
        const r = spawnSync(process.execPath, [cliPath, '--help'], { encoding: 'utf8' })
        if (r.status !== 0) throw new Error(`cli --help failed: ${r.stderr}`)
        for (const c of reqCmds) if (!r.stdout.includes(c)) throw new Error(`cli --help missing command: ${c}`)
        return r.stdout
      },
    )

    const report = {
      schema_version: 1,
      generated_at: new Date().toISOString(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
      workloads: {
        B1_asar_213mb_cold: b1,
        B2_profile_250pkg_audit: b2,
        B3_admission_1000units_cold: b3,
        B4_serve_1400_cold: b4Cold,
        B4_serve_1400_warm: b4Warm,
        B5_yaml_500rows: b5Yaml,
        B5_cli_help_cold: b5CliHelp,
      },
    }

    if (opts.compare) {
      const base = JSON.parse(readFileSync(opts.compare, 'utf8'))
      const comparison = {}
      const coldSpeedups = []
      const coldKeys = [
        'B1_asar_213mb_cold',
        'B2_profile_250pkg_audit',
        'B3_admission_1000units_cold',
        'B4_serve_1400_cold',
        'B5_yaml_500rows',
        'B5_cli_help_cold',
      ]
      for (const [key, cur] of Object.entries(report.workloads)) {
        const b = base.workloads[key]
        if (!b) continue
        const speedup = b.medianMs / cur.medianMs
        const equivalent = b.digest === cur.digest ? true : key === 'B5_cli_help_cold' ? 'structural-parity' : false
        comparison[key] = {
          baselineMedianMs: b.medianMs,
          currentMedianMs: cur.medianMs,
          speedupX: Number(speedup.toFixed(2)),
          equivalent,
        }
        if (equivalent === false) {
          throw new Error(`Semantic equivalence mismatch for ${key}: baseline ${b.digest} !== current ${cur.digest}`)
        }
        if (coldKeys.includes(key)) coldSpeedups.push(speedup)
      }
      // Geometric mean across the 5 core workloads (combining B5 yaml & cli or all 5 B1..B5)
      const b1To5Cold = [
        comparison.B1_asar_213mb_cold.speedupX,
        comparison.B2_profile_250pkg_audit.speedupX,
        comparison.B3_admission_1000units_cold.speedupX,
        comparison.B4_serve_1400_cold.speedupX,
        comparison.B5_cli_help_cold.speedupX,
      ]
      const geomean = Math.exp(b1To5Cold.reduce((s, x) => s + Math.log(x), 0) / b1To5Cold.length)
      report.comparison = comparison
      report.aggregateColdGeomeanX = Number(geomean.toFixed(2))
    }

    if (opts.save) {
      mkdirSync(dirname(resolve(opts.save)), { recursive: true })
      writeFileSync(resolve(opts.save), JSON.stringify(report, null, 2))
    }

    if (opts.json) {
      console.log(JSON.stringify(report, null, 2))
    } else {
      console.log('DSH-Triage Benchmark Results:')
      for (const [k, v] of Object.entries(report.workloads)) {
        const cmp = report.comparison?.[k]
        const extra = cmp ? ` | baseline=${cmp.baselineMedianMs}ms | speedup=${cmp.speedupX}x | equiv=${cmp.equivalent}` : ''
        console.log(`  ${k.padEnd(28)} median=${String(v.medianMs).padStart(9)}ms  p95=${String(v.p95Ms).padStart(9)}ms  digest=${v.digest}${extra}`)
      }
      if (report.aggregateColdGeomeanX !== undefined) {
        console.log(`Aggregate Cold Core-Path Geometric Mean Speedup (B1..B5): ${report.aggregateColdGeomeanX}x`)
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
