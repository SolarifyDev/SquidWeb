/** The outcome of a real connection attempt by an account or a deployment target. */
export interface ConnectionTestResult {
  successful: boolean
  /** One plain sentence saying why the connection failed (or what succeeded). */
  cause: string | null
  /** Raw output of the probe, for when the cause is not enough. */
  output: string | null
  /** Who the server authenticated as when known: an ARN, Azure client id, GCP service account email or certificate subject. */
  identity: string | null
  /** False for account types that can only be proven by a target that uses them (Token, UsernamePassword, OpenClaw). */
  verifiable: boolean
  checkedAt: string | null
}

/** A real login against a cloud provider or cluster can take far longer than the default request timeout. */
export const CONNECTION_TEST_TIMEOUT_MS = 2 * 60 * 1000

/**
 * Splits a recorded health detail into its plain-language cause and the raw output under it. The server writes a failed
 * Kubernetes health check as "{cause}\n\n{raw output}"; a detail without a blank line is all cause.
 */
export function splitCauseAndOutput(detail: string | null | undefined, cause?: string | null): { cause: string; output: string } {
  const statedCause = (cause ?? '').trim()

  // The server now states the cause next to the detail, which still begins with it.
  if (statedCause) {
    const rest = (detail ?? '').trim()

    return { cause: statedCause, output: (rest.startsWith(statedCause) ? rest.slice(statedCause.length) : rest).trim() }
  }

  const text = (detail ?? '').trim()
  const gap = text.indexOf('\n\n')

  if (gap < 0) return { cause: text, output: '' }

  return { cause: text.slice(0, gap).trim(), output: text.slice(gap + 2).trim() }
}
