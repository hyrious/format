import { chmod, readFile, writeFile } from 'node:fs/promises'
import { build } from 'esbuild'
import pkg from './package.json' with { type: 'json' }

const { metafile } = await build({
  entryPoints: { format: './src/cli.ts' },
  bundle:      true,
  platform:    'node',
  format:      'esm',
  outdir:      './dist',
  external:    Object.keys(pkg.dependencies),
  minify:      true,
  metafile:    true,
})
await chmod('dist/format.js', 0o755)

const packages = new Set<string>()
for (const input of Object.keys(metafile.outputs['dist/format.js'].inputs)) {
  const dir = input.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]
  if (dir) packages.add(dir);
}

const licenses = new Map<string, string[]>()
for (const dir of [...packages].sort()) {
  const licenseFile = dir.endsWith('/ignore') ? 'LICENSE-MIT' : 'LICENSE'
  const text        = (await readFile(`${dir}/${licenseFile}`, 'utf8')).trimEnd()
  if (!licenses.has(text)) licenses.set(text, []);
  licenses.get(text)!.push(dir.split('node_modules/').pop()!)
}

const heading  = '# Licenses of bundled dependencies'
const license  = await readFile('LICENSE.md', 'utf8')
const sections = [license.split(heading)[0].trimEnd(), heading]
for (const [text, names] of licenses) {
  sections.push(`## ${names.join(', ')}`, '```text\n' + text + '\n```')
  if (names.includes('eslint-parser-oxc')) {
    const notices = await readFile('node_modules/eslint-parser-oxc/THIRD-PARTY-NOTICES.md', 'utf8')
    const derived = notices.match(/^### TypeScript\b[\s\S]*?(?=^#{1,3}\s)/m)
    if (!derived) throw new Error('Missing TypeScript attribution in eslint-parser-oxc');
    sections.push(derived[0].trimEnd())
  }
}
await writeFile('LICENSE.md', sections.join('\n\n') + '\n')
