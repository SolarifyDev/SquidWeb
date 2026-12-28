import { buildAuthHeaders } from 'utils/request'
import { resolveApiBaseUrl } from 'utils/apiBase'
import { handleUnauthorizedSession } from 'utils/auth'
import { signInReasonForErrorKind } from 'utils/apiErrors'
import { assistantEventsPath } from 'pages/apis/assistantConversation'
import { parseRunEvent, RUN_EVENT, type RunEvent } from './runEvents'
import { readSseStream } from 'utils/sse'

export type FollowOutcome =
  | { kind: 'finished' }
  | { kind: 'aborted' }
  /** The stream is refused (`status` set: the run is gone or not ours) or the connection kept failing (`status` unset). */
  | { kind: 'failed'; status?: number }

export interface FollowRequest {
  conversationId: string
  runId: string
  /** The seq of the last event already seen; the stream starts after it. */
  after: number
  signal: AbortSignal
  onEvent: (event: RunEvent) => void
  /** Pauses between reconnects; replaceable so tests need no real time. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  fetchImpl?: typeof fetch
  backoffMs?: number[]
  /** Consecutive failed connections tolerated before giving up. */
  maxFailures?: number
}

export const RECONNECT_BACKOFF_MS = [500, 1000, 2000, 4000, 8000]
export const MAX_CONSECUTIVE_FAILURES = 8

function sleepFor(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done)
  })
}

// A client error other than a timeout or a rate limit will not go away by asking again.
function isPermanent(status: number) {
  return status >= 400 && status < 500 && status !== 408 && status !== 429
}

/**
 * Follows a run's event stream until `run.finished`. `EventSource` cannot send an Authorization header, so this is a `fetch` carrying
 * the same bearer token and space as every other API call, read as server-sent events. When the connection drops (or the server
 * closes it before the run finished) it reconnects with `after=<last seq seen>` after a growing pause, so no event is seen twice.
 */
export async function followRun(request: FollowRequest): Promise<FollowOutcome> {
  const { signal, onEvent } = request
  const fetchImpl = request.fetchImpl ?? fetch
  const sleep = request.sleep ?? sleepFor
  const backoff = request.backoffMs ?? RECONNECT_BACKOFF_MS
  const maxFailures = request.maxFailures ?? MAX_CONSECUTIVE_FAILURES

  let lastSeq = request.after
  let failures = 0
  let finished = false

  const handle = (data: string, eventName?: string) => {
    const event = parseRunEvent(data, eventName)

    if (!event || event.seq <= lastSeq) return

    lastSeq = event.seq
    failures = 0
    onEvent(event)

    if (event.kind === RUN_EVENT.finished) finished = true
  }

  const connect = async (): Promise<FollowOutcome | null> => {
    const url = `${resolveApiBaseUrl()}${assistantEventsPath(request.conversationId, request.runId, lastSeq)}`
    const headers = buildAuthHeaders()
    const response = await fetchImpl(url, { headers: { ...headers, Accept: 'text/event-stream' }, signal })

    if (response.status === 401) {
      const body = typeof response.json === 'function' ? await response.json().catch(() => null) : null
      const reason = signInReasonForErrorKind(typeof body?.errorKind === 'string' ? body.errorKind : null)
      if (reason) handleUnauthorizedSession(headers.Authorization, reason)
      else handleUnauthorizedSession(headers.Authorization)
      return { kind: 'failed', status: 401 }
    }
    if (isPermanent(response.status)) return { kind: 'failed', status: response.status }
    if (!response.ok || !response.body) throw new Error(`The event stream answered ${response.status}`)

    // The server answered: only connections that fail in a row count towards giving up.
    failures = 0

    await readSseStream(response.body, (message) => {
      if (!finished) handle(message.data, message.event)
    })

    return finished ? { kind: 'finished' } : null
  }

  while (!signal.aborted) {
    try {
      const outcome = await connect()
      if (outcome) return outcome
    } catch {
      if (signal.aborted) break
    }

    if (signal.aborted) break

    failures += 1
    if (failures > maxFailures) return { kind: 'failed' }

    await sleep(backoff[Math.min(failures - 1, backoff.length - 1)], signal)
  }

  return { kind: 'aborted' }
}
