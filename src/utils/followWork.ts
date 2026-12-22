import { apiErrorCode } from './apiErrors'
import { followLive, pause, type LiveEventName } from './followLive'

/** How often the work is read while there is no stream. */
export const ASK_MS = 3_000
/** How often it is read by something that may not have a stream. */
export const SLOW_ASK_MS = 10_000
/** How long a page that has to ask waits before it tries the stream again. */
export const RETRY_STREAM_MS = 60_000
/** A page out of sight gives its connection back after this long: without HTTP/2 a browser has only six for one server. */
export const HIDDEN_MS = 10_000

/** `asking`: there is no stream, so the work is read every few seconds. `refused`: this person may not read it any more, or it is gone; following has stopped. */
export type LiveConnection = 'live' | 'reconnecting' | 'asking' | 'refused'

/** The same question would get the same answer. */
export const isRefusal = (error: unknown) => [401, 403, 404].includes(apiErrorCode(error) ?? 0)

export interface FollowWork<Answer> {
  /** The events of one piece of work, e.g. `/v2/tasks/42/events`. */
  path: string
  /** The number of the last line held; a stream goes on after it. */
  after: () => number
  signal: AbortSignal
  onEvent: (name: LiveEventName, data: unknown) => void
  /** Reads the work without the stream. */
  ask: () => Promise<Answer>
  onAnswer: (answer: Answer) => void
  onConnection: (connection: LiveConnection) => void
  /** Only reads the work now and then: the browser's few connections are needed elsewhere. */
  withoutStream?: boolean
}

/**
 * Follows a piece of long work by its stream until it is finished. Whenever no stream speaks (it has not begun, it broke, there is none) the work
 * is read every few seconds instead, and the stream is tried again after a while. Throws the refusal when the work may not be read any more.
 */
export async function followWork<Answer>({ path, after, signal, onEvent, ask, onAnswer, onConnection, withoutStream = false }: FollowWork<Answer>): Promise<'finished' | 'aborted'> {
  const own = new AbortController()
  const leave = () => own.abort()
  signal.addEventListener('abort', leave)
  if (signal.aborted) leave()

  let asking: AbortController | null = null
  let refusal: { error: unknown } | null = null

  const startAsking = () => {
    if (asking || own.signal.aborted) return

    const turn = asking = new AbortController()
    let isWaiting = false
    const timer = setInterval(() => {
      if (isWaiting) return
      isWaiting = true
      // An answer that was on its way when the stream took over is older than what the stream brought.
      ask().then((answer) => { if (!turn.signal.aborted) onAnswer(answer) }).catch((error) => {
        // Any other failure: the next one may do better.
        if (turn.signal.aborted || !isRefusal(error)) return
        refusal = { error }
        leave()
      }).finally(() => { isWaiting = false })
    }, withoutStream ? SLOW_ASK_MS : ASK_MS)
    turn.signal.addEventListener('abort', () => clearInterval(timer))
  }
  const stopAsking = () => {
    asking?.abort()
    asking = null
  }
  own.signal.addEventListener('abort', stopAsking)

  let hasSpoken = false

  try {
    while (!own.signal.aborted) {
      startAsking()
      if (withoutStream) {
        await pause(RETRY_STREAM_MS, own.signal)
        continue
      }

      const outcome = await followLive({
        path,
        after: after(),
        signal: own.signal,
        onLost: () => {
          startAsking()
          if (hasSpoken) onConnection('reconnecting')
        },
        onEvent: (name, data) => {
          stopAsking()
          hasSpoken = true
          onConnection('live')
          onEvent(name, data)
        },
      })

      if (outcome === 'finished') return outcome
      if (outcome === 'aborted') break

      hasSpoken = false
      onConnection('asking')
      startAsking()
      await pause(RETRY_STREAM_MS * (0.75 + Math.random() / 2), own.signal)
    }
  } finally {
    leave()
    signal.removeEventListener('abort', leave)
  }

  if (refusal) throw (refusal as { error: unknown }).error
  return 'aborted'
}

/** Runs `follow` while the page is in sight, and again when it comes back. Its signal ends once the page has been out of sight for a while, and when `follow` returns by itself: then it is over. */
export async function whileInSight(signal: AbortSignal, follow: (signal: AbortSignal) => Promise<void>): Promise<void> {
  while (!signal.aborted) {
    const sight = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      clearTimeout(timer)
      if (document.hidden) timer = setTimeout(() => sight.abort(), HIDDEN_MS)
    }
    const leave = () => sight.abort()

    look()
    document.addEventListener('visibilitychange', look)
    signal.addEventListener('abort', leave)
    let isOver = false
    try {
      await follow(sight.signal)
      isOver = !sight.signal.aborted
    } finally {
      sight.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', look)
      signal.removeEventListener('abort', leave)
    }

    if (isOver) return
    await untilInSight(signal)
  }
}

function untilInSight(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const look = () => {
      if (document.hidden && !signal.aborted) return
      document.removeEventListener('visibilitychange', look)
      signal.removeEventListener('abort', look)
      resolve()
    }

    document.addEventListener('visibilitychange', look)
    signal.addEventListener('abort', look)
    look()
  })
}
