import type { TestContext } from 'node:test'

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { getFileInfo } from './cli.ts'
import pkg from '../package.json' with { type: 'json' }

const cli = fileURLToPath(new URL('./cli.ts', import.meta.url))

function project(t: TestContext, files: Record<string, string> = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'hfmt-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const [name, contents] of Object.entries(files)) {
    const file = join(cwd, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, contents)
  }
  function run(args: string[], status = 0, input = '') {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, input, encoding: 'utf8' })
    assert.equal(result.status, status, result.stderr || result.stdout)
    if (status == 0) assert.equal(result.stderr, '');
    return result
  }
  return { cwd, run, read: (name: string) => readFileSync(join(cwd, name), 'utf8') }
}

test('CLI prints help and version and rejects incompatible arguments', t => {
  const { run } = project(t)
  assert.match(run(['-h']).stdout, /--stdin-filepath/)
  for (const flag of ['-v', '-V', '--version']) {
    assert.equal(run([flag]).stdout, pkg.name + ', ' + pkg.version + '\n')
  }
  for (const args of [
    ['--write', '--check'],
    ['--list-different', '--check'],
    ['--tab-size', '0'],
    ['--write', '--stdin-filepath', 'a.js'],
    ['--unknown'],
  ]) {
    assert.match(run(args, 1).stderr, /^hfmt:/)
  }
  assert.match(run(['missing.ts'], 2).stderr, /No matching files/)
  assert.equal(run(['--list-different', '--no-error-on-unmatched-pattern', 'none/*.js']).stdout, '')
})

test('CLI only reads stdin in --stdin-filepath mode', t => {
  const { run, read } = project(t, { 'x.ts': 'let x=1' })
  assert.equal(run(['--stdin-filepath', 'x.ts'], 0, 'const id=<T>(x:T)=>x').stdout, 'const id = <T>(x: T) => x\n')
  assert.equal(read('x.ts'), 'let x=1')
  assert.match(run([], 0, 'let y=2').stdout, /1 of 1/)
  assert.equal(read('x.ts'), 'let x = 1\n')
})

test('CLI checks, lists and writes each matching file once', t => {
  const { run, read } = project(t, {
    'src/a.ts': 'let x=1',
    'src/sub/b.jsx': 'const x=<div/>',
    'src/c.mts': 'export {}\n',
    'src/data.json': '{}',
    'node_modules/lib/x.js': 'let x=2',
    '.git/config.js': 'bad !!',
  })
  assert.equal(run(['--list-different', 'src', '!**/*.jsx'], 1).stdout, join('src', 'a.ts') + '\n')
  assert.match(run(['--check'], 1).stdout, /2 of 3/)
  assert.match(run(['--check', '--with-node-modules'], 1).stdout, /3 of 4/)
  assert.equal(run(['--list-different', 'src/**/*.{ts,jsx}', 'src/a.ts'], 1).stdout, join('src', 'a.ts') + '\n' + join('src', 'sub', 'b.jsx') + '\n')
  assert.equal(read('src/a.ts'), 'let x=1')
  assert.match(run(['src', 'src/a.ts']).stdout, /2 of 3/)
  assert.equal(read('src/a.ts'), 'let x = 1\n')
  assert.equal(run(['--list-different', '.']).stdout, '')
})

test('CLI respects nested VCS rules, explicit paths and CLI ignores', t => {
  const { run } = project(t, {
    '.gitignore':     'build/\n',
    '.hfmtignore':    '*.js\n!keep.js\n',
    'alt.ignore':     '*.js\n',
    'other.ignore':   'app/\n',
    'app/.gitignore': '/skip.ts\n',
    'app/skip.ts':    'let a=1',
    'build/index.ts': 'let b=2',
    'drop.js':        'let c=3',
    'keep.js':        'let d=4',
  })
  const list = '--list-different'
  assert.equal(run([list, '.'], 1).stdout, 'keep.js\n')
  assert.equal(run([list, '**/*.{js,ts}'], 1).stdout, 'keep.js\n')
  assert.equal(run([list, 'app/skip.ts'], 1).stdout, join('app', 'skip.ts') + '\n')
  assert.equal(run(['--stdin-filepath', 'drop.js'], 0, 'let x=1').stdout, 'let x=1')
  assert.equal(run([list, '--ignore-path', 'alt.ignore', '--ignore-path', 'other.ignore', '--no-ignore=vcs', '.'], 1).stdout, join('build', 'index.ts') + '\n')
  assert.equal(run([list, '--no-ignore', 'drop.js'], 1).stdout, 'drop.js\n')
  assert.equal(run([list, '--no-ignore=cli'], 1).stdout, 'drop.js\nkeep.js\n')
})

test('CLI resolves indentation per file and keeps tabs', t => {
  const input = 'if(x){\nrun()\n}'
  const { run, read } = project(t, {
    '.editorconfig':     'root = true\n[*.{js,ts}]\nindent_size = 4\n',
    'sub/.editorconfig': '[*.ts]\nindent_size = tab\ntab_width = 3\n',
    'sub/file.js':       input,
    'sub/tabs.ts':       'if(x){\n\trun()\n}',
  })
  run(['--write', 'sub'])
  assert.match(read('sub/file.js'), /\n    run/)
  assert.match(read('sub/tabs.ts'), /\n\trun/)
  assert.match(run(['--stdin-filepath', 'sub/file.ts'], 0, input).stdout, /\n   run/)
  assert.match(run(['--tab-size', '2', '--stdin-filepath', 'sub/file.js'], 0, input).stdout, /\n  run/)
})

test('CLI reports syntax errors without overwriting invalid files', t => {
  const { run, read } = project(t, { 'bad.js': 'let =', 'good.js': 'let x=1' })
  const result = run(['--write', '.'], 2)
  assert.match(result.stderr, /^bad.js:1:\d+ /)
  assert.equal(read('bad.js'), 'let =')
  assert.equal(read('good.js'), 'let x = 1\n')
})

test('getFileInfo reads project settings for unsaved files without changing cwd', t => {
  const { cwd } = project(t, {
    '.git/HEAD':       '',
    '.gitignore':      'build/\n',
    '.hfmtignore':     '*.js\n!keep.js\n',
    '.editorconfig':   'root = true\n[*.ts]\nindent_size = 4\n',
    'src/.gitignore':  '/skip.ts\n',
    'lib/.hfmtignore': 'skip.ts\n',
  })
  const info = (name: string) => getFileInfo(join(cwd, name))
  assert.deepEqual(info('src/app.ts'), { supported: true, ignored: false, tabSize: 4 })
  assert.equal(info('src/data.json').supported, false)
  for (const name of ['src/x.js', 'src/skip.ts', 'lib/skip.ts', 'build/a.ts', 'node_modules/x/a.ts']) {
    assert.equal(info(name).ignored, true, name)
  }
  assert.equal(info('src/keep.js').ignored, false)
  assert.equal(info('lib/x.js').ignored, false)
  writeFileSync(join(cwd, '.hfmtignore'), 'src/app.ts\n')
  writeFileSync(join(cwd, '.editorconfig'), 'root = true\n[*.ts]\nindent_size = 3\n')
  assert.deepEqual(info('src/app.ts'), { supported: true, ignored: true, tabSize: 3 })
})
