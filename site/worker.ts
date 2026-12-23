import { format } from '../src/format.ts'

export interface Request {
  id: number
  filename: string
  input: string
  tabSize: number
}

export interface Result {
  id: number
  duration: number
  output: string
  error: string
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { id, filename, input, tabSize } = data
  const result: Result = { id, duration: 0, output: '', error: '' }
  try {
    const start = performance.now()
    result.output = format(filename, input, { tabSize })
    result.duration = performance.now() - start
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error)
  }
  self.postMessage(result)
}
self.postMessage('ready')
