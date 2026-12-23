import type { Request, Result } from './worker.ts'

import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { javascript } from '@codemirror/lang-javascript'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { Compartment, EditorState } from '@codemirror/state'
import { oneDark } from '@codemirror/theme-one-dark'
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view'

import { replay } from './replay.ts'

const example = `import {load,save} from "./config";
import type {Config} from "./types";

const headers={
  "user-agent": "hfmt",
  accept:      "application/json"
  //           ^ Add a space here for Go-style alignment
};

export function update(config:Config){
let start=0,
end=10;
if(config.enabled) save({headers,start,end})
return load()
}`

const language = document.querySelector<HTMLSelectElement>('#language')!
const size = document.querySelector<HTMLSelectElement>('#size')!
const copy = document.querySelector<HTMLButtonElement>('#copy')!
const share = document.querySelector<HTMLButtonElement>('#share')!
const message = document.querySelector<HTMLElement>('#message')!
const error = document.querySelector<HTMLElement>('#error')!
const play = document.querySelector<HTMLButtonElement>('#replay')!
const mode = document.querySelector<HTMLButtonElement>('#mode')!
const tabs = document.querySelectorAll<HTMLButtonElement>('#tabs button')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const params = new URLSearchParams(location.hash.slice(1))
for (const select of [language, size]) {
  const value = params.get(select.id)
  if (Array.from(select.options).some(option => option.value == value)) select.value = value!;
}

const settings = new Compartment()
function extensions() {
  return [
    javascript({ typescript: language.value.startsWith('ts'), jsx: language.value.endsWith('x') }),
    EditorState.tabSize.of(Number(size.value)),
  ]
}

const theme = new Compartment()
const light = syntaxHighlighting(defaultHighlightStyle)
let dark = matchMedia('(prefers-color-scheme: dark)').matches
document.documentElement.classList.toggle('dark', dark)
const common = [lineNumbers(), theme.of(dark ? oneDark : light), settings.of(extensions())]
const input = new EditorView({
  parent: document.querySelector('#input')!,
  doc: params.get('code') ?? example,
  extensions: [
    ...common,
    EditorView.contentAttributes.of({ 'aria-label': 'Input' }),
    history(),
    highlightActiveLine(),
    keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
    EditorView.updateListener.of(update => {
      if (update.docChanged) schedule();
    }),
  ],
})
const output = new EditorView({
  parent: document.querySelector('#output')!,
  extensions: [
    ...common,
    EditorView.contentAttributes.of({ 'aria-label': 'Output', 'tabindex': '0' }),
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
  ],
})

const worker = new Worker('./worker.js', { type: 'module' })
let id = 0
let timer: number
let progress: number
let ready = false
let formatted = ''
let animation: AbortController | undefined
let autoplay = !params.has('code')

function showOutput(value: boolean) {
  animation?.abort()
  document.body.classList.toggle('result', value)
  tabs[0].ariaPressed = String(!value)
  tabs[1].ariaPressed = String(value)
  input.requestMeasure()
  output.requestMeasure()
}

tabs[0].onclick = () => showOutput(false)
tabs[1].onclick = () => showOutput(true)
mode.onclick = () => {
  animation?.abort()
  dark = !dark
  document.documentElement.classList.toggle('dark', dark)
  for (const editor of [input, output]) {
    editor.dispatch({ effects: theme.reconfigure(dark ? oneDark : light) })
  }
}

// Magic Move creates a DOM element per token. Keep large files in the virtualized editor.
function updateReplay() {
  const large = input.state.doc.length + output.state.doc.length > 20000
  play.disabled = copy.disabled || input.state.doc.eq(output.state.doc) || large || reduced.matches
  play.title = reduced.matches ? 'Reduced motion is on' : large ? 'Replay unavailable for large files' : 'Replay formatting'
}

reduced.onchange = () => {
  animation?.abort()
  updateReplay()
}

play.onclick = () => {
  animation?.abort()
  if (!output.dom.clientWidth) showOutput(true);
  animation = new AbortController()
  replay(input, output, animation.signal)
}

function schedule() {
  if (!ready) return;
  id++
  copy.disabled = true
  animation?.abort()
  play.disabled = true
  clearTimeout(progress)
  progress = window.setTimeout(() => {
    if (!error.textContent) message.textContent = 'Formatting…';
  }, 300)
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    worker.postMessage({
      id,
      filename: 'input.' + language.value,
      tabSize: Number(size.value),
      input: input.state.doc.toString(),
    } satisfies Request)
  }, 120)
}

worker.onmessage = ({ data }: MessageEvent<Result | 'ready'>) => {
  if (data == 'ready') {
    ready = true
    schedule()
    return
  }
  if (id != data.id) return;
  clearTimeout(progress)
  if (data.error) {
    showError(data.error)
    return
  }

  error.textContent = ''
  if (formatted != data.output) {
    formatted = data.output
    output.dispatch({ changes: { from: 0, to: output.state.doc.length, insert: formatted } })
  }
  copy.disabled = !formatted
  const source = input.state.doc.toString()
  const label = document.createElement('span')
  label.textContent = formatted == source ? 'Already formatted in ' : 'Formatted in '
  const elapsed = data.duration < 0.1 ? '<0.1' : data.duration.toFixed(1)
  message.replaceChildren(label, elapsed + ' ms')
  updateReplay()
  if (autoplay && source == example && output.dom.clientWidth) play.click();
  autoplay = false
}

// Keep the last successful output and its scroll position while the user fixes the input.
function showError(text: string) {
  autoplay = false
  animation?.abort()
  copy.disabled = play.disabled = true
  if (error.textContent != text) {
    error.textContent = text
    error.scrollTop = 0
  }
  message.textContent = formatted ? 'Last result' : ''
}

worker.onerror = () => {
  ready = false
  clearTimeout(timer)
  clearTimeout(progress)
  showError('Formatter unavailable. Check your connection and reload.')
}

language.onchange = size.onchange = () => {
  for (const editor of [input, output]) {
    editor.dispatch({ effects: settings.reconfigure(extensions()) })
  }
  schedule()
}

const feedback = new Map<HTMLButtonElement, number>()

async function copyText(button: HTMLButtonElement, text: string) {
  const caption = button.querySelector('span')!
  const label = button == share ? 'Copy link' : 'Copy code'
  try {
    await navigator.clipboard.writeText(text)
    caption.textContent = 'Copied'
  } catch {
    caption.textContent = 'Copy failed'
  }
  button.dataset.feedback = caption.textContent
  clearTimeout(feedback.get(button))
  feedback.set(button, window.setTimeout(() => {
    caption.textContent = label
    delete button.dataset.feedback
  }, 1500))
}

copy.onclick = () => copyText(copy, formatted)
share.onclick = () => {
  const url = new URL(location.href)
  url.hash = new URLSearchParams({
    language: language.value,
    size: size.value,
    code: input.state.doc.toString(),
  }).toString()
  return copyText(share, url.href)
}
