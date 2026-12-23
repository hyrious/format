import { existsSync, globSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, matchesGlob, relative, resolve, sep } from 'node:path'
import ignore from 'ignore'

export const supported = /\.(?:[cm]?[jt]s|[jt]sx)$/i

interface FileOptions {
  ignorePaths?:     string[]
  noIgnore?:        string
  withNodeModules?: boolean
}

export function fileSelection(paths: string[], options: FileOptions) {
  const disabled = options.noIgnore?.split(',') ?? []
  const cli = !disabled.includes('all') && !disabled.includes('cli')
  const vcs = !disabled.includes('all') && !disabled.includes('vcs')
  const cwd = process.cwd()
  const include = paths.filter(path => !path.startsWith('!'))
  const exclude = cli ? paths.filter(path => path.startsWith('!')).map(path => resolve(path.slice(1))) : []
  const defaults = existsSync('.hfmtignore') ? ['.hfmtignore'] : []
  const patterns = cli ? options.ignorePaths ?? defaults : []
  const custom = patterns.map(path => ({
    dir:     dirname(resolve(path)),
    matcher: ignore().add(readFileSync(path, 'utf8')),
  }))
  const cache = new Map<string, ignore.Ignore>()

  function ignored(file: string, directory = false, explicit = false) {
    const suffix = directory ? '/' : ''
    if (exclude.some(pattern => matchesGlob(file, pattern))) return true;
    for (const { dir, matcher } of custom) {
      const path = relative(dir, file)
      if (!path || path == '..' || path.startsWith('..' + sep) || isAbsolute(path)) continue;
      if (matcher.ignores(path + suffix)) return true;
    }
    // Explicit file arguments bypass VCS ignores, as in oxfmt.
    if (explicit || file == cwd) return false;
    const parts = file.split(sep)
    if (parts.includes('.git') || (!options.withNodeModules && parts.includes('node_modules'))) return true;
    if (!vcs) return false;
    for (let dir = dirname(file); dir != file; dir = dirname(dir)) {
      let matcher = cache.get(dir)
      if (!matcher) {
        matcher = ignore()
        const path = join(dir, '.gitignore')
        if (existsSync(path)) matcher.add(readFileSync(path, 'utf8'));
        cache.set(dir, matcher)
      }
      const result = matcher.test(relative(dir, file) + suffix)
      if (result.ignored || result.unignored) return result.ignored;
      if (dir == cwd || dir == dirname(dir) || existsSync(join(dir, '.git'))) break;
    }
    return false
  }

  function collect() {
    const files   = new Set<string>()
    const visited = new Set<string>()
    function visit(file: string, explicit = false) {
      const stat = lstatSync(file)
      if (stat.isSymbolicLink()) return;
      if (stat.isDirectory()) {
        if (visited.has(file) || ignored(file, true)) return;
        visited.add(file)
        for (const entry of readdirSync(file)) visit(join(file, entry));
      } else if (stat.isFile() && supported.test(file) && !ignored(file, false, explicit)) {
        files.add(file)
      }
    }
    const skip = ['**/.git/**']
    if (!options.withNodeModules) skip.push('**/node_modules/**');
    for (const path of include.length ? include : ['.']) {
      if (existsSync(path)) {
        visit(resolve(path), true)
      } else {
        for (const match of globSync(path, { exclude: skip })) {
          if (supported.test(match)) visit(resolve(match));
        }
      }
    }
    return [...files].sort()
  }

  return { collect, ignored }
}
