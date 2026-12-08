/**
 * Black-box acceptance & contract tests for the `dsh-triage` overhaul (SPEC.md §0).
 *
 * Strictly disjoint from M1–M4 implementation files: tests only public package
 * entrypoints, package manifests, and CLI black-box invocations.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'

import * as core from '@dsh-triage/core'
import * as probe from '@dsh-triage/probe'
import * as signals from '@dsh-triage/signals'

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const PLUGIN_DIR = join(REPO_ROOT, 'packages', 'plugin')
const CLI_PATH = join(PLUGIN_DIR, 'dist', 'cli.js')
const FIXED_STAMP = '2026-01-01T00:00:00.000Z'

interface CliResult {
  readonly status: number
  readonly stdout: string
  readonly stderr: string
}

interface SyntheticHome {
  readonly root: string
  readonly home: string
  readonly dshHome: string
  readonly profileDir: string
  readonly manifestPath: string
}

function sha256File(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

function buildSyntheticHome(options: { readonly includeExemptionRuntime?: boolean } = {}): SyntheticHome {
  const root = mkdtempSync(join(tmpdir(), 'dsh-triage-accept-'))
  const home = join(root, 'home')
  const dshHome = join(home, '.dsh')
  const profileDir = join(dshHome, 'profiles', 'web')
  const sharedModules = join(dshHome, 'profiles', 'node_modules')

  mkdirSync(profileDir, { recursive: true })
  mkdirSync(join(sharedModules, '@deepseek-ai', 'dsh'), { recursive: true })
  mkdirSync(join(sharedModules, 'blocked-bundle'), { recursive: true })
  mkdirSync(join(sharedModules, 'ok-bundle'), { recursive: true })

  if (options.includeExemptionRuntime) {
    mkdirSync(join(sharedModules, '@deepseek-ai', 'dsh-app-boot', 'lib'), { recursive: true })
    writeFileSync(
      join(sharedModules, '@deepseek-ai', 'dsh-app-boot', 'lib', 'index.js'),
      'export function setProfileVersionExemption() { return "compatibility.json" }\n',
      'utf8',
    )
  }

  writeFileSync(
    join(sharedModules, '@deepseek-ai', 'dsh', 'package.json'),
    JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.1-rc.4' }),
    'utf8',
  )

  writeFileSync(
    join(sharedModules, 'blocked-bundle', 'package.json'),
    JSON.stringify({
      name: 'blocked-bundle',
      version: '1.0.0',
      engines: { dsh: '0.1.0-rc.6' },
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    }),
    'utf8',
  )
  writeFileSync(
    join(sharedModules, 'blocked-bundle', 'cordis.patch.yml'),
    '- id: compat-blocked\n  name: blocked-bundle\n',
    'utf8',
  )

  writeFileSync(
    join(sharedModules, 'ok-bundle', 'package.json'),
    JSON.stringify({
      name: 'ok-bundle',
      version: '1.2.0',
      engines: { dsh: '>=0.2.0-rc.1 <0.3.0-0' },
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    }),
    'utf8',
  )
  writeFileSync(
    join(sharedModules, 'ok-bundle', 'cordis.patch.yml'),
    '- id: compat-ok\n  name: ok-bundle\n',
    'utf8',
  )

  const manifestPath = join(profileDir, 'package.json')
  writeFileSync(
    manifestPath,
    `${JSON.stringify(
      {
        name: 'dsh-profile-web',
        private: true,
        dependencies: {
          'blocked-bundle': '1.0.0',
          'ok-bundle': '1.2.0',
        },
        dsh: {
          profile: {
            bundles: ['@deepseek-ai/dsh', 'blocked-bundle', 'ok-bundle'],
          },
        },
      },
      null,
      2,
    )}\n`,
    'utf8',
  )
  writeFileSync(join(profileDir, 'cordis.patch.yml'), '[]\n', 'utf8')

  return { root, home, dshHome, profileDir, manifestPath }
}

function runCli(args: readonly string[], envOverrides: Readonly<Record<string, string | undefined>> = {}): CliResult {
  const env: NodeJS.ProcessEnv = { ...process.env, DSH_TRIAGE_LOCALE: 'en' }
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) {
      delete env[key]
    } else {
      env[key] = value
    }
  }
  const result = spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env,
    windowsHide: true,
    timeout: 60_000,
  })
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  }
}

/* ---------------- 1. Workspace Package Public Entrypoints ------------------ */

