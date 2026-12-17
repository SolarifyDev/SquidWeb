/** The model call failed in a way worth another try and will be tried again after a wait (`model.retrying`); `at` is when this screen saw it. */
export interface ModelRetry {
  attempt: number
  /** Present when the server says how many tries there are. */
  maxAttempts?: number
  waitSeconds: number
  reason: string
  at: number
}

const REASON_TEXT: Record<string, string> = {
  rate_limited: 'The model is limiting requests.',
  server_error: 'The model is busy.',
  unreachable: 'The model could not be reached.',
  connection_lost: 'The connection to the model was lost.',
  stream_ended_early: 'The model stopped answering part way.',
  request_timeout: 'The model took too long to answer.',
  conflict: 'The model reported a conflict.',
}

const UNKNOWN_REASON_TEXT = 'The model did not answer.'

/** What the working banner says while the run waits to try the model again; null when it is not waiting. */
export function retryNotice(retry: ModelRetry | null, now: number): string | null {
  if (!retry) return null

  const reason = REASON_TEXT[retry.reason] ?? UNKNOWN_REASON_TEXT
  const remaining = Math.ceil((retry.at + retry.waitSeconds * 1000 - now) / 1000)
  const wait = remaining > 0 ? `in ${remaining} s` : 'now'

  return `${reason} Retrying ${wait} (attempt ${retry.attempt}${retry.maxAttempts ? ` of ${retry.maxAttempts}` : ''})`
}
