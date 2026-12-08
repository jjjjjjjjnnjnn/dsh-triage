/**
 * 1-to-1 Property Tests for ASAR Parsing, Kernel Probe, Env Fingerprinting, Composition & Row Resolution.
 * Covers BUG-012 .. BUG-022 <-> PROP-012 .. PROP-022.
 */

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  asarKernelPackages,
  asarReadFile,
  asarReadManifest,
  extractEntryClaims,
  extractPresetDeclarations,
  findEntryIdCollisions,
  parseAsarArchive,
  parsePatchYaml,
  rowTargets,
  verdictsFromRowAdmission,
  type EnvFingerprint,
} from '@dsh-triage/core'
import { loadEnv, resolveKernelAnchor } from '../../packages/core/dist/env.js'
import { parseUninstallEntries, probeKernelArchive } from '../../packages/core/dist/kernel-probe.js'
import {
  declarerDirOf,
  loadBundleLayers,
  missingBundleMessage,
  nodeModulesSearchPath,
  readBundlePatchPaths,
  resolveRows,
} from '../../packages/plugin/dist/load.js'
import { buildAsarBuffer, forAll, genAsarCorruption, genSemver, genYamlPatch } from './harness.ts'

const STAMP = '2026-12-07T00:00:00.000Z'

test('PROP-012 (BUG-012): ASAR container parses offline via Buffer and malformed images yield typed AsarError without throwing', () => {
  forAll(
    2012,
    120,
    genAsarCorruption(),
    (corrupt) => {
      const parsed = parseAsarArchive(corrupt)
      assert.ok('code' in parsed || 'header' in parsed)
    },
    'PROP-012-corrupt',
  )

  forAll(
    2013,
    40,
    genSemver(true),
    (ver) => {
      const asar = buildAsarBuffer([
        {
          path: ['dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'],
          content: JSON.stringify({ name: '@deepseek-ai/dsh', version: ver }),
        },
        {
          path: ['dsh', 'node_modules', '@deepseek-ai', 'dsh-base', 'package.json'],
          content: JSON.stringify({ name: '@deepseek-ai/dsh-base', version: ver }),
        },
      ])
      const parsed = parseAsarArchive(asar)
      assert.equal('code' in parsed, false)
      if ('code' in parsed) return
      const pkgs = asarKernelPackages(parsed)
      assert.equal(pkgs.get('@deepseek-ai/dsh')?.['version'], ver)
      assert.equal(pkgs.get('@deepseek-ai/dsh-base')?.['version'], ver)
    },
    'PROP-012-valid',
  )
})

test('PROP-013 (BUG-013): ASAR bounds safety rejects OOB/negative/overflow offsets and reads 0-byte entries', () => {
  const baseAsar = buildAsarBuffer([
    { path: ['nonempty.txt'], content: 'hello' },
    { path: ['empty.txt'], content: Buffer.alloc(0) },
  ])
  const parsed = parseAsarArchive(baseAsar)
  assert.equal('code' in parsed, false)
  if ('code' in parsed) return

  assert.equal(asarReadFile(parsed, ['nonempty.txt'])?.toString('utf8'), 'hello')
  assert.equal(asarReadFile(parsed, ['missing.txt']), null)

  // Construct an ASAR with malicious OOB and negative offsets in header JSON
  const maliciousHeader = JSON.stringify({
    files: {
      oob: { size: 100, offset: '999999' },
      neg: { size: 4, offset: '-10' },
      overflow: { size: Number.MAX_SAFE_INTEGER, offset: String(Number.MAX_SAFE_INTEGER) },
      negSize: { size: -1, offset: '0' },
    },
  })
  const hBuf = Buffer.from(maliciousHeader, 'utf8')
  const aligned = Math.ceil((16 + hBuf.length) / 4) * 4
  const malImg = Buffer.alloc(aligned + 8)
  malImg.writeUInt32LE(hBuf.length, 12)
  hBuf.copy(malImg, 16)
  const malParsed = parseAsarArchive(malImg)
  assert.equal('code' in malParsed, false)
  if (!('code' in malParsed)) {
    assert.equal(asarReadFile(malParsed, ['oob']), null)
    assert.equal(asarReadFile(malParsed, ['overflow']), null)
    assert.equal(asarReadFile(malParsed, ['negSize']), null)
    assert.equal(asarReadFile(malParsed, ['neg']), null)
  }

  const zeroEntry = asarReadFile(parsed, ['empty.txt'])
  assert.ok(Buffer.isBuffer(zeroEntry) && zeroEntry.length === 0)
})

