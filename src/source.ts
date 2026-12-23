import type { BaseNode, Node, Position, Program, SourceLocation } from 'estree'

import { visitorKeys } from '@typescript-eslint/visitor-keys'
import { OxcSyntaxError, parse } from 'eslint-parser-oxc'

export type Range = [number, number]
type Span = { range?: Range }
export interface Token {
  type:  string
  value: string
  range: Range
  loc:   SourceLocation
}

// ESTree omits the TypeScript members returned by the parser.
export interface TypeMember extends BaseNode {
  type: `TS${string}`
  key?: Node
  computed?: boolean
  typeAnnotation?: Node
}

type TypeBody =
  | { type: 'TSInterfaceBody', body: TypeMember[] }
  | { type: 'TSTypeLiteral', members: TypeMember[] }

export function objectMembers(node: Node | TypeBody) {
  switch (node.type) {
    case 'ObjectExpression': return node.properties
    case 'TSInterfaceBody': return node.body
    case 'TSTypeLiteral': return node.members
  }
}

type Filter = (token: Token) => boolean
type Options = number | Filter | { includeComments?: boolean, filter?: Filter, skip?: number, count?: number }

function lowerBound(tokens: Token[], offset: number) {
  let lo = 0, hi = tokens.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (tokens[mid].range[0] < offset) lo = mid + 1;
    else hi = mid;
  }
  return lo
}

// The subset of ESLint's SourceCode used by the enabled Stylistic rules.
export class Source {
  readonly isESTree = true
  readonly text: string
  readonly ast: Omit<Program, 'tokens' | 'comments'> & { tokens: Token[], comments: Token[] }
  readonly tokensAndComments: Token[]
  readonly newline: string
  readonly lines: string[] = []
  readonly nodes: Node[] = []
  private readonly events: number[] = []
  private readonly starts = [0]

  constructor(text: string, filePath: string) {
    this.text = text
    try {
      this.ast = parse(text, { filePath }) as unknown as Source['ast']
    } catch (error) {
      if (!(error instanceof OxcSyntaxError)) throw error;
      throw new SyntaxError(`${filePath}:${error.lineNumber}:${error.column + 1} ${error.message}`, { cause: error })
    }
    this.tokensAndComments = this.ast.tokens.concat(this.ast.comments).sort((a, b) => a.range[0] - b.range[0])
    let start = 0
    let newline: string | undefined
    for (const match of text.matchAll(/\r\n|[\n\r\u2028\u2029]/g)) {
      if (match[0] == '\n' || match[0].startsWith('\r')) newline ??= match[0];
      this.lines.push(text.slice(start, match.index))
      start = match.index + match[0].length
      this.starts.push(start)
    }
    this.lines.push(text.slice(start))
    this.newline = newline ?? '\n'

    // Rules may inspect child.parent before the first visitor runs.
    const walk = (node: Node, parent: Node | null) => {
      Object.defineProperty(node, 'parent', { value: parent })
      const id = this.nodes.push(node)
      this.events.push(id)
      for (const key of visitorKeys[node.type] ?? []) {
        const child = Reflect.get(node, key)
        if (Array.isArray(child)) {
          for (const item of child) if (item) walk(item, node);
        } else if (child) {
          walk(child, node)
        }
      }
      this.events.push(-id)
    }
    walk(this.ast as Program, null)
  }

  visit(enter: (node: Node) => void, exit: (node: Node) => void) {
    for (const id of this.events) {
      if (id > 0) enter(this.nodes[id - 1]);
      else exit(this.nodes[-id - 1]);
    }
  }

  getNodeByRangeIndex(index: number) {
    let node: Node = this.nodes[0]
    while (true) {
      let next: Node | undefined
      for (const key of visitorKeys[node.type] ?? []) {
        const child    = Reflect.get(node, key)
        const contains = (n: Node) => n && n.range![0] <= index && index < n.range![1]
        next = Array.isArray(child) ? child.find(contains) : contains(child) ? child : undefined
        if (next) break;
      }
      if (!next) return node;
      node = next
    }
  }