test('entrypoint: @dsh-triage/core exposes full stable public API', () => {
  const expectedFunctions = [
    'evaluateAdmission',
    'evaluateRange',
    'isAdmissionPeer',
    'readEnginesDsh',
    'defaultDshHome',
    'loadEnv',
    'parseProfileManifest',
    'profileDirOf',
    'resolveProfileDir',
    'extractEntryClaims',
    'extractPresetDeclarations',
    'findEntryIdCollisions',
    'groupClaimsBySource',
    'parsePatchYaml',
    'rowTargets',
    'conclusionRank',
    'mergeVerdicts',
    'renderVerdict',
    'verdictFromAdmission',
    'verdictsFromCollisions',
    'verdictsFromRowAdmission',
    'verdictsFromDuplicateCopies',
    'judgeCompatChannel',
    'readCompatChannel',
    'isExactExemptionVersion',
    'isExempted',
    'parseExemptionKey',
    'readProfileExemptions',
    'judgeRangeShape',
    'judgeVersionDrift',
    'judgeUpdateOrder',
    'compareInventory',
    'evidenceMethod',
    'findPresetDivergence',
    'indexRuntimeIds',
    'isFiberPhase',
    'parseInventorySnapshot',
    'phaseConclusion',
    'resolveRuntimeId',
    'verdictsFromInventory',
    'catalogFor',
    'format',
    'assertOutcomeLine',
    'computeLocalPrior',
    'isCompleteOutcomeKey',
    'outcomeKeyOf',
    'sameOutcomeKey',
    'sanitizeOutcome',
    'diffCapabilities',
    'parseCapabilitySnapshot',
    'compareUnits',
    'hasNewDenials',
    'judgeUpgradeImpact',
    'registryFactFor',
    'renderUpgradeImpact',
    'upgradeTargetProblem',
    'renderUpgradeCard',
    'scrubCardText',
    'distTagTargetOf',
    'resolveDistTagTarget',
    'redactEnv',
    'redactPath',
    'redactVerdict',
    'asarKernelPackages',
    'asarLookup',
    'asarReadFile',
    'asarReadManifest',
    'openAsar',
    'parseAsarArchive',
    'ok',
    'err',
  ] as const

  const record = core as Record<string, unknown>
  for (const name of expectedFunctions) {
    assert.equal(typeof record[name], 'function', `@dsh-triage/core missing function export: ${name}`)
  }

  assert.ok(Array.isArray(core.CONCLUSION_VALUES) && core.CONCLUSION_VALUES.length === 4)
  assert.equal(typeof core.PROFILE_COMPATIBILITY_FILENAME, 'string')
  assert.ok(Array.isArray(core.FIBER_PHASES))
  assert.ok(Array.isArray(core.INVENTORY_TRANSPORTS))
  assert.ok(Array.isArray(core.EVIDENCE_TIER_VALUES))
  assert.equal(typeof core.MAX_OUTCOME_BYTES, 'number')
  assert.ok(Array.isArray(core.UPGRADE_BUCKETS))
  assert.equal(typeof core.MAX_UNITS_PER_BUCKET, 'number')
  assert.equal(typeof core.DIST_TAG_PACKAGE, 'string')
  assert.ok(Array.isArray(core.DIST_TAG_TARGETS))

  const admission = core.evaluateAdmission({ engines: { dsh: '>=0.2.0-rc.1 <0.3.0-0' } }, '0.2.1-rc.4')
  assert.equal(admission.status, 'admitted')
})

