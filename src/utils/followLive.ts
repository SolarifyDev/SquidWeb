import { resolveApiBaseUrl } from './apiBase'
import { extractUnauthorizedInfo, handleUnauthorizedSession } from './auth'
import { buildAuthHeaders } from './request'
import { readSseStream, type SseMessage } from './sse'

export type LiveEventName = 'snapshot' | 'change' | 'finished'

/** `unavailable`: there is no stream to follow here (an older server, a proxy that holds it back, too many open): read the work another way. */
export type LiveOutcome = 'finished' | 'unavailable' | 'aborted'

export interface FollowLiveRequest {
  /** The events of one piece of work, e.g. `/v2/tasks/42/events`. */
  path: string
  /** The number of the last line already held; the stream goes on after it. */
  after: number
  signal: AbortSignal
  onEvent: (name: LiveEventName, data: unknown) => void
  /** The stream broke and is being opened again; the next event ends this. */
  onLost?: () => void
  /** Pauses between reconnects, and chance; replaceable so tests need neither. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  random?: () => number
}

/** An open stream brings its first event at once. One that does not is being held back on its way. */
export const FIRST_EVENT_MS = 10_000
/** The server fills a silence every 15 seconds. */
export const SILENCE_MS = 40_000
export const MAX_FAILURES = 4
const FIRST_PAUSE_MS = 1_000
const LONGEST_PAUSE_MS = 8_000

export function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done)
  })
}

/**
 * Follows a piece of long work until it is finished. A stream that breaks is opened again after the last line seen, after a random pause so
 * that a restarted server does not meet everybody at once.
 */
export async function followLive(request: FollowLiveRequest): Promise<LiveOutcome> {
  const { signal, onEvent, onLost } = request
  const sleep = request.sleep ?? pause
  const random = request.random ?? Math.random

  let after = request.after
  let failures = 0

  /** One connection. Null when it broke and may be opened again. */
  const connect = async (): Promise<LiveOutcome | null> => {
    const connection = new AbortController()
    const leave = () => connection.abort()
    signal.addEventListener('abort', leave)

    let outcome: LiveOutcome | null = null
    let heard = false
    let timer = setTimeout(() => { outcome = 'unavailable'; leave() }, FIRST_EVENT_MS)

    const waitOn = () => {
      clearTimeout(timer)
      timer = setTimeout(leave, SILENCE_MS)
    }

    const onMessage = (message: SseMessage) => {
      if (outcome || signal.aborted || message.event === 'ended') return

      heard = true
      waitOn()
      failures = 0
      if (message.id) after = Number(message.id)
      onEvent(message.event as LiveEventName, JSON.parse(message.data))
      if (message.event === 'finished') outcome = 'finished'
    }

    try {
      const headers = buildAuthHeaders()
      const response = await fetch(`${resolveApiBaseUrl()}${request.path}?after=${after}`, { headers: { ...headers, Accept: 'text/event-stream' }, signal: connection.signal })

      if (response.status === 401) {
        const body = typeof response.json === 'function' ? await response.json().catch(() => null) : null
        const { reason } = extractUnauthorizedInfo(body, response.headers)
        if (reason) handleUnauthorizedSession(headers.Authorization, reason)
        else handleUnauthorizedSession(headers.Authorization)
      }
      if (response.status >= 400 && response.status < 500) return 'unavailable'
      // An older server that does not know the route may answer with the page itself.
      if (response.ok && !response.headers.get('content-type')?.startsWith('text/event-stream')) return 'unavailable'
      if (!response.ok || !response.body) return null

      await readSseStream(response.body, onMessage, () => { if (heard) waitOn() })

      return outcome
    } catch {
      return outcome
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', leave)
      leave()
    }
  }

  while (!signal.aborted) {
    const outcome = await connect()

    if (signal.aborted) break
    if (outcome) return outcome

    failures += 1
    if (failures > MAX_FAILURES) return 'unavailable'

    onLost?.()
    await sleep(random() * Math.min(FIRST_PAUSE_MS * 2 ** failures, LONGEST_PAUSE_MS), signal)
  }

  return 'aborted'
}
