#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import pkg from '../package.json' with { type: 'json' }
import { editorConfig } from './editorconfig.ts'
import { fileSelection, supported } from './files.ts'
import { format } from './format.ts'

export { format, check } from './format.ts'

const help = `Usage: hfmt [options] [paths...]

Formats files in place. With no paths, scans the current directory.
Use --check to preview changes. Quote globs and prefix exclusions with !.

  hfmt src "test/**/*.ts" "!**/fixtures/**"
  hfmt --check .
  hfmt --stdin-filepath src/id.ts < src/id.ts

Output
  --write                   Write changed files (default)
  --check                   Check formatting and report differences
  --list-different          List only the paths that would change
  --stdin-filepath <path>   Format stdin as this file and print to stdout

Options
  --tab-size <n>            Spaces per level (default: .editorconfig or 2)
  --ignore-path <path>      Replace .hfmtignore (repeatable)
  --no-ignore[=vcs,cli]     Disable all or selected ignore rules
  --with-node-modules       Include node_modules during traversal
  --no-error-on-unmatched-pattern
                            Allow an empty file selection
  -h, --help                Show help
  -v, -V, --version         Print version`

function main() {
  const args = process.argv.slice(2)
  const end  = args.indexOf('--')
  const { values, positionals } = parseArgs({
    args: args.map((arg, i) => {
      if (end >= 0 && i >= end) return arg;
      if (arg == '-v') return '--version';
      if (arg == '--no-ignore') return '--no-ignore=all';
      return arg
    }),
    allowPositionals: true,
    options:          {
      'help':                          { type: 'boolean', short: 'h' },
      'version':                       { type: 'boolean', short: 'V' },
      'write':                         { type: 'boolean' },
      'check':                         { type: 'boolean' },
      'list-different':                { type: 'boolean' },
      'tab-size':                      { type: 'string' },
      'stdin-filepath':                { type: 'string' },
      'ignore-path':                   { type: 'string', multiple: true },
      'no-error-on-unmatched-pattern': { type: 'boolean' },
      'with-node-modules':             { type: 'boolean' },
      'no-ignore':                     { type: 'string' },
    },
  })
  if (values.version) return console.log(`${pkg.name}, ${pkg.version}`);
  if (values.help) return console.log(help);
  const { write, check, 'list-different': list, 'stdin-filepath': stdinPath } = values
  if ([write, check, list, stdinPath != null].filter(Boolean).length > 1) {
    throw new Error('Choose one of --write, --check, --list-different or --stdin-filepath')
  }
  if (values['no-ignore']?.split(',').some(kind => !['all', 'cli', 'vcs'].includes(kind))) {
    throw new Error('Expected --no-ignore=all, vcs or cli')
  }
  const size    = values['tab-size']
  const tabSize = size == null ? undefined : Number(size)
  if (tabSize != null && (!Number.isSafeInteger(tabSize) || tabSize < 1)) throw new Error('--tab-size must be a positive integer');

  const indent = editorConfig()
  const selection = fileSelection(positionals, {
    ignorePaths:     values['ignore-path'],
    noIgnore:        values['no-ignore'],
    withNodeModules: values['with-node-modules'],
  })
  function formatted(filename: string, input: string) {
    return format(filename, input, { tabSize: tabSize ?? indent(filename) })
  }
  if (stdinPath != null) {
    if (!supported.test(stdinPath)) throw new Error(`Unsupported file type: ${stdinPath}`);
    const input = readFileSync(0, 'utf8')
    const skip  = selection.ignored(resolve(stdinPath), false, true)
    process.stdout.write(skip ? input : formatted(stdinPath, input))
    return
  }

  const files = selection.collect()
  if (!files.length && !values['no-error-on-unmatched-pattern']) {
    process.exitCode = 2
    return console.error('hfmt: No matching files. Check paths and ignore rules.')
  }
  const checking = check || list
  let changed = 0
  let errors  = 0
  if (check) console.log('Checking formatting...');
  for (const file of files) {
    const name = relative(process.cwd(), file)
    try {
      const input  = readFileSync(file, 'utf8')
      const output = formatted(name, input)
      if (input == output) continue;
      if (checking) console.log(name);
      else writeFileSync(file, output);
      changed++
    } catch (error) {
      errors++
      console.error(error instanceof Error ? error.message : error)
    }
  }
  if (!list) {
    const action = check ? 'Would format' : 'Formatted'
    console.log(`${action} ${changed} of ${files.length} files.`)
  }
  process.exitCode = errors ? 2 : checking && changed ? 1 : 0
}

if (import.meta.main) {
  try {
    main()
  } catch (error) {
    console.error('hfmt:', error instanceof Error ? error.message : error)
    process.exitCode = error instanceof SyntaxError ? 2 : 1
  }
}