test('entrypoint: @dsh-triage/signals exposes npm/dshso/local exports and never emits measured-local', () => {
  const expectedFunctions = [
    'encodePackageName',
    'fetchPackument',
    'npmEvidence',
    'parsePackument',
    'dshSoEvidence',
    'fetchInstallVerification',
    'projectInstallVerification',
    'discoverLocalArtifacts',
  ] as const

  const record = signals as Record<string, unknown>
  for (const name of expectedFunctions) {
    assert.equal(typeof record[name], 'function', `@dsh-triage/signals missing function export: ${name}`)
  }

  const parsed = signals.parsePackument(
    JSON.stringify({
      name: 'demo-pkg',
      'dist-tags': { latest: '1.0.0' },
      versions: { '1.0.0': { version: '1.0.0' } },
      time: { modified: FIXED_STAMP, '1.0.0': FIXED_STAMP },
    }),
  )
  assert.equal(parsed.ok, true)
  if (parsed.ok) {
    const npmEv = signals.npmEvidence(parsed.value, '1.0.0', FIXED_STAMP)
    assert.notEqual(npmEv.tier, 'measured-local')
  }
  const verification = signals.projectInstallVerification('demo-pkg', {
    version: '1.0.0',
    dshVersion: '0.2.1-rc.4',
    state: 'passed',
    level: 'L4',
  })
  const dshSoEv = signals.dshSoEvidence(verification, FIXED_STAMP)
  assert.notEqual(dshSoEv.tier, 'measured-local')
})

test('entrypoint: @dsh-triage/probe exposes plan/profile-copy/host/render/exec exports', () => {
  const expectedFunctions = [
    'buildProbePlan',
    'validateProbePlan',
    'applySandboxBuildPolicy',
    'copiedFilesPresent',
    'copyProfileDeclarations',
    'danglingLocalDependencies',
    'localDependencyTargets',
    'readProfileManifest',
    'bootAndSampleHost',
    'dshMainOf',
    'diagnosisFromText',
    'failureEndpoints',
    'bindFailedPorts',
    'findFreePort',
    'ignoredBuildPackages',
    'installDiagnosis',
    'isProvisionalSample',
    'isReadableSample',
    'isUsableSample',
    'killTree',
    'pluginArgv',
    'probeHttp',
    'readNodeLayout',
    'readRuntimeVersion',
    'removeSandbox',
    'runInstall',
    'runProfileInstall',
    'sandboxNpmEnv',
    'sanitizeDiagnosisLine',
    'sanitizeLogLine',
    'scrubbedEnv',
    'sha256Of',
    'extractHostUrl',
    'findBrowser',
    'judgeRender',
    'killBrowser',
    'renderScratchRoot',
    'renderUrl',
    'scrubBrowserStderr',
    'executeProbe',
    'isCandidateModule',
    'judgeProbe',
    'modulePackageName',
    'probeAssertions',
    'probeVerdict',
    'readSample',
  ] as const

  const record = probe as Record<string, unknown>
  for (const name of expectedFunctions) {
    assert.equal(typeof record[name], 'function', `@dsh-triage/probe missing function export: ${name}`)
  }

  assert.ok(Array.isArray(probe.PROFILE_DECLARATION_FILES))
  assert.equal(typeof probe.MIN_VISIBLE_TEXT, 'number')
  assert.equal(typeof probe.DEFAULT_PROBE_TIMEOUTS, 'object')
})

test('entrypoint: dsh-triage, dsh-triage/host, and dsh-triage/client exports resolve and load cleanly', async () => {
  const pkgJsonPath = join(PLUGIN_DIR, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
    readonly name: string
    readonly bin: Record<string, string>
    readonly exports: Record<string, string | { readonly default: string; readonly types?: string }>
    readonly files: readonly string[]
  }

  assert.equal(pkg.name, 'dsh-triage')
  assert.equal(pkg.bin['dsh-triage'], './dist/cli.js')
  assert.equal(pkg.bin['dsht'], './dist/cli.js')
  assert.ok(existsSync(join(PLUGIN_DIR, pkg.bin['dsh-triage'])))
  for (const fileEntry of ['dist', 'client.js', 'cordis.patch.yml', 'README.md']) {
    assert.ok(pkg.files.includes(fileEntry), `files must include ${fileEntry}`)
    assert.ok(existsSync(join(PLUGIN_DIR, fileEntry)), `missing packaged file: ${fileEntry}`)
  }

  const resolveExportTarget = (key: string): string => {
    const entry = pkg.exports[key]
    assert.ok(entry !== undefined, `missing export ${key}`)
    const rel = typeof entry === 'string' ? entry : entry.default
    const full = join(PLUGIN_DIR, rel)
    assert.ok(existsSync(full), `export ${key} target does not exist: ${rel}`)
    return full
  }

  const mainMod = (await import(pathToFileURL(resolveExportTarget('.')).href)) as Record<string, unknown>
  for (const symbol of ['loadBundleLayers', 'loadComposition', 'loadPatchText', 'apply']) {
    assert.equal(typeof mainMod[symbol], 'function', `dsh-triage export missing function: ${symbol}`)
  }
  assert.equal(mainMod['name'], 'compat-verdict')
  assert.equal(typeof mainMod['default'], 'object')

  const hostMod = (await import(pathToFileURL(resolveExportTarget('./host')).href)) as Record<string, unknown>
  assert.equal(hostMod['name'], 'compat-verdict')
  assert.equal(typeof hostMod['apply'], 'function')
  assert.equal(typeof hostMod['resolveProfileFromBaseUrl'], 'function')
  assert.equal(typeof hostMod['default'], 'object')

  const clientPath = resolveExportTarget('./client')
  const clientCode = readFileSync(clientPath, 'utf8')
  const loadedEntries: Array<{ readonly id: string; readonly factory: unknown }> = []
  const context = vm.createContext({
    window: {
      __ModuleLoader__: {
        load: (entry: { readonly id: string; readonly factory: unknown }) => {
          loadedEntries.push(entry)
        },
      },
    },
  })
  vm.runInContext(clientCode, context)
  assert.equal(loadedEntries.length, 1)
  assert.equal(loadedEntries[0]?.id, 'dsh-triage')
  assert.equal(typeof loadedEntries[0]?.factory, 'function')
})