test('PROP-014 (BUG-014): kernel-asar uses same-source manifests & marks missing @deepseek-ai/* as unverifiable, not missing/blocked', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsht-prop-m14-'))
  try {
    const profileDir = join(root, 'profiles', 'desktop')
    const sharedCache = join(root, 'profiles', 'node_modules', '@deepseek-ai')
    mkdirSync(join(sharedCache, 'dsh'), { recursive: true })
    mkdirSync(join(sharedCache, 'dsh-tools'), { recursive: true })
    mkdirSync(profileDir, { recursive: true })

    // Stale 0.1.0-rc.6 in shared cache
    writeFileSync(join(sharedCache, 'dsh', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.1.0-rc.6' }))
    writeFileSync(
      join(sharedCache, 'dsh-tools', 'package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh-tools', version: '0.1.0-rc.6', peerDependencies: { '@deepseek-ai/dsh': '0.1.0-rc.6' } }),
    )
    writeFileSync(join(profileDir, 'package.json'), JSON.stringify({ name: 'desktop', dsh: { profile: { bundles: [] } } }))

    const asarFile = join(root, 'app.asar')
    writeFileSync(
      asarFile,
      buildAsarBuffer([
        { path: ['dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'], content: JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.2-rc.1' }) },
        {
          path: ['dsh', 'node_modules', '@deepseek-ai', 'dsh-tools', 'package.json'],
          content: JSON.stringify({ name: '@deepseek-ai/dsh-tools', version: '0.2.2-rc.1', peerDependencies: { '@deepseek-ai/dsh': '0.2.2-rc.1' } }),
        },
      ]),
    )

    const envRes = await loadEnv({ dshHome: root, profile: 'desktop', asarPath: asarFile, anchorEntry: null })
    assert.equal(envRes.ok, true)
    if (!envRes.ok) return
    assert.equal(envRes.value.dsh, '0.2.2-rc.1')
    assert.equal(envRes.value.dshSource, 'kernel-asar')

    const rows = await resolveRows(envRes.value, [
      { rowId: 'tools', module: '@deepseek-ai/dsh-tools', source: 'patch:profile' },
      { rowId: 'absent-kernel', module: '@deepseek-ai/dsh-not-in-asar', source: 'patch:profile' },
      { rowId: 'absent-user', module: 'third-party-missing', source: 'patch:profile' },
    ])
    const verdicts = verdictsFromRowAdmission({ env: envRes.value, rows, generatedAt: STAMP })
    // dsh-tools came from asar with 0.2.2-rc.1 -> admitted -> silent (not blocked!)
    assert.equal(verdicts.find((v) => v.subject.name === '@deepseek-ai/dsh-tools'), undefined)
    // absent kernel package -> unverifiable (never missing)
    const unv = verdicts.find((v) => v.subject.name === '@deepseek-ai/dsh-not-in-asar')
    assert.equal(unv?.conclusion, 'unknown')
    assert.ok(unv?.reasons.some((r) => r.messageId === 'admission.row-unverifiable'))
    // absent third-party -> missing
    const miss = verdicts.find((v) => v.subject.name === 'third-party-missing')
    assert.equal(miss?.conclusion, 'unknown')
    assert.ok(miss?.reasons.some((r) => r.messageId === 'admission.row-missing'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('PROP-015 (BUG-015): resolveKernelAnchor distinguishes cache as inferred and searches nested inferredRoots (M18)', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsht-prop-m18-'))
  try {
    const profileNm = join(root, 'profiles', 'web', 'node_modules')
    const sharedNm = join(root, 'profiles', 'node_modules')
    const dshNestedNm = join(sharedNm, '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-base')
    mkdirSync(join(sharedNm, '@deepseek-ai', 'dsh'), { recursive: true })
    mkdirSync(dshNestedNm, { recursive: true })
    mkdirSync(join(profileNm, 'dsh-triage', 'dist'), { recursive: true })
    mkdirSync(join(root, 'profiles', 'web'), { recursive: true })

    writeFileSync(join(sharedNm, '@deepseek-ai', 'dsh', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.3-alpha.2' }))
    writeFileSync(join(dshNestedNm, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-base', version: '0.2.3-alpha.2' }))
    writeFileSync(
      join(root, 'profiles', 'web', 'package.json'),
      JSON.stringify({ name: 'web', dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } } }),
    )

    const cliEntry = join(profileNm, 'dsh-triage', 'dist', 'cli.js')
    const anchor = await resolveKernelAnchor({ anchorEntry: cliEntry, profileNodeModules: profileNm, sharedNodeModules: sharedNm })
    assert.equal(anchor.source, 'inferred')

    const envRes = await loadEnv({ dshHome: root, profile: 'web', anchorEntry: cliEntry, skipKernelProbe: true })
    assert.equal(envRes.ok, true)
    if (!envRes.ok) return
    assert.equal(envRes.value.dshSource, 'inferred')
    assert.equal(envRes.value.kernelRoots?.length ?? 0, 0)
    assert.equal(envRes.value.inferredRoots?.length, 1)

    const errors: string[] = []
    const { layers } = await loadBundleLayers(envRes.value, root, errors)
    assert.equal(errors.length, 0)
    assert.equal(layers[0]?.provenance, 'shared')

    // Missing bundle message on inferred must NOT say "or the kernel"
    const msg = missingBundleMessage('missing-pkg', { kernel: false, inferred: true })
    assert.equal(msg.includes('or the kernel'), false)
    assert.ok(msg.includes('kernel root is unresolved'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('PROP-016 (BUG-016): probeKernelArchive isolates fixture DSH_HOME and surfaces runtime.json disagrees without trusting it', () => {
  const root = mkdtempSync(join(tmpdir(), 'dsht-prop-m14-c5-'))
  try {
    mkdirSync(join(root, 'dsh-runtimes', 'primary'), { recursive: true })
    writeFileSync(join(root, 'dsh-runtimes', 'primary', 'runtime.json'), JSON.stringify({ desktopVersion: '0.2.2-rc.1' }))

    // Without explicit asarPath, a custom fixture home must NOT probe the host machine's real asar
    const customHomeProbe = probeKernelArchive({ dshHome: root })
    assert.equal(customHomeProbe.probe.state, 'absent')
    assert.equal(customHomeProbe.probe.runtimeJsonVersion, '0.2.2-rc.1')
    assert.equal(customHomeProbe.probe.disagrees, false)

    // With explicit asarPath whose version differs from runtime.json -> disagrees=true, version stays asar's
    const asarFile = join(root, 'app.asar')
    writeFileSync(
      asarFile,
      buildAsarBuffer([
        { path: ['dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'], content: JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.0-rc.2' }) },
      ]),
    )
    const explicit = probeKernelArchive({ dshHome: root, asarPath: asarFile })
    assert.equal(explicit.probe.state, 'read')
    assert.equal(explicit.manifest?.['version'], '0.2.0-rc.2')
    assert.equal(explicit.probe.runtimeJsonVersion, '0.2.2-rc.1')
    assert.equal(explicit.probe.disagrees, true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('PROP-017 (BUG-017): Windows Uninstall registry parsing handles quoted InstallLocation & DisplayIcon index, and fixture home skips discovery', () => {
  const regOutput = [
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Other',
    '    DisplayName    REG_SZ    Some Other App',
    '    InstallLocation    REG_SZ    C:\\Other',
    '',
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DSH1',
    '    DisplayName    REG_SZ    DeepSeek Harness 0.2.2',
    '    InstallLocation    REG_SZ    "E:\\deepseekharness"',
    '',
    'HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DSH2',
    '    DisplayName    REG_SZ    DeepSeek Harness Desktop',
    '    DisplayIcon    REG_SZ    "D:\\Apps\\DSH\\DeepSeek Harness.exe,0"',
  ].join('\n')

  const locs = parseUninstallEntries(regOutput)
  assert.deepEqual(locs, ['E:\\deepseekharness', 'D:\\Apps\\DSH'])

  // Non-default home never invokes default discovery
  let discoveryCalled = false
  probeKernelArchive({
    dshHome: join(tmpdir(), 'non-default-dsh-home'),
    discovery: {
      platform: 'win32',
      onDefaultDiscovery: () => {
        discoveryCalled = true
      },
    },
  })
  assert.equal(discoveryCalled, false)
})

test('PROP-018 (BUG-018): M16 reads bundle patches from app.asar (same-source) and dir="" never triggers realpath("")', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsht-prop-m16-'))
  try {
    const profileDir = join(root, 'profiles', 'desktop')
    const sharedNm = join(root, 'profiles', 'node_modules')
    mkdirSync(join(sharedNm, '@deepseek-ai', 'dsh-base'), { recursive: true })
    mkdirSync(profileDir, { recursive: true })

    // Stale disk copy has old module name
    writeFileSync(
      join(sharedNm, '@deepseek-ai', 'dsh-base', 'package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh-base', version: '0.1.0-rc.6', dsh: { bundle: { patch: './cordis.patch.yml' } } }),
    )
    writeFileSync(
      join(sharedNm, '@deepseek-ai', 'dsh-base', 'cordis.patch.yml'),
      '- id: llm-deepseek\n  name: "@deepseek-ai/dsh-llm-deepseek"\n',
    )
    writeFileSync(
      join(profileDir, 'package.json'),
      JSON.stringify({ name: 'desktop', dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } } }),
    )

    // Archive copy has updated module name & preset patch
    const asarFile = join(root, 'app.asar')
    writeFileSync(
      asarFile,
      buildAsarBuffer([
        { path: ['dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'], content: JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.2-rc.1' }) },
        {
          path: ['dsh', 'node_modules', '@deepseek-ai', 'dsh-base', 'package.json'],
          content: JSON.stringify({
            name: '@deepseek-ai/dsh-base',
            version: '0.2.2-rc.1',
            dsh: { bundle: { patch: ['./cordis.patch.yml', './presets/std.patch.yml'] } },
          }),
        },
        {
          path: ['dsh', 'node_modules', '@deepseek-ai', 'dsh-base', 'cordis.patch.yml'],
          content: '- id: llm-deepseek\n  name: "@deepseek-ai/dsh-llm-deepseek-api-key"\n',
        },
        {
          path: ['dsh', 'node_modules', '@deepseek-ai', 'dsh-base', 'presets', 'std.patch.yml'],
          content: '- id: std\n  name: "@deepseek-ai/dsh-agent-preset"\n  config:\n    id: std\n    plugins: []\n',
        },
      ]),
    )

    const envRes = await loadEnv({ dshHome: root, profile: 'desktop', asarPath: asarFile, anchorEntry: null })
    assert.equal(envRes.ok, true)
    if (!envRes.ok) return

    const errors: string[] = []
    const { layers } = await loadBundleLayers(envRes.value, root, errors)
    assert.equal(errors.length, 0)
    assert.equal(layers.length, 1)
    assert.equal(layers[0]?.dir, '')
    assert.equal(layers[0]?.provenance, 'kernel')
    assert.match(layers[0]?.patchText ?? '', /dsh-llm-deepseek-api-key/)
    assert.equal(declarerDirOf('bundle:@deepseek-ai/dsh-base', layers), null)

    // Calling resolveRows with an archive layer (dir: '') must not crash on realpath('')
    const rows = await resolveRows(
      envRes.value,
      [{ rowId: 'custom', module: 'nonexistent-custom', source: 'bundle:@deepseek-ai/dsh-base' }],
      { layers },
    )
    assert.equal(rows[0]?.manifest, null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('PROP-019 (BUG-019): M13 resolveRows follows pnpm isolated symlink via realpath + nodeModulesSearchPath without rewriting flat answers', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsht-prop-m13-'))
  try {
    const profileDir = join(root, 'profiles', 'web')
    const storePkgDir = join(root, 'profiles', 'web', 'node_modules', '.pnpm', 'bundle-a@1.0.0', 'node_modules', 'bundle-a')
    const nestedDepDir = join(root, 'profiles', 'web', 'node_modules', '.pnpm', 'bundle-a@1.0.0', 'node_modules', 'hidden-dep')
    mkdirSync(storePkgDir, { recursive: true })
    mkdirSync(nestedDepDir, { recursive: true })
    writeFileSync(join(profileDir, 'package.json'), JSON.stringify({ name: 'web', dsh: { profile: { bundles: ['bundle-a'] } } }))
    writeFileSync(join(storePkgDir, 'package.json'), JSON.stringify({ name: 'bundle-a', version: '1.0.0' }))
    writeFileSync(
      join(nestedDepDir, 'package.json'),
      JSON.stringify({ name: 'hidden-dep', version: '1.0.0', engines: { dsh: '0.2.1-rc.4' } }),
    )

    const linkPath = join(profileDir, 'node_modules', 'bundle-a')
    try {
      symlinkSync(storePkgDir, linkPath, 'junction')
    } catch {
      return
    }

    const env: EnvFingerprint = {
      dsh: '0.2.1-rc.4',
      node: '24.15.0',
      platform: process.platform,
      arch: process.arch,
      profile: 'web',
      profileDir,
      bundles: ['bundle-a'],
      installed: [],
    }
    const layers = [{ name: 'bundle-a', dir: linkPath }]
    const resolved = await resolveRows(
      env,
      [{ rowId: 'h1', module: 'hidden-dep', source: 'bundle:bundle-a' }],
      { layers },
    )
    assert.equal(resolved[0]?.version, '1.0.0')
    assert.ok(nodeModulesSearchPath(storePkgDir).some((p) => p.endsWith('node_modules')))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('PROP-020 (BUG-020): readBundlePatchPaths handles string, ordered array, and rejects malformed values cleanly', () => {
  assert.deepEqual(readBundlePatchPaths({ dsh: { bundle: { patch: './a.yml' } } }), ['./a.yml'])
  assert.deepEqual(
    readBundlePatchPaths({ dsh: { bundle: { patch: ['./a.yml', './presets/b.yml'] } } }),
    ['./a.yml', './presets/b.yml'],
  )
  assert.deepEqual(readBundlePatchPaths({ dsh: { bundle: { patch: 123 } } }), [])
  assert.deepEqual(readBundlePatchPaths({ dsh: { bundle: { patch: ['./a.yml', 42] } } }), [])
})

test('PROP-021 (BUG-021): relative row stops at profile root (never reads profile package.json) and empty/@ module returns null', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsht-prop-rel-'))
  try {
    const profileDir = join(root, 'profiles', 'web')
    mkdirSync(join(profileDir, 'packages', 'local-hook'), { recursive: true })
    writeFileSync(join(profileDir, 'package.json'), JSON.stringify({ name: 'web-profile', version: '1.0.0' }))
    const env: EnvFingerprint = {
      dsh: '0.2.1-rc.4',
      node: '24.15.0',
      platform: 'win32',
      arch: 'x64',
      profile: 'web',
      profileDir,
      bundles: [],
      installed: [],
    }
    const rows = await resolveRows(env, [
      { rowId: 'rel', module: './packages/local-hook/index.js', source: 'patch:profile' },
      { rowId: 'empty', module: '', source: 'patch:profile' },
      { rowId: 'at', module: '@', source: 'patch:profile' },
    ])
    assert.equal(rows[0]?.manifest, null)
    assert.equal(rows[1]?.manifest, null)
    assert.equal(rows[2]?.manifest, null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('PROP-022 (BUG-022): ledger skips config in claims, extracts presets, ignores override-only collisions, and filters rowTargets', () => {
  forAll(
    2022,
    120,
    genYamlPatch(),
    (yamlText) => {
      const parsed = parsePatchYaml(yamlText)
      if (!parsed.ok) return
      const claims = extractEntryClaims(parsed.value, 'patch:profile')
      // Nothing inside `config` may leak into claims
      assert.equal(claims.some((c) => c.id === 'inner-must-be-skipped-by-claims'), false)

      const targets = rowTargets(claims)
      for (const t of targets) {
        assert.ok(t.module.length > 0)
        assert.ok(claims.some((c) => c.id === t.rowId && c.name === t.module && !c.group && !c.disabled))
      }

      // Adding a config/disabled-only override for an existing id in another layer must NEVER collide
      const collisionsBefore = findEntryIdCollisions(claims)
      const withOverride = findEntryIdCollisions([
        ...claims,
        { id: 'tools', name: null, disabled: true, group: false, source: 'patch:home', depth: 0 },
      ])
      assert.deepEqual(withOverride, collisionsBefore)
    },
    'PROP-022-claims',
  )

  const presetDoc = [
    {
      id: 'preset-std',
      name: '@deepseek-ai/dsh-agent-preset',
      config: {
        id: 'standard',
        plugins: [
          { id: 'p1', name: 'dsh-tool-fs' },
          { id: 'p2', name: 'dsh-tool-bash', disabled: '!!js env.flag' },
        ],
      },
    },
  ]
  assert.equal(extractEntryClaims(presetDoc, 'bundle:b/presets/std.yml').length, 1)
  const presets = extractPresetDeclarations(presetDoc, 'bundle:b/presets/std.yml')
  assert.equal(presets.length, 1)
  assert.equal(presets[0]?.rows[1]?.enabled, 'conditional')
})
