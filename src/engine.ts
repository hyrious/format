import type { Identifier, Node } from 'estree'

import stylistic from '@stylistic/eslint-plugin'
import { organizeImports } from './imports.ts'
import { Source, type Range } from './source.ts'

export interface Edit {
  range: Range
  text:  string
}

interface Span { range: Range }

const fixer = {
  replaceTextRange:      (range: Range, text: string): Edit => ({ range, text }),
  replaceText:           (node: Span, text: string) => fixer.replaceTextRange(node.range, text),
  removeRange:           (range: Range) => fixer.replaceTextRange(range, ''),
  remove:                (node: Span) => fixer.removeRange(node.range),
  insertTextBeforeRange: ([start]: Range, text: string) => fixer.replaceTextRange([start, start], text),
  insertTextAfterRange:  ([, end]: Range, text: string) => fixer.replaceTextRange([end, end], text),
  insertTextBefore:      (node: Span, text: string) => fixer.insertTextBeforeRange(node.range, text),
  insertTextAfter:       (node: Span, text: string) => fixer.insertTextAfterRange(node.range, text),
}

type Listener = (node: Node) => void
type Fix = (tools: typeof fixer) => Edit | Iterable<Edit> | null
interface Rule {
  create(context: {
    sourceCode:      Source
    filename:        string
    options:         unknown[]
    languageOptions: { ecmaVersion: number, parserOptions: { ecmaFeatures: { jsx: boolean } } }
    report:          (diagnostic: { fix?: Fix }) => void
  }): Record<string, Listener>
}

function compare(a: Edit, b: Edit) {
  return a.range[0] - b.range[0] || a.range[1] - b.range[1]
}

// Keep each rule's edits atomic. A conflicting fix can run on the next pass.
function selectFixes(groups: Edit[][]) {
  const edits: Edit[] = []
  let end = -1
  for (const group of groups.sort((a, b) => compare(a[0], b[0]))) {
    if (group[0].range[0] <= end) continue;
    for (const edit of group) edits.push(edit);
    end = group.at(-1)!.range[1]
  }
  return edits
}

export function applyEdits(text: string, edits: Edit[], newline = '\n') {
  let output = '', offset = 0
  for (const edit of edits) {
    const [start, end] = edit.range
    const replacement  = newline == '\r\n' ? edit.text.replace(/(?<!\r)\n/g, newline) : edit.text
    output += text.slice(offset, start) + replacement
    offset = end
  }
  return output + text.slice(offset)
}

interface TypeMember {
  type:      string
  key?:      Node
  computed?: boolean
}

type TypeBody =
  | { type: 'TSInterfaceBody', body: TypeMember[] }
  | { type: 'TSTypeLiteral', members: TypeMember[] }

function quoteProps(source: Source, node: Node | TypeBody, groups: Edit[][]) {
  if (node.type != 'ObjectExpression' && node.type != 'TSInterfaceBody' && node.type != 'TSTypeLiteral') return;
  const members            = node.type == 'ObjectExpression' ? node.properties : node.type == 'TSInterfaceBody' ? node.body : node.members
  const keys: Identifier[] = []
  let quote = ''
  for (const member of members) {
    if (!('key' in member) || member.computed) continue;
    if ('method' in member && (member.method || member.shorthand)) continue;
    if (member.type != 'Property' && member.type != 'TSPropertySignature') continue;
    const key = member.key
    if (key?.type == 'Identifier') keys.push(key);
    if (key?.type == 'Literal' && typeof key.value == 'string') quote ||= source.text[key.range![0]];
  }
  if (!quote) return;
  for (const key of keys) {
    groups.push([fixer.replaceTextRange(key.range!, quote + source.getText(key) + quote)])
  }
}

// Override the semi rule only for single-line control flow bodies.
function inlineBody(source: Source, node: Node & { parent?: Node }, groups: Edit[][]) {
  const parent = node.parent
  switch (parent?.type) {
    case 'IfStatement':
      if (node != parent.consequent && node != parent.alternate) return false;
      break
    case 'ForStatement':
    case 'ForOfStatement':
    case 'ForInStatement':
    case 'WhileStatement':
    case 'DoWhileStatement':
      if (node != parent.body) return false;
      break
    default:
      return false
  }
  if (node.type == 'DoWhileStatement') return false;
  const previous       = source.getTokenBefore(node)!
  const { start, end } = node.loc!
  if (previous.range[1] == node.range![0]) groups.push([fixer.insertTextAfter(previous, ' ')]);
  if (previous.loc.end.line != start.line || start.line != end.line) return false;
  const last = source.getLastToken(node)!
  if (last.value != ';') groups.push([fixer.insertTextAfter(last, ';')]);
  return true
}

function moveSemicolons(source: Source, groups: Edit[][]) {
  const tokens = source.ast.tokens
  for (let i = 1; i < tokens.length; i++) {
    const semi = tokens[i]
    if (semi.type != 'Punctuator' || semi.value != ';') continue;
    const previous = tokens[i - 1]
    if (previous.loc.end.line == semi.loc.start.line) continue;
    const owner = source.getNodeByRangeIndex(semi.range[0])
    if (owner.type == 'ForStatement' || owner.type == 'EmptyStatement') continue;
    groups.push([fixer.insertTextAfter(previous, ';'), fixer.remove(semi)])
  }
}

export function normalize(source: Source, filename: string, rules: Record<string, unknown[]>) {
  const languageOptions = { ecmaVersion: 2025, parserOptions: { ecmaFeatures: { jsx: /\.[jt]sx$/.test(filename) } } }
  const { newline }     = source
  const organized       = organizeImports(source)
  if (organized != source.text) source = new Source(organized, filename);
  for (let pass = 0; pass < 10; pass++) {
    const groups: Edit[][] = []
    const handlers         = new Map<string, Listener[]>()
    function report({ fix }: { fix?: Fix }) {
      const result = fix?.(fixer)
      if (!result) return;
      const group = 'range' in result ? [result] : [...result].sort(compare)
      if (group.length) groups.push(group);
    }

    for (const [name, options] of Object.entries(rules)) {
      const rule      = (stylistic.rules as unknown as Record<string, Rule>)[name]
      const listeners = rule.create({ sourceCode: source, filename, languageOptions, options, report })
      for (const [selector, fn] of Object.entries(listeners)) {
        const listener: Listener = name == 'semi' ? node => {
          if (!inlineBody(source, node, groups)) fn(node);
        } : fn
        const suffix = selector.endsWith(':exit') ? ':exit' : ''
        const types  = selector.replace(/:exit$/, '').replace(/^:matches\((.*)\)$/, '$1')
        for (const type of types.split(/,\s*/)) {
          if (!/^(\w+|\*)$/.test(type)) throw new Error(`Unsupported selector: ${selector}`);
          const key = type + suffix
          if (!handlers.has(key)) handlers.set(key, []);
          handlers.get(key)!.push(listener)
        }
      }
    }

    function dispatch(node: Node, suffix: string) {
      handlers.get('*' + suffix)?.forEach(fn => fn(node))
      handlers.get(node.type + suffix)?.forEach(fn => fn(node))
    }
    source.visit(node => {
      quoteProps(source, node, groups)
      dispatch(node, '')
    }, node => dispatch(node, ':exit'))
    moveSemicolons(source, groups)
    const output = applyEdits(source.text, selectFixes(groups), newline)
    if (output == source.text) return source;
    source = new Source(output, filename)
  }
  throw new Error(`Formatting did not converge for ${filename}`)
}