/* ---------------- 2. CLI Black-Box Invocations -------------------------- */

test('cli: default command delegates to status, and help/--help/-h succeed in en & zh', () => {
  const fixture = buildSyntheticHome()
  try {
    const env = { DSH_HOME: fixture.dshHome, HOME: fixture.home, USERPROFILE: fixture.home }
    const noCmd = runCli(['--json', '--dsh-home', fixture.dshHome, '--stamp', FIXED_STAMP], env)
    const explicitStatus = runCli(['status', '--json', '--dsh-home', fixture.dshHome, '--stamp', FIXED_STAMP], env)

    assert.equal(noCmd.status, explicitStatus.status)
    assert.equal(noCmd.stdout, explicitStatus.stdout)
    const payload = JSON.parse(noCmd.stdout) as { readonly command: string }
    assert.equal(payload.command, 'status')

    for (const locale of ['en', 'zh'] as const) {
      const expectedWords = ['status', 'env', 'why', 'check', 'audit', 'probe', 'serve', 'badge', 'index', 'outcomes', 'upgrade', 'fix', 'rescue']
      for (const helpArg of [['help'], ['--help'], ['-h']] as const) {
        const res = runCli([...helpArg, '--locale', locale], env)
        assert.equal(res.status, 0, `${helpArg.join(' ')} --locale ${locale}: ${res.stderr}`)
        for (const word of expectedWords) {
          assert.ok(res.stdout.includes(word), `help (${locale}) missing command: ${word}`)
        }
      }
      const enHelp = runCli(['--help', '--locale', 'en'], env)
      const zhHelp = runCli(['--help', '--locale', 'zh'], env)
      assert.notEqual(enHelp.stdout, zhHelp.stdout)
      assert.match(enHelp.stdout, /Usage/)
      assert.match(zhHelp.stdout, /用法/)
    }
  } finally {
    rmSync(fixture.root, { recursive: true, force: true })
  }
})

test('cli: invalid flags, missing args, invalid --to, and invalid --outcomes exit 2', () => {
  const fixture = buildSyntheticHome()
  try {
    const env = { DSH_HOME: fixture.dshHome, HOME: fixture.home, USERPROFILE: fixture.home }
    const usageErrorCases: ReadonlyArray<readonly string[]> = [
      ['--definitely-unknown-flag'],
      ['unknown-subcommand'],
      ['status', '--dsh-home'],
      ['status', '--profile'],
      ['status', '--locale', 'fr'],
      ['serve', '--port', '99999'],
      ['check'],
      ['probe'],
      ['badge'],
      ['upgrade', '--dsh-home', fixture.dshHome],
      ['upgrade', '--to', '^0.3.0', '--dsh-home', fixture.dshHome],
      ['upgrade', '--to', 'not-a-tag', '--dsh-home', fixture.dshHome],
      ['check', 'demo-pkg', '--outcomes', 'remote'],
      ['outcomes', '--enable', '--disable'],
    ]

    for (const args of usageErrorCases) {
      const res = runCli(args, env)
      assert.equal(res.status, 2, `expected exit 2 for [${args.join(' ')}], got ${res.status} (stderr: ${res.stderr})`)
      assert.ok(res.stderr.trim().length > 0, `expected stderr guidance for [${args.join(' ')}]`)
    }
  } finally {
    rmSync(fixture.root, { recursive: true, force: true })
  }
})

