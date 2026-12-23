import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { context } from 'esbuild'
import pkg from '../package.json' with { type: 'json' }

const version = pkg.dependencies['oxc-parser']
const parser = `https://cdn.jsdelivr.net/npm/@oxc-parser/binding-wasm32-wasi@${version}/browser-bundle.js`
const serve = process.argv.includes('--serve')
const outdir = serve ? 'site' : 'dist-pages'
const build = await context({
  entryPoints: { main: 'site/main.ts', worker: 'site/worker.ts', playground: 'site/style.css' },
  bundle: true,
  external: ['./favicon.svg'],
  format: 'esm',
  outdir,
  write: !serve,
  metafile: !serve,
  minify: !serve,
  alias: {
    'oxc-parser': parser,
    'node:process': './site/stylistic.ts',
    'node:module': './site/stylistic.ts',
  },
})

if (serve) {
  const { port } = await build.serve({ servedir: outdir, host: 'localhost' })
  console.log(`http://localhost:${port}/`)
} else {
  const { metafile } = await build.rebuild()
  await build.dispose()
  for (const file of ['index.html', 'favicon.svg']) {
    await copyFile('site/' + file, outdir + '/' + file)
  }
  const licenses = [await readFile('LICENSE.md', 'utf8')]
  const packages = new Set<string>()
  for (const input of Object.keys(metafile!.outputs['dist-pages/main.js'].inputs)) {
    const dir = input.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]
    if (dir) packages.add(dir);
  }
  for (const dir of packages) {
    licenses.push('## ' + dir.slice('node_modules/'.length), await readFile(dir + '/LICENSE', 'utf8'))
  }
  await writeFile(outdir + '/LICENSE.md', licenses.join('\n\n'))
}
