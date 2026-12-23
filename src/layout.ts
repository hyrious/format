import type { Node } from 'estree'
import type { Source, Token, TypeMember } from './source.ts'

import { applyEdits, type Edit } from './engine.ts'
import { objectMembers } from './source.ts'

interface Spacing {
  column: number
  gap: number
}

// Import sorting happens first. Stylistic can change whitespace, quotes and
// semicolons, but preserves the order of assignment and property separators.
function originalSpacing(original: Source, source: Source) {
  function separator(token: Token) {
    return token.type == 'Punctuator' && (token.value == '=' || token.value == ':')
  }
  const separators = source.ast.tokens.filter(separator)
  const spacing = new Map<Token, Spacing>()
  const tokens = original.tokensAndComments
  let index = 0
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!separator(token)) continue;
    const left = token.value == '=' ? tokens[i - 1] : token
    const right = token.value == '=' ? token : tokens[i + 1]
    const column = right.loc.start.column
    const gap = left.loc.end.line == right.loc.start.line ? column - left.loc.end.column : 0
    spacing.set(separators[index++], { column, gap })
  }
  return spacing
}

function assignmentLeft(node: Node | TypeMember) {
  switch (node.type) {
    case 'VariableDeclaration':
      if (node.declarations.length == 1) return assignmentLeft(node.declarations[0]);
      break
    case 'VariableDeclarator':
      if (node.init) return node.id;
      break
    case 'ExpressionStatement':
      const expr = node.expression
      if (expr.type == 'AssignmentExpression' && expr.operator == '=') return expr.left;
  }
}

function alignmentPoint(source: Source, statement: Node | TypeMember) {
  const { start, end } = statement.loc!
  const node = statement.type == 'ExportNamedDeclaration' ? statement.declaration : statement
  if (!node) return;
  const prefix = source.lines[start.line - 1].slice(0, start.column)
  if (node.type != 'VariableDeclarator' && prefix.trim()) return;

  const left = assignmentLeft(node)
  if (left) {
    if (start.line != end.line) return;
    const equal = source.getTokenAfter(left, { includeComments: true })
    if (equal?.value != '=') return;
    const kind = node.type == 'VariableDeclaration' ? node.kind : 'assignment'
    return { kind, separator: equal, left, right: equal }
  }

  let colon: Token | undefined
  if (node.type == 'Property') {
    if (node.method || node.shorthand) return;
    colon = source.getFirstTokenBetween(node.key, node.value, token => token.value == ':')
  } else if ('typeAnnotation' in node && node.typeAnnotation) {
    colon = source.getFirstToken(node.typeAnnotation as Node)
  }
  if (colon?.value != ':') return;
  const value = source.getTokenAfter(colon, { includeComments: true })
  if (value.loc.start.line != start.line) return;
  return { kind: 'value', separator: colon, left: colon, right: value }
}

interface Row extends Spacing {
  start: number
  end: number
  width: number
}

// At a fixed column a different gap signals deliberate padding.
function wantsAlignment(rows: Row[]) {
  const first = rows[0]
  for (const row of rows) {
    if (row.column != first.column || row.gap < 1) return false;
    if (row.gap != first.gap) return true;
  }
  return false
}

function alignGroup(source: Source, rows: Row[], edits: Edit[]) {
  if (!wantsAlignment(rows)) return;
  const column = rows.reduce((max, row) => Math.max(max, row.width), 0) + 1
  for (const { start, end, width } of rows) {
    const text = ' '.repeat(column - width)
    if (source.text.slice(start, end) != text) edits.push({ range: [start, end], text });
  }
}

function createAligner(original: Source, source: Source, edits: Edit[]) {
  const spacing = originalSpacing(original, source)
  return function align(items: (Node | TypeMember)[]) {
    if (items.length < 2) return;
    const rows: Row[] = []
    let lastLine = 0
    let lastKind = ''
    for (const item of items) {
      const point = alignmentPoint(source, item)
      if (!point) continue;
      const { kind, separator, left, right } = point
      const line = item.loc!.start.line
      if (rows.length && (line != lastLine + 1 || kind != lastKind)) {
        alignGroup(source, rows, edits)
        rows.length = 0
      }
      const width = left.loc!.end.column
      rows.push({ start: left.range![1], end: right.range[0], width, ...spacing.get(separator)! })
      lastLine = line
      lastKind = kind
    }
    alignGroup(source, rows, edits)
  }
}

function joinDeclaration(source: Source, node: Node, edits: Edit[]) {
  if (node.loc!.start.line == node.loc!.end.line) return;
  const tokens = source.getTokens(node, { includeComments: true })
  if (tokens.some(token => token.type == 'Line' || token.loc.start.line != token.loc.end.line)) return;
  for (let i = 1; i < tokens.length; i++) {
    const prev = tokens[i - 1], next = tokens[i]
    if (prev.loc.end.line == next.loc.start.line) continue;
    const text = [',', ';'].includes(next.value) || (prev.value == '{' && next.value == '}') ? '' : ' '
    edits.push({ range: [prev.range[1], next.range[0]], text })
  }
}

function startsNewLine(item: Node, i: number, items: Node[]) {
  return i == 0 || items[i - 1].loc!.end.line < item.loc!.start.line
}

function indentDeclarators(source: Source, items: Node[], edits: Edit[]) {
  // Stylistic emits a tab per alignment column after the keyword.
  const first  = items[0].loc!.start
  const prefix = source.lines[first.line - 1].slice(0, first.column).replace(/[^\t]/g, ' ')
  for (const item of items.slice(1)) {
    const { line, column } = item.loc!.start
    if (line == first.line || column != first.column) continue;
    if (source.lines[line - 1].slice(0, column).trim()) continue;
    const end = item.range![0]
    edits.push({ range: [end - column, end], text: prefix })
  }
}

// Use the final token positions after Stylistic has normalized whitespace.
export function layout(original: Source, source: Source, tabs: boolean) {
  const edits: Edit[] = []
  const align = createAligner(original, source, edits)
  for (const node of source.nodes) {
    const members = objectMembers(node)
    if (members) {
      align(members)
      continue
    }
    switch (node.type) {
      case 'ClassBody':
      case 'Program':
      case 'BlockStatement':
      case 'StaticBlock':
        align(node.body)
        break
      case 'VariableDeclaration':
        if (node.declarations.length < 2) break;
        if (tabs) indentDeclarators(source, node.declarations, edits);
        if (node.declarations.every(startsNewLine)) align(node.declarations);
        break
      case 'SwitchCase':
        align(node.consequent)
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