test('cli: non-existent --dsh-home and --profile exit 3 cleanly without unhandled throws', () => {
  const fixture = buildSyntheticHome()
  const missingHome = join(fixture.root, 'does-not-exist-home')
  try {
    const env = { DSH_HOME: fixture.dshHome, HOME: fixture.home, USERPROFILE: fixture.home }
    for (const cmd of ['status', 'env', 'why', 'audit', 'fix', 'rescue'] as const) {
      const badHome = runCli([cmd, '--dsh-home', missingHome, '--locale', 'en'], env)
      assert.equal(badHome.status, 3, `${cmd} with missing --dsh-home returned ${badHome.status}`)
      assert.ok(!badHome.stderr.includes('Unhandled'), `${cmd} leaked unhandled error`)
      assert.ok(!badHome.stderr.includes('at async '), `${cmd} leaked stack trace`)

      const badProfile = runCli([cmd, '--dsh-home', fixture.dshHome, '--profile', 'no-such-profile', '--locale', 'en'], env)
      assert.equal(badProfile.status, 3, `${cmd} with missing --profile returned ${badProfile.status}`)
      assert.ok(!badProfile.stderr.includes('Unhandled'), `${cmd} leaked unhandled error`)
      assert.ok(!badProfile.stderr.includes('at async '), `${cmd} leaked stack trace`)
    }
  } finally {
    rmSync(fixture.root, { recursive: true, force: true })
  }
})

test('cli: deterministic --json output with fixed --stamp and home-path redaction by default', () => {
  const fixture = buildSyntheticHome()
  try {
    const env = { DSH_HOME: fixture.dshHome, HOME: fixture.home, USERPROFILE: fixture.home }
    const commands: ReadonlyArray<readonly string[]> = [
      ['status', '--json', '--dsh-home', fixture.dshHome, '--stamp', FIXED_STAMP],
      ['env', '--json', '--dsh-home', fixture.dshHome, '--stamp', FIXED_STAMP],
      ['why', '--json', '--dsh-home', fixture.dshHome, '--stamp', FIXED_STAMP],
      ['audit', '--json', '--dsh-home', fixture.dshHome, '--stamp', FIXED_STAMP],
      ['upgrade', '--to', '0.3.0', '--json', '--dsh-home', fixture.dshHome, '--stamp', FIXED_STAMP],
    ]

    const escapedHome = fixture.home.replaceAll('\\', '\\\\')
    const realHomeEscaped = homedir().replaceAll('\\', '\\\\')

    for (const args of commands) {
      const first = runCli(args, env)
      const second = runCli(args, env)
      assert.equal(first.status, second.status)
      assert.equal(first.stdout, second.stdout, `non-deterministic --json output for [${args.join(' ')}]`)
      assert.ok(first.stdout.length > 2)
      JSON.parse(first.stdout)

      assert.ok(!first.stdout.includes(fixture.home), `raw fixture home leaked in [${args.join(' ')}]`)
      assert.ok(!first.stdout.includes(escapedHome), `escaped fixture home leaked in [${args.join(' ')}]`)
      assert.ok(!first.stdout.includes(homedir()), `raw OS homedir leaked in [${args.join(' ')}]`)
      assert.ok(!first.stdout.includes(realHomeEscaped), `escaped OS homedir leaked in [${args.join(' ')}]`)
    }

    const unredacted = runCli(['env', '--json', '--no-redact', '--dsh-home', fixture.dshHome, '--stamp', FIXED_STAMP], env)
    assert.equal(unredacted.status, 0, unredacted.stderr)
    const parsedEnv = JSON.parse(unredacted.stdout) as { readonly env: { readonly profileDir: string } }
    assert.equal(parsedEnv.env.profileDir, fixture.profileDir)
  } finally {
    rmSync(fixture.root, { recursive: true, force: true })
  }
})

