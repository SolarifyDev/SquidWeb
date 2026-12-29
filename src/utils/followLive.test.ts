import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FIRST_EVENT_MS, followLive, MAX_FAILURES, SILENCE_MS, type FollowLiveRequest } from './followLive'
import { handleUnauthorizedSession } from './auth'

vi.mock('./request', () => ({ buildAuthHeaders: () => ({ Authorization: 'Bearer mine', 'X-Space-Id': '1' }) }))
vi.mock('./auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./auth')>()
  return { ...actual, handleUnauthorizedSession: vi.fn() }
})

const encoder = new TextEncoder()
const event = (name: string, data: unknown, id?: number) => `event: ${name}\n${id == null ? '' : `id: ${id}\n`}data: ${JSON.stringify(data)}\n\n`

/** One answer of the server: what it sends, and whether it then closes or stays open. Ends when the reader leaves, as a real one does. */
const stream = (chunks: string[], stays = false) => (init: RequestInit) =>
  new Response(new ReadableStream({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)))
      if (!stays) controller.close()
      else init.signal!.addEventListener('abort', () => controller.error(new DOMException('left', 'AbortError')))
    },
  }), { headers: { 'content-type': 'text/event-stream' } })

const answers = (...list: ((init: RequestInit) => Response)[]) => {
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => (list.length > 1 ? list.shift()! : list[0])(init))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const follow = (more: Partial<FollowLiveRequest> = {}) => {
  const events: [string, unknown][] = []
  const sleeps: number[] = []
  const outcome = followLive({
    path: '/v2/tasks/42/events', after: 7, signal: new AbortController().signal,
    onEvent: (name, data) => events.push([name, data]), sleep: async (ms) => { sleeps.push(ms) }, random: () => 1, ...more,
  })
  return { outcome, events, sleeps }
}

const afterOf = (fetchMock: ReturnType<typeof answers>) => fetchMock.mock.calls.map(([url]) => new URL(url).searchParams.get('after'))

describe('followLive', () => {
  beforeEach(() => { vi.clearAllMocks() })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('passes every event on until the work is finished, with the sign-in and the space', async () => {
    const fetchMock = answers(stream([event('snapshot', { resumed: true }, 7), ': keep-alive\n\n', event('change', { a: 1 }, 8), event('finished', { b: 2 }, 9), event('change', { late: true })]))
    const { outcome, events } = follow()

    expect(await outcome).toBe('finished')
    expect(events).toEqual([['snapshot', { resumed: true }], ['change', { a: 1 }], ['finished', { b: 2 }]])
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/api\/v2\/tasks\/42\/events\?after=7$/)
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer mine', 'X-Space-Id': '1', Accept: 'text/event-stream' })
  })

  it.each([
    ['breaks', stream([event('snapshot', {}, 8)])],
    ['is ended by the server', stream([event('snapshot', {}, 8), event('ended', { reason: 'reconnect' })])],
  ])('goes on after the last line when the stream %s, after a random pause', async (_, first) => {
    const fetchMock = answers(first, () => new Response('', { status: 503 }), stream([event('finished', {}, 9)]))
    const onLost = vi.fn()
    const { outcome, events, sleeps } = follow({ onLost, random: () => 0.5 })

    expect(await outcome).toBe('finished')
    expect(events.map(([name]) => name)).toEqual(['snapshot', 'finished'])
    expect(afterOf(fetchMock)).toEqual(['7', '8', '8'])
    expect(sleeps).toEqual([1000, 2000])
    expect(onLost).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['an older server without the route', () => new Response('{}', { status: 404 })],
    ['an older server that answers with the page', () => new Response('<html>', { headers: { 'content-type': 'text/html' } })],
    ['too many open streams', () => new Response('{}', { status: 429 })],
  ])('has no stream with %s, and does not try again', async (_, answer) => {
    const fetchMock = answers(answer)

    expect(await follow().outcome).toBe('unavailable')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(handleUnauthorizedSession).not.toHaveBeenCalled()
  })

  it('ends the session that was refused', async () => {
    answers(() => new Response('', { status: 401 }))

    expect(await follow().outcome).toBe('unavailable')
    expect(handleUnauthorizedSession).toHaveBeenCalledWith('Bearer mine')
  })

  it('passes two-factor-required when a 401 stream response carries TwoFactorRequired or RFC 9470 WWW-Authenticate', async () => {
    answers(() => new Response(JSON.stringify({ code: 401, errorKind: 'TwoFactorRequired' }), { status: 401, headers: { 'content-type': 'application/json' } }))
    expect(await follow().outcome).toBe('unavailable')
    expect(handleUnauthorizedSession).toHaveBeenCalledWith('Bearer mine', 'two-factor-required')

    vi.mocked(handleUnauthorizedSession).mockClear()
    answers(() => new Response('', { status: 401, headers: { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication"' } }))
    expect(await follow().outcome).toBe('unavailable')
    expect(handleUnauthorizedSession).toHaveBeenCalledWith('Bearer mine', 'two-factor-required')
  })

  it('gives up when the server stays away', async () => {
    const fetchMock = answers(() => { throw new TypeError('network') })
    const { outcome, sleeps } = follow()

    expect(await outcome).toBe('unavailable')
    expect(fetchMock).toHaveBeenCalledTimes(MAX_FAILURES + 1)
    expect(sleeps).toEqual([2000, 4000, 8000, 8000])
  })

  it('does not give up on a stream that breaks often but gets on', async () => {
    const breaks = Array.from({ length: MAX_FAILURES * 2 }, (_, i) => stream([event('change', {}, 8 + i)]))
    answers(...breaks, stream([event('finished', {}, 99)]))
    const { outcome, sleeps } = follow()

    expect(await outcome).toBe('finished')
    expect(new Set(sleeps)).toEqual(new Set([2000]))
  })

  it('has no stream when a proxy holds the first event back, even if comments get through', async () => {
    vi.useFakeTimers()
    answers(stream([': keep-alive\n\n'], true))
    const { outcome } = follow()

    await vi.advanceTimersByTimeAsync(FIRST_EVENT_MS)
    expect(await outcome).toBe('unavailable')
  })

  it('opens a stream again that fell silent', async () => {
    vi.useFakeTimers()
    const fetchMock = answers(stream([event('snapshot', {}, 8)], true), stream([event('finished', {}, 9)]))
    const { outcome } = follow()

    await vi.advanceTimersByTimeAsync(SILENCE_MS - 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(await outcome).toBe('finished')
  })

  it('stops when the reader leaves, open or waiting', async () => {
    const leaving = new AbortController()
    const fetchMock = answers(stream([event('snapshot', {}, 8)], true))
    const { outcome, events } = follow({ signal: leaving.signal })

    await vi.waitFor(() => expect(events).toHaveLength(1))
    leaving.abort()
    expect(await outcome).toBe('aborted')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
