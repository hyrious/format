import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join, matchesGlob, relative, resolve } from 'node:path'

// Resolve the indentation width without loading unrelated editor settings.
export function editorConfig() {
  const cache = new Map<string, string[]>()

  return (filename: string) => {
    const file = resolve(filename)
    let size: string | undefined
    let width: string | undefined
    for (let dir = dirname(file); ; dir = dirname(dir)) {
      let lines = cache.get(dir)
      if (!lines) {
        const path = join(dir, '.editorconfig')
        lines = existsSync(path) ? readFileSync(path, 'utf8').split(/\r?\n/) : []
        cache.set(dir, lines)
      }
      let root = false
      let active: boolean | undefined
      let localSize: string | undefined
      let localWidth: string | undefined
      for (const raw of lines) {
        const line = raw.trim()
        if (line.startsWith('[') && line.endsWith(']')) {
          const pattern = line.slice(1, -1)
          const target  = pattern.includes('/') ? relative(dir, file) : basename(file)
          active = matchesGlob(target, pattern.replace(/^\//, ''))
          continue
        }
        const [key, value] = line.toLowerCase().split(/\s*=\s*/, 2)
        if (active == null && key == 'root') root = value == 'true';
        if (active && key == 'indent_size') localSize = value;
        if (active && key == 'tab_width') localWidth = value;
      }
      size ??= localSize
      width ??= localWidth
      if (root || dir == dirname(dir) || (size && (size != 'tab' || width))) break;
    }
    const value = size == 'tab' ? width : size
    if (value && /^\d+$/.test(value) && Number.isSafeInteger(+value) && +value > 0) return +value;
  }
}
