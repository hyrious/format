import type { EditorView } from '@codemirror/view'

import { highlightingFor, syntaxTree } from '@codemirror/language'
import { highlightCode } from '@lezer/highlight'
import { syncTokenKeys, toKeyedTokens } from '@shikijs/magic-move/core'
import { MagicMoveRenderer } from '@shikijs/magic-move/renderer'

interface Token {
  content: string
  offset: number
  color: string
}

function tokens({ state }: EditorView, color: (classes: string) => string) {
  const code = state.doc.toString()
  const lines: Token[][] = [[]]
  let offset = 0
  highlightCode(code, syntaxTree(state), { style: tags => highlightingFor(state, tags) }, (content, htmlClass) => {
    lines[lines.length - 1].push({ content, offset, color: color(htmlClass) })
    offset += content.length
  }, () => {
    lines.push([])
    offset++
  })
  return toKeyedTokens(code, lines)
}

// Keep the read-only editor intact underneath the animation.
export async function replay(input: EditorView, output: EditorView, signal: AbortSignal) {
  const layer = document.createElement('div')
  layer.className = 'shiki-magic-move-container'
  layer.setAttribute('aria-hidden', 'true')
  layer.style.left = output.contentDOM.offsetLeft + 'px'
  layer.style.tabSize = String(output.state.tabSize)
  output.scrollDOM.append(layer)
  const remove = () => layer.remove()
  signal.addEventListener('abort', remove, { once: true })
  try {
    // Passing htmlClass would overwrite Magic Move's transition classes on moving tokens.
    const sample = document.createElement('span')
    layer.append(sample)
    const colors = new Map<string, string>()
    function color(classes: string) {
      if (!colors.has(classes)) {
        sample.className = classes
        colors.set(classes, getComputedStyle(sample).color)
      }
      return colors.get(classes)!
    }
    const { from, to } = syncTokenKeys(tokens(input, color), tokens(output, color), { splitTokens: true })
    sample.remove()
    const renderer = new MagicMoveRenderer(layer, {
      duration: 450,
      delayMove: 0.2,
      delayEnter: 0.4,
      animateContainer: false,
    })
    await renderer.render(from)
    if (!signal.aborted) await renderer.render(to);
  } finally {
    remove()
    signal.removeEventListener('abort', remove)
  }
}
