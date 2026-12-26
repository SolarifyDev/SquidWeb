import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAuthSession, clearAuthSession, handleUnauthorizedSession } from 'utils/auth'
import { followRun } from './followRun'
import type { RunEvent } from './runEvents'

vi.mock('utils/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/auth')>()
  return { ...actual, handleUnauthorizedSession: vi.fn() }
})

const frame = (seq: number, kind: string, payload: object = {}) => `id: ${seq}\nevent: ${kind}\ndata: ${JSON.stringify({ seq, kind, payload })}\n\n`

function streamOf(...chunks: string[]) {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)))
      controller.close()
    },
  })
}

const ok = (...chunks: string[]) => ({ status: 200, ok: true, body: streamOf(...chunks) }) as unknown as Response
const status = (code: number) => ({ status: code, ok: false, body: null }) as unknown as Response

function run(responses: Array<Response | Error>, after = 0) {
  const events: RunEvent[] = []
  const fetchImpl = vi.fn(async () => {
    const next = responses.shift()
    if (next instanceof Error) throw next
    return next ?? status(500)
  })
  const sleep = vi.fn(async () => {})
  const controller = new AbortController()
  const done = followRun({ conversationId: 'c1', runId: 'r1', after, signal: controller.signal, onEvent: (event) => events.push(event), fetchImpl: fetchImpl as unknown as typeof fetch, sleep, backoffMs: [10, 20] })

  return { done, events, fetchImpl, sleep, controller }
}

const urlOf = (fetchImpl: { mock: { calls: unknown[][] } }, call: number) => String(fetchImpl.mock.calls[call][0])

describe('followRun', () => {
  beforeEach(() => {
    // The test environment may not provide a usable localStorage, so give the auth helpers one.
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) })
    Object.defineProperty(window, 'localStorage', { value: globalThis.localStorage, configurable: true })
    setAuthSession('token-123')
    window.location.hash = '#/Spaces-4/projects'
  })

  afterEach(() => {
    clearAuthSession()
    vi.unstubAllGlobals()
    window.location.hash = ''
  })

  it('sendsTheSameBearerTokenAndSpaceAsEveryOtherApiCall', async () => {
    const { done, fetchImpl } = run([ok(frame(1, 'run.finished', { status: 'Completed' }))])

    await done

    const init = (fetchImpl.mock.calls[0] as unknown[])[1] as RequestInit
    expect(init.headers).toMatchObject({ Authorization: 'Bearer token-123', 'X-Space-Id': '4', Accept: 'text/event-stream' })
    expect(urlOf(fetchImpl, 0)).toMatch(/\/api\/v2\/assistant-conversations\/c1\/runs\/r1\/events\?after=0$/)
  })

  it('deliversEventsInOrderAndStopsAtRunFinished', async () => {
    const { done, events } = run([ok(frame(1, 'run.started'), frame(2, 'text.delta', { text: 'hi' }), frame(3, 'run.finished', { status: 'Completed' }))])

    expect(await done).toEqual({ kind: 'finished' })
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3])
  })

  it('reassemblesAnEventSplitAcrossChunks', async () => {
    const text = frame(1, 'text.delta', { text: 'split' }) + frame(2, 'run.finished', { status: 'Completed' })
    const { done, events } = run([ok(text.slice(0, 17), text.slice(17, 60), text.slice(60))])

    await done

    expect(events).toHaveLength(2)
    expect(events[0].payload).toEqual({ text: 'split' })
  })

  it('reconnectsWithAfterSetToTheLastSeqAfterTheStreamDropsAndNeverRepeatsAnEvent', async () => {
    const { done, events, fetchImpl, sleep } = run([
      ok(frame(1, 'run.started'), frame(2, 'text.delta', { text: 'a' })),
      ok(frame(2, 'text.delta', { text: 'a' }), frame(3, 'text.delta', { text: 'b' }), frame(4, 'run.finished', { status: 'Completed' })),
    ])

    expect(await done).toEqual({ kind: 'finished' })
    expect(urlOf(fetchImpl, 1)).toMatch(/after=2$/)
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4])
    expect(sleep).toHaveBeenCalledTimes(1)
  })

  it('reconnectsAfterANetworkError', async () => {
    const { done, events, fetchImpl } = run([new TypeError('network down'), ok(frame(1, 'run.finished', { status: 'Completed' }))])

    expect(await done).toEqual({ kind: 'finished' })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(events).toHaveLength(1)
  })

  it('startsAfterTheSeqItWasGiven', async () => {
    const { done, events, fetchImpl } = run([ok(frame(5, 'text.delta', { text: 'old' }), frame(6, 'run.finished', { status: 'Completed' }))], 5)

    await done

    expect(urlOf(fetchImpl, 0)).toMatch(/after=5$/)
    expect(events.map((event) => event.seq)).toEqual([6])
  })

  it('givesUpWhenTheServerRefusesTheStreamForGood', async () => {
    const { done, fetchImpl } = run([status(404)])

    expect(await done).toEqual({ kind: 'failed', status: 404 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('namesTheSignInItWasRefusedWith_SoOneAPasswordChangeReplacedEndsNothing', async () => {
    const { done } = run([status(401)])

    expect(await done).toEqual({ kind: 'failed', status: 401 })
    expect(handleUnauthorizedSession).toHaveBeenCalledWith('Bearer token-123')
  })

  it('retriesAServerError_ThenGivesUpAfterTooManyInARow', async () => {
    const events: RunEvent[] = []
    const fetchImpl = vi.fn(async () => status(503))

    const outcome = await followRun({ conversationId: 'c', runId: 'r', after: 0, signal: new AbortController().signal, onEvent: (event) => events.push(event), fetchImpl: fetchImpl as unknown as typeof fetch, sleep: async () => {}, backoffMs: [1], maxFailures: 3 })

    expect(outcome).toEqual({ kind: 'failed' })
    expect(fetchImpl).toHaveBeenCalledTimes(4)
  })

  it('stopsQuietlyWhenAborted', async () => {
    const { done, controller } = run([new Error('boom'), ok(frame(1, 'run.finished'))])

    controller.abort()

    expect(await done).toEqual({ kind: 'aborted' })
  })

  it('countsOnlyConsecutiveFailedConnections_ASuccessfulConnectStartsTheCountAgain', async () => {
    const responses: Array<Response | Error> = [new Error('down'), ok(), new Error('down'), ok(), new Error('down'), ok(frame(1, 'run.finished', { status: 'Completed' }))]
    const fetchImpl = vi.fn(async () => {
      const next = responses.shift()
      if (next instanceof Error) throw next
      return next as Response
    })

    const outcome = await followRun({ conversationId: 'c', runId: 'r', after: 0, signal: new AbortController().signal, onEvent: () => {}, fetchImpl: fetchImpl as unknown as typeof fetch, sleep: async () => {}, backoffMs: [1], maxFailures: 2 })

    expect(outcome).toEqual({ kind: 'finished' })
  })
})