  getLines() { return this.lines }
  getAllComments() { return this.ast.comments }
  getIndexFromLoc(loc: Position) { return this.starts[loc.line - 1] + loc.column }
  getLocFromIndex(index: number) {
    const i = this.starts.findLastIndex(start => start <= index)
    return { line: i + 1, column: index - this.starts[i] }
  }

  getText(node?: Span, before = 0, after = 0) {
    return node ? this.text.slice(Math.max(0, node.range![0] - before), node.range![1] + after) : this.text
  }

  // A numeric argument skips tokens for single-token queries and limits lists otherwise.
  private select(start: number, end: number, options?: Options, reverse = false, single = false) {
    const opts   = typeof options == 'object' ? options : undefined
    const list   = opts?.includeComments ? this.tokensAndComments : this.ast.tokens
    const filter = typeof options == 'function' ? options : opts?.filter
    const count  = single ? 1 : typeof options == 'number' ? options : opts?.count ?? Infinity
    let skip = single && typeof options == 'number' ? options : opts?.skip ?? 0
    const found: Token[] = []
    let i = reverse ? lowerBound(list, end) - 1 : lowerBound(list, start)
    for (; i >= 0 && i < list.length && found.length < count; i += reverse ? -1 : 1) {
      const token = list[i]
      if (token.range[0] < start || token.range[1] > end) break;
      if (filter && !filter(token)) continue;
      if (skip > 0) skip--;
      else found.push(token);
    }
    return reverse ? found.reverse() : found
  }

  getFirstToken(n: Span, o?: Options) { return this.select(...n.range!, o, false, true)[0] ?? null }
  getLastToken(n: Span, o?: Options) { return this.select(...n.range!, o, true, true)[0] ?? null }
  getTokenBefore(n: Span, o?: Options) { return this.select(0, n.range![0], o, true, true)[0] ?? null }
  getTokenAfter(n: Span, o?: Options) { return this.select(n.range![1], Infinity, o, false, true)[0] ?? null }
  getFirstTokenBetween(a: Span, b: Span, o?: Options) { return this.select(a.range![1], b.range![0], o, false, true)[0] ?? null }
  getTokens(n: Span, o?: Options) { return this.select(...n.range!, o) }
  getTokensBetween(a: Span, b: Span, o?: Options) { return this.select(a.range![1], b.range![0], o) }
  getFirstTokens(n: Span, o?: Options) { return this.select(...n.range!, o) }
  getLastTokens(n: Span, o?: Options) { return this.select(...n.range!, o, true) }
  getTokensAfter(n: Span, o?: Options) { return this.select(n.range![1], Infinity, o) }
  getCommentsBefore(n: Span) {
    const start = this.getTokenBefore(n)?.range[1] ?? 0
    return this.select(start, n.range![0], { includeComments: true })
  }
  getCommentsAfter(n: Span) {
    const end = this.getTokenAfter(n)?.range[0] ?? Infinity
    return this.select(n.range![1], end, { includeComments: true })
  }
  getCommentsInside(n: Span) { return this.ast.comments.filter(t => n.range![0] <= t.range[0] && t.range[1] <= n.range![1]) }
  commentsExistBetween(a: Span, b: Span) {
    const comments = this.ast.comments
    const next     = comments[lowerBound(comments, a.range![1])]
    return !!next && next.range[1] <= b.range![0]
  }
  isSpaceBetween(a: Span, b: Span) {
    const start = a.range![1], end = b.range![0]
    const list = this.tokensAndComments
    let offset = start
    for (let i = lowerBound(list, start); i < list.length && list[i].range[0] < end; i++) {
      if (list[i].range[0] > offset) return true;
      offset = list[i].range[1]
    }
    return offset < end
  }
}
