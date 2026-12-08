/**
 * R97: the two help texts must document the exact same flag set, matching `CLI_FLAGS` in `cli-spec.ts`.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildHelpText, CLI_FLAGS } from '../../packages/plugin/dist/cli-spec.js'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

const flagOf = (line: string) => /^\s{2}(--?[\w-]+)(?:[ <])/.exec(line)?.[1] ?? null
const flagsIn = (text: string) => [...new Set(text.split('\n').map(flagOf).filter((f): f is string => f !== null))]

test('R97: both help texts document the same flags', () => {
  const en = flagsIn(buildHelpText('en'))
  const zh = flagsIn(buildHelpText('zh'))
  assert.ok(en.length >= 30, `the English help must stay substantial, found ${en.length} flag(s)`)
  assert.deepEqual(
    en.filter((f) => !zh.includes(f)),
    [],
    'these flags are documented in buildHelpText("en") but missing from buildHelpText("zh")',
  )
  assert.deepEqual(
    zh.filter((f) => !en.includes(f)),
    [],
    'these flags are documented in buildHelpText("zh") but missing from buildHelpText("en")',
  )
})

test('R97: every flag the parser accepts is documented somewhere', () => {
  const parsed = CLI_FLAGS.map((spec) => spec.flag)
  const documented = new Set([...flagsIn(buildHelpText('en')), ...flagsIn(buildHelpText('zh'))])
  const undocumented = parsed.filter((flag) => !documented.has(flag) && flag !== '--help')
  assert.deepEqual(undocumented, [], `these flags are parsed but appear in neither help text: ${undocumented.join(', ')}`)
  // Ensure no rogue switch-case flags exist in cli.ts or cli-spec.ts outside CLI_FLAGS.
  const cliSpecSrc = read('packages/plugin/src/cli-spec.ts')
  const cliSrc = read('packages/plugin/src/cli.ts')
  for (const m of [...cliSpecSrc.matchAll(/case '(--[\w-]+)':/g), ...cliSrc.matchAll(/case '(--[\w-]+)':/g)]) {
    assert.ok(documented.has(m[1] ?? ''), `rogue parsed flag ${m[1]} not in CLI_FLAGS`)
  }
})
