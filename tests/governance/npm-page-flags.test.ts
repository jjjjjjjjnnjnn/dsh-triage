/**
 * R97-S10: the npm page's flag table (`packages/plugin/README.md`) must match `buildHelpText` in `cli-spec.ts`.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { buildHelpText } from '../../packages/plugin/dist/cli-spec.js'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, root), 'utf8')

const helpFlags = (text: string) =>
  [...new Set(text.split('\n').map((l) => /^\s{2}(--?[\w-]+)(?:[ <])/.exec(l)?.[1]).filter((f): f is string => !!f))]

function documentedFlags(page: string): string[] {
  const found = new Set<string>()
  for (const line of page.split('\n')) {
    if (!line.trimStart().startsWith('|')) continue
    for (const match of line.matchAll(/`([^`]+)`/g)) {
      const span = match[1]
      if (typeof span !== 'string') continue
      const flag = /^(--?[a-zA-Z][\w-]*)/.exec(span.trim())?.[1]
      if (flag !== undefined && (flag.startsWith('--') || flag === '-h')) found.add(flag)
    }
  }
  return [...found]
}

test('R97: the npm page documents every flag the CLI accepts', () => {
  const documented = new Set(documentedFlags(read('packages/plugin/README.md')))
  const accepted = helpFlags(buildHelpText('en')).filter((f) => f !== '--help' && f !== '-h')
  const missing = accepted.filter((flag) => !documented.has(flag))
  assert.deepEqual(missing, [], `these flags are accepted but absent from the npm page's table: ${missing.join(', ')}`)
})

test('R97: the npm page does not document a flag the CLI does not accept', () => {
  const documented = new Set(documentedFlags(read('packages/plugin/README.md')))
  const accepted = new Set([...helpFlags(buildHelpText('en')), ...helpFlags(buildHelpText('zh'))])
  const invented = [...documented].filter((flag) => flag.startsWith('--') && !accepted.has(flag))
  assert.deepEqual(invented, [], `the npm page names flags that do not exist: ${invented.join(', ')}`)
})
