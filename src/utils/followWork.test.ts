import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { followLive, type FollowLiveRequest, type LiveOutcome } from './followLive'
import { ASK_MS, followWork, HIDDEN_MS, whileInSight } from './followWork'

vi.mock('./followLive', async (importActual) => ({ ...(await importActual<typeof import('./followLive')>()), followLive: vi.fn() }))

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const show = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

let stream: { request: FollowLiveRequest; end: (outcome: LiveOutcome) => void }

describe('following long work', () => {
  const ask = vi.fn()
  const onAnswer = vi.fn()
  const onConnection = vi.fn()
  const follow = (signal = new AbortController().signal) => followWork({ path: '/v2/work/1/events', after: () => 0, signal, onEvent: vi.fn(), ask, onAnswer, onConnection })

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    ask.mockReset().mockResolvedValue('answer')
    vi.mocked(followLive).mockImplementation((request) => new Promise((end) => {
      stream = { request, end }
      request.signal.addEventListener('abort', () => end('aborted'))
    }))
  })
  afterEach(() => { show(false); vi.useRealTimers() })

  it('asks while the stream is broken and stops when it speaks again', async () => {
    void follow()
    stream.request.onEvent('snapshot', {})
    await pass(ASK_MS * 3)
    expect(ask).not.toHaveBeenCalled()

    stream.request.onLost!()
    await pass(ASK_MS * 2)
    expect(onAnswer).toHaveBeenCalledTimes(2)
    expect(onConnection).toHaveBeenLastCalledWith('reconnecting')

    stream.request.onEvent('snapshot', {})
    await pass(ASK_MS * 3)
    expect(ask).toHaveBeenCalledTimes(2)
    expect(onConnection).toHaveBeenLastCalledWith('live')
  })

  it('does not ask again before the last question is answered', async () => {
    let answer = (_: string) => {}
    ask.mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
    void follow()

    await pass(ASK_MS * 4)
    expect(ask).toHaveBeenCalledTimes(1)
    answer('late')
    await pass(ASK_MS)
    expect(ask).toHaveBeenCalledTimes(2)
  })

  it('leaves nothing behind when it is left', async () => {
    const leaving = new AbortController()
    const followed = follow(leaving.signal)
    leaving.abort()

    await expect(followed).resolves.toBe('aborted')
    await pass(ASK_MS * 3)
    expect(ask).not.toHaveBeenCalled()
  })

  it.each([['ends by itself', true], ['is left', false]])('is not started again in sight once it %s', async (_, endsItself) => {
    const leaving = new AbortController()
    const run = vi.fn((signal: AbortSignal) => new Promise<void>((resolve) => { if (endsItself) resolve(); else signal.addEventListener('abort', () => resolve()) }))
    const watched = whileInSight(leaving.signal, run)

    if (!endsItself) {
      show(true)
      await pass(HIDDEN_MS)
      leaving.abort()
    }
    await watched
    expect(run.mock.calls[0][0].aborted).toBe(true)
    show(false)
    expect(run).toHaveBeenCalledTimes(1)
  })
})
