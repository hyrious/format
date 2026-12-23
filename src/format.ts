import { Source } from './source.ts'
import { normalize } from './engine.ts'
import { organizeImports } from './imports.ts'
import { layout } from './layout.ts'

const rules = {
  'semi':               ['never'],
  'no-extra-semi':      [],
  'semi-spacing':       [],
  'key-spacing':        [],
  'no-multi-spaces':    [{ exceptions: { Property: true, TSTypeAnnotation: true } }],
  'no-trailing-spaces': [],
  'comma-spacing':      [],
  'comma-dangle':       [{
    imports:   'never',
    exports:   'never',
    objects:   'only-multiline',
    arrays:    'only-multiline',
    functions: 'only-multiline',
  }],
  'keyword-spacing':         [],
  'space-infix-ops':         [],
  'space-before-blocks':     [],
  'space-in-parens':         [],
  'list-style':              [],
  'arrow-spacing':           [],
  'block-spacing':           [],
  'type-annotation-spacing': [],
  'eol-last':                [],
}

// Count indentation only at token boundaries, never inside a template or comment.
function usesTabs(source: Source) {
  let tabs = 0, spaces = 0, lastLine = 0
  for (const token of source.ast.tokens) {
    const { line, column } = token.loc.start
    const first = line > lastLine
    lastLine = token.loc.end.line
    if (!first || !column || token.type == 'JSXText') continue;
    const indent = source.lines[line - 1].slice(0, column)
    if (indent.trim()) continue;
    if (indent.startsWith('\t')) tabs++;
    else spaces++;
  }
  return tabs > 0 && tabs >= spaces
}

export interface FormatOptions {
  /** Spaces per level. Defaults to 2. Tab-indented input keeps its tabs. */
  tabSize?: number
}

/** Format source text synchronously using the filename to select the parser. */
export function format(filename: string, input: string, options: FormatOptions = {}): string {
  if (typeof filename != 'string' || !filename) throw new TypeError('filename must be a non-empty string');
  if (typeof input != 'string') throw new TypeError('input must be a string');
  const { tabSize = 2 } = options
  if (!Number.isSafeInteger(tabSize) || tabSize < 1) throw new RangeError('tabSize must be a positive integer');

  const bom = input.startsWith('\uFEFF') ? '\uFEFF' : ''
  const parsed = new Source(input.slice(bom.length), filename)
  const tabs = usesTabs(parsed)

  const organized = organizeImports(parsed)
  const original = organized == parsed.text ? parsed : new Source(organized, filename)
  const source = normalize(original, filename, {
    ...rules,
    indent: [tabs ? 'tab' : tabSize, { SwitchCase: 1, VariableDeclarator: 'first', tabLength: tabSize }],
  })
  return bom + layout(original, source, tabs)
}

/** Return true if formatting would leave the input unchanged. */
export function check(filename: string, input: string, options?: FormatOptions): boolean {
  return format(filename, input, options) == input
}
