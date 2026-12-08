#!/usr/bin/env node
/** CLI entry point. */

import { buildHelpText, parseArgs } from './cli-spec.js'

async function run(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs(argv)
  if (parsed === null) {
    process.stderr.write('invalid arguments; see --help\n')
    return 2
  }
  const { command, positionals, flags } = parsed
  if (command === 'help') {
    process.stdout.write(buildHelpText(flags.locale))
    return 0
  }
  if (command === 'upgrade') {
    const { commandUpgrade } = await import('./cli-upgrade.js')
    return commandUpgrade(flags)
  }
  const { runCommand } = await import('./cli-commands.js')
  return runCommand(command, positionals, flags)
}

process.exitCode = await run(process.argv.slice(2))
