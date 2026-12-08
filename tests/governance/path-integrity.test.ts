/**
 * Path & reference integrity gate (`scripts/check_integrity.mjs`, R4).
 *
 * Verifies the live workspace passes `checkWorkspaceIntegrity` and proves via
 * negative controls that broken links, missing scripts, missing exports, and
 * leftover `.tmp` directories are caught loudly.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const CHECKER_URL = new URL('../../scripts/check_integrity.mjs', import.meta.url).href

async function loadChecker() {
  return (await import(CHECKER_URL)) as {
    checkWorkspaceIntegrity: (rootDir?: string) => {
      ok: boolean
      checked: Record<string, number>
      errors: string[]
    }
  }
}

function makeMinimalValidRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-triage-integrity-'))
  mkdirSync(join(root, 'scripts'), { recursive: true })
  mkdirSync(join(root, 'packages', 'core', 'dist'), { recursive: true })
  mkdirSync(join(root, '.github', 'workflows'), { recursive: true })
  mkdirSync(join(root, 'docs'), { recursive: true })

  writeFileSync(join(root, 'scripts', 'ok.mjs'), 'console.log("ok")\n', 'utf8')
  writeFileSync(join(root, 'packages', 'core', 'dist', 'index.js'), 'export {}\n', 'utf8')
  writeFileSync(join(root, 'packages', 'core', 'dist', 'index.d.ts'), 'export {}\n', 'utf8')
  writeFileSync(join(root, 'packages', 'core', 'README.md'), '# core\n', 'utf8')
  writeFileSync(
    join(root, 'packages', 'core', 'package.json'),
    JSON.stringify({
      name: '@dsh-triage/core',
      main: './dist/index.js',
      types: './dist/index.d.ts',
      exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
      files: ['dist', 'README.md'],
    }),
    'utf8',
  )
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'root', scripts: { ok: 'node scripts/ok.mjs' } }),
    'utf8',
  )
  writeFileSync(join(root, 'tsconfig.base.json'), JSON.stringify({ compilerOptions: {} }), 'utf8')
  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({ files: [], references: [{ path: 'packages/core' }] }),
    'utf8',
  )
  writeFileSync(
    join(root, '.github', 'workflows', 'ci.yml'),
    'on: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node scripts/ok.mjs\n',
    'utf8',
  )
  writeFileSync(join(root, 'docs', 'GUIDE.md'), '# Guide\n', 'utf8')
  writeFileSync(join(root, 'README.md'), 'See [Guide](docs/GUIDE.md)\n', 'utf8')
  return root
}

test('scripts/check_integrity.mjs passes on the live workspace', () => {
  const run = spawnSync(process.execPath, ['scripts/check_integrity.mjs', '--json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`)
  const payload = JSON.parse(run.stdout) as { ok: boolean; errors: string[]; checked: Record<string, number> }
  assert.equal(payload.ok, true, payload.errors.join('\n'))
  assert.ok((payload.checked.manifests ?? 0) >= 5)
  assert.ok((payload.checked.workflows ?? 0) >= 2)
})

test('NEGATIVE CONTROL: catches broken markdown link, missing script, missing export, and .tmp dir', async () => {
  const { checkWorkspaceIntegrity } = await loadChecker()
  const root = makeMinimalValidRepo()
  try {
    assert.equal(checkWorkspaceIntegrity(root).ok, true)

    // 1. Broken markdown link
    writeFileSync(join(root, 'README.md'), 'See [Missing](docs/DOES_NOT_EXIST.md)\n', 'utf8')
    let res = checkWorkspaceIntegrity(root)
    assert.equal(res.ok, false)
    assert.ok(res.errors.some((e) => e.includes('docs/DOES_NOT_EXIST.md')))

    // 2. Broken workflow script target + broken package.json script + missing export + .tmp
    writeFileSync(join(root, 'README.md'), 'See [Guide](docs/GUIDE.md)\n', 'utf8')
    writeFileSync(
      join(root, '.github', 'workflows', 'ci.yml'),
      'steps:\n  - run: node scripts/phantom_ci.mjs\n',
      'utf8',
    )
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({ name: 'root', scripts: { bad: 'node scripts/phantom_pkg.mjs' } }),
      'utf8',
    )
    writeFileSync(
      join(root, 'packages', 'core', 'package.json'),
      JSON.stringify({ name: '@dsh-triage/core', main: './dist/missing.js' }),
      'utf8',
    )
    mkdirSync(join(root, '.tmp'), { recursive: true })

    res = checkWorkspaceIntegrity(root)
    assert.equal(res.ok, false)
    assert.ok(res.errors.some((e) => e.includes('scripts/phantom_ci.mjs')))
    assert.ok(res.errors.some((e) => e.includes('scripts/phantom_pkg.mjs')))
    assert.ok(res.errors.some((e) => e.includes('./dist/missing.js')))
    assert.ok(res.errors.some((e) => e.includes('.tmp')))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
