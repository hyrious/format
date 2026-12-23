import type { Node } from 'estree'
import type { Source } from './source.ts'

function isImport(node: { type: string }) {
  return node.type == 'ImportDeclaration' || node.type == 'TSImportEqualsDeclaration'
}

function isTypeImport(node: Node) {
  return isImport(node) && 'importKind' in node && node.importKind == 'type'
}

// Keep a file header in place and move adjacent comments with their import.
function startOf(source: Source, node: Node) {
  const previous = source.getTokenBefore(node)
  let line  = node.loc!.start.line
  let start = node.range![0]
  for (const comment of source.getCommentsBefore(node).reverse()) {
    if (comment.loc.end.line < line - 1 || comment.loc.start.line == previous?.loc.end.line) break;
    if (!previous && !/@ts-(ignore|expect-error)|eslint-disable-next-line/.test(comment.value)) break;
    start = comment.range[0]
    line  = comment.loc.start.line
  }
  return start
}

function endOf(source: Source, node: Node) {
  let end = source.getLastToken(node)!
  for (const comment of source.getCommentsAfter(node)) {
    if (comment.loc.start.line != node.loc!.end.line) break;
    end = comment
  }
  return end
}

export function organizeImports(source: Source) {
  const { text, ast, newline } = source
  if (!ast.body.some(isTypeImport)) return text;
  const types: string[] = []
  const first           = ast.body.find(node => !('directive' in node && node.directive))!
  const start           = startOf(source, first)
  let offset = start
  let rest   = ''
  for (const [i, node] of ast.body.entries()) {
    if (!isTypeImport(node)) continue;
    const from = startOf(source, node)
    const last = endOf(source, node)
    const end  = last.range[1]
    types.push(text.slice(from, end))

    const previous = ast.body[i - 1]
    if (previous && !isImport(previous) && previous.range![1] > offset) {
      // Preserve the statement boundary if the next line starts with e.g. '['.
      // The normal semicolon rule removes the separator when ASI is sufficient.
      const boundary = previous.range![1]
      rest += text.slice(offset, boundary)
      if (!rest.endsWith(';')) rest += ';';
      offset = boundary
    }
    // Keep the preceding line break if code follows the import on the same line.
    const before = text.slice(offset, from)
    const next   = source.getTokenAfter(last, { includeComments: true })
    rest += next?.loc.start.line == last.loc.end.line ? before : before.trimEnd()
    offset = end
  }

  rest += text.slice(offset)
  return text.slice(0, start) + types.join(newline) + (rest.trim() ? newline.repeat(2) + rest.trimStart() : rest)
}
