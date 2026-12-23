import type { Node } from 'estree'

import { Source } from './source.ts'
import { applyEdits, type Edit, normalize } from './engine.ts'

const rules = {
  'semi':               ['never'],
  'no-extra-semi':      [],
  'semi-spacing':       [],
  'key-spacing':        [{ align: 'value' }],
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

function alignAssignments(source: Source, statements: Node[], edits: Edit[]) {
  const group: { start: number, end: number, width: number }[] = []

  let lastLine = 0
  let lastKind = ''
  let maxWidth = 0

  function flush() {
    for (const { start, end, width } of group) {
      const text = ' '.repeat(maxWidth - width + 1)
      if (source.text.slice(start, end) != text) edits.push({ range: [start, end], text });
    }
    group.length = 0
    maxWidth     = 0
  }

  for (const statement of statements) {
    const { start, end } = statement.loc!
    if (start.line != end.line) continue;
    const node = statement.type == 'ExportNamedDeclaration' ? statement.declaration : statement
    let left: Node
    if (node?.type == 'VariableDeclaration' && node.declarations.length == 1 && node.declarations[0].init) {
      left = node.declarations[0].id
    } else if (node?.type == 'VariableDeclarator' && node.init) {
      left = node.id
    } else if (
      node?.type == 'ExpressionStatement' &&
      node.expression.type == 'AssignmentExpression' &&
      node.expression.operator == '='
    ) {
      left = node.expression.left
    } else {
      continue
    }
    const equal = source.getTokenAfter(left, { includeComments: true })
    if (equal?.value != '=') continue;
    const line = source.lines[start.line - 1]
    if (node.type != 'VariableDeclarator' && line.slice(0, start.column).trim()) continue;
    const kind = node.type == 'VariableDeclaration' ? node.kind : 'assignment'
    if (group.length && (start.line != lastLine + 1 || kind != lastKind)) flush();
    const width = left.loc!.end.column
    maxWidth = Math.max(maxWidth, width)
    group.push({ start: left.range![1], end: equal.range![0], width })
    lastLine = start.line
    lastKind = kind
  }
  flush()
}

function joinDeclaration(source: Source, node: Node, edits: Edit[]) {
  if (node.loc!.start.line == node.loc!.end.line) return;
  const tokens = source.getTokens(node, { includeComments: true })
  if (tokens.some(token => token.type == 'Line' || token.loc!.start.line != token.loc!.end.line)) return;
  for (let i = 1; i < tokens.length; i++) {
    const prev = tokens[i - 1], next = tokens[i]
    if (prev.loc!.end.line == next.loc!.start.line) continue;
    const text = [',', ';'].includes(next.value) || (prev.value == '{' && next.value == '}') ? '' : ' '
    edits.push({ range: [prev.range![1], next.range![0]], text })
  }
}

// Use the final token positions after Stylistic has normalized whitespace.
function layout(source: Source, tabs: boolean) {
  const edits: Edit[] = []
  for (const node of source.nodes) {
    switch (node.type) {
      case 'Program':
      case 'BlockStatement':
      case 'StaticBlock':
        alignAssignments(source, node.body, edits)
        break
      case 'VariableDeclaration':
        if (node.declarations.length < 2) break;
        if (tabs) {
          // Stylistic emits a tab per alignment column after the keyword.
          const first  = node.declarations[0].loc!.start
          const prefix = source.lines[first.line - 1].slice(0, first.column).replace(/[^\t]/g, ' ')
          for (const item of node.declarations.slice(1)) {
            const { line, column } = item.loc!.start
            if (line == first.line || column != first.column || source.lines[line - 1].slice(0, column).trim()) continue;
            const end = item.range![0]
            edits.push({ range: [end - column, end], text: prefix })
          }
        }
        if (node.declarations.every((item, i, items) =>
          i == 0 || items[i - 1].loc!.end.line < item.loc!.start.line)) alignAssignments(source, node.declarations, edits);
        break
      case 'SwitchCase':
        alignAssignments(source, node.consequent, edits)
        break
      case 'ExportNamedDeclaration':
        if (!node.declaration) joinDeclaration(source, node, edits);
        break
      case 'ImportDeclaration':
      case 'ExportAllDeclaration':
        joinDeclaration(source, node, edits)
        break
    }
  }
  return applyEdits(source.text, edits.sort((a, b) => a.range[0] - b.range[0]))
}

// Count indentation only at token boundaries, never inside a template or comment.
function usesTabs(source: Source) {
  let tabs = 0, spaces = 0, lastLine = 0
  for (const token of source.ast.tokens) {
    const { line, column } = token.loc.start
    const first            = line > lastLine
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
  const bom    = input.startsWith('\uFEFF') ? '\uFEFF' : ''
  const parsed = new Source(input.slice(bom.length), filename)
  const tabs   = usesTabs(parsed)
  const source = normalize(parsed, filename, {
    ...rules,
    indent: [tabs ? 'tab' : tabSize, { SwitchCase: 1, VariableDeclarator: 'first', tabLength: tabSize }],
  })
  return bom + layout(source, tabs)
}

/** Return true if formatting would leave the input unchanged. */
export function check(filename: string, input: string, options?: FormatOptions): boolean {
  return format(filename, input, options) == input
}
