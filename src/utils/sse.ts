/** One dispatched server-sent event: its `id`, `event` name (default `message`) and `data` (data lines joined by a newline). */
export interface SseMessage {
  id?: string
  event: string
  data: string
}

export interface SseParser {
  /** Feeds the next piece of text; it may end anywhere, even between the `\r` and `\n` of one line break. */
  push: (chunk: string) => void
}

/**
 * A parser for the `text/event-stream` format. An event is dispatched when its blank line arrives; comment lines (the server's
 * keep-alives) are ignored, and an event cut off by the end of the stream is never dispatched, as the format says.
 */
export function createSseParser(onMessage: (message: SseMessage) => void): SseParser {
  let buffer = ''
  let id: string | undefined
  let event = ''
  let data: string[] = []

  const dispatch = () => {
    if (data.length > 0) onMessage({ id, event: event || 'message', data: data.join('\n') })
    event = ''
    data = []
  }

  const readLine = (line: string) => {
    if (line === '') return dispatch()
    if (line.startsWith(':')) return

    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    const raw = colon === -1 ? '' : line.slice(colon + 1)
    const value = raw.startsWith(' ') ? raw.slice(1) : raw

    if (field === 'data') data.push(value)
    else if (field === 'event') event = value
    else if (field === 'id' && !value.includes('\0')) id = value
  }

  // A trailing "\r" is held back: the "\n" that completes a "\r\n" may be in the next chunk.
  const nextBreak = (from: number) => {
    for (let i = from; i < buffer.length; i++) {
      const char = buffer[i]
      if (char === '\n') return { end: i, next: i + 1 }
      if (char !== '\r') continue
      if (i === buffer.length - 1) return null
      return { end: i, next: buffer[i + 1] === '\n' ? i + 2 : i + 1 }
    }
    return null
  }

  return {
    push(chunk: string) {
      buffer += chunk

      let start = 0
      for (let found = nextBreak(start); found; found = nextBreak(start)) {
        readLine(buffer.slice(start, found.end))
        start = found.next
      }

      buffer = buffer.slice(start)
    },
  }
}

/** Reads a response body as server-sent events until the stream ends. `onBytes` hears everything that arrives, keep-alive comments too. */
export async function readSseStream(body: ReadableStream<Uint8Array>, onMessage: (message: SseMessage) => void, onBytes?: () => void): Promise<void> {
  const parser = createSseParser(onMessage)
  const decoder = new TextDecoder()
  const reader = body.getReader()

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      onBytes?.()
      parser.push(decoder.decode(value, { stream: true }))
    }
    parser.push(decoder.decode())
  } finally {
    reader.releaseLock()
  }
}
