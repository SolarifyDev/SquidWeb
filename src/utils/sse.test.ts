import { describe, expect, it } from 'vitest'
import { createSseParser, readSseStream, type SseMessage } from './sse'

function parse(chunks: string[]) {
  const messages: SseMessage[] = []
  const parser = createSseParser((message) => messages.push(message))
  chunks.forEach((chunk) => parser.push(chunk))
  return messages
}

const EVENT = 'id: 7\nevent: text.delta\ndata: {"seq":7}\n\n'

describe('createSseParser', () => {
  it('parsesOneEvent', () => {
    expect(parse([EVENT])).toEqual([{ id: '7', event: 'text.delta', data: '{"seq":7}' }])
  })

  it('givesTheSameEventsHoweverTheTextIsSplit', () => {
    const text = EVENT + 'id: 8\nevent: tool.started\ndata: {"seq":8}\n\n'
    const whole = parse([text])

    for (let cut = 1; cut < text.length; cut++) expect(parse([text.slice(0, cut), text.slice(cut)])).toEqual(whole)
    expect(parse(text.split(''))).toEqual(whole)
    expect(whole).toHaveLength(2)
  })

  it('joinsMultipleDataLinesWithANewline', () => {
    expect(parse(['data: first\ndata: second\n\n'])[0].data).toBe('first\nsecond')
  })

  it('ignoresCommentsAndKeepAlivesAndEventsWithoutData', () => {
    expect(parse([': keep-alive\n\n', ': another\n', 'event: lonely\n\n', EVENT])).toEqual([{ id: '7', event: 'text.delta', data: '{"seq":7}' }])
  })

  it('understandsCrLfAndLoneCrLineBreaksEvenWhenSplitBetweenChunks', () => {
    expect(parse(['id: 1\r\ndata: a\r\n\r\n'])).toHaveLength(1)
    expect(parse(['data: a\r\r', 'data: b\n\n']).map((message) => message.data)).toEqual(['a', 'b'])
    expect(parse(['data: a\r', '\n\r', '\ndata: b\n\n'])).toEqual([{ id: undefined, event: 'message', data: 'a' }, { id: undefined, event: 'message', data: 'b' }])
  })

  it('keepsTheValueAfterTheFirstColonAndStripsOneLeadingSpace', () => {
    expect(parse(['data:  two spaces: and a colon\n\n'])[0].data).toBe(' two spaces: and a colon')
    expect(parse(['data:tight\n\n'])[0].data).toBe('tight')
  })

  it('doesNotDispatchAnEventCutOffByTheEndOfTheStream', () => {
    expect(parse(['data: done\n\ndata: cut'])).toHaveLength(1)
  })

  it('dispatchesTheFinalEventAsSoonAsItsBlankLineArrives', () => {
    expect(parse(['id: 9\nevent: run.finished\ndata: {}\n', '\n'])).toEqual([{ id: '9', event: 'run.finished', data: '{}' }])
  })
})

describe('readSseStream', () => {
  it('decodesMultiByteCharactersSplitAcrossChunks', async () => {
    const bytes = new TextEncoder().encode('data: héllo 日本\n\n')
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3))
        controller.close()
      },
    })
    const seen: string[] = []

    await readSseStream(body, (message) => seen.push(message.data))

    expect(seen).toEqual(['héllo 日本'])
  })
})