test('cli & api: probe is dry-run by default and refuses execution without --execute or on overlapping $DSH_HOME', () => {
  const fixture = buildSyntheticHome()
  const sandboxRoot = join(tmpdir(), 'dsh-triage-probe')
  const candidateFixture = join(REPO_ROOT, 'tests', 'fixtures', 'probe', 'ok-plugin')
  try {
    const beforeCount = existsSync(sandboxRoot) ? readdirSync(sandboxRoot).length : 0
    const env = { DSH_HOME: fixture.dshHome, HOME: fixture.home, USERPROFILE: fixture.home }

    const dryRun = runCli(['probe', candidateFixture, '--json', '--locale', 'en'], env)
    assert.equal(dryRun.status, 0, dryRun.stderr)
    const dryPayload = JSON.parse(dryRun.stdout) as {
      readonly dryRun: boolean
      readonly plan: { readonly sandboxHome: string; readonly assertions: readonly unknown[] }
    }
    assert.equal(dryPayload.dryRun, true)
    assert.ok(dryPayload.plan.assertions.length > 0)
    const afterCount = existsSync(sandboxRoot) ? readdirSync(sandboxRoot).length : 0
    assert.equal(afterCount, beforeCount, 'probe dry-run must not create any sandbox directory')

    const missingDshMain = runCli(['probe', candidateFixture, '--execute', '--locale', 'en'], env)
    assert.equal(missingDshMain.status, 2)
    assert.match(missingDshMain.stderr, /--dsh-main/)

    const overlappingHome = runCli(['probe', candidateFixture, '--dsh-home', sandboxRoot, '--locale', 'en'], env)
    assert.equal(overlappingHome.status, 3, `expected exit 3 on overlapping DSH_HOME, got ${overlappingHome.status}`)
    assert.match(overlappingHome.stderr, /sandbox-overlaps-real-home/)

    const planResult = probe.buildProbePlan({
      candidate: 'demo-plugin@1.0.0',
      realDshHome: sandboxRoot,
      workRoot: sandboxRoot,
    })
    assert.equal(planResult.ok, false)
    if (!planResult.ok) {
      assert.equal(planResult.error.code, 'sandbox-overlaps-real-home')
    }
  } finally {
    rmSync(fixture.root, { recursive: true, force: true })
  }
})

test('cli: fix and rescue leave manifests byte-identical without --apply', () => {
  const fixture = buildSyntheticHome({ includeExemptionRuntime: true })
  const compatPath = join(fixture.profileDir, 'compatibility.json')
  try {
    const env = { DSH_HOME: fixture.dshHome, HOME: fixture.home, USERPROFILE: fixture.home }
    const manifestBefore = sha256File(fixture.manifestPath)
    assert.equal(existsSync(compatPath), false)

    const fixPlan = runCli(['fix', '--json', '--dsh-home', fixture.dshHome, '--stamp', FIXED_STAMP], env)
    assert.equal(fixPlan.status, 1, `expected findings exit 1 for fixable profile, got ${fixPlan.status}: ${fixPlan.stderr}`)
    const fixPayload = JSON.parse(fixPlan.stdout) as { readonly plan: { readonly applicable: number }; readonly run: { readonly dryRun: boolean } }
    assert.ok(fixPayload.plan.applicable >= 1)
    assert.equal(fixPayload.run.dryRun, true)
    assert.equal(sha256File(fixture.manifestPath), manifestBefore)
    assert.equal(existsSync(compatPath), false, 'fix dry-run must not create compatibility.json')

    const rescuePlan = runCli(['rescue', '--json', '--dsh-home', fixture.dshHome, '--stamp', FIXED_STAMP], env)
    assert.equal(rescuePlan.status, 1, `expected findings exit 1 for trimmable bundles, got ${rescuePlan.status}: ${rescuePlan.stderr}`)
    const rescuePayload = JSON.parse(rescuePlan.stdout) as {
      readonly plan: { readonly removable: readonly unknown[]; readonly manifestSha256: string }
      readonly run: { readonly dryRun: boolean }
    }
    assert.ok(rescuePayload.plan.removable.length >= 1)
    assert.equal(rescuePayload.plan.manifestSha256, manifestBefore)
    assert.equal(rescuePayload.run.dryRun, true)
    assert.equal(sha256File(fixture.manifestPath), manifestBefore, 'rescue dry-run must leave manifest byte-identical')
  } finally {
    rmSync(fixture.root, { recursive: true, force: true })
  }
})
