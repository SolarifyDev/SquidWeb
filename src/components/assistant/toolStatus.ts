export type ToolStatus = 'running' | 'waiting' | 'ok' | 'rejected' | 'expired' | 'blocked' | 'error' | 'stopped'

export type ApprovalDecisionOutcome = 'approved' | 'rejected' | 'expired' | 'stopped'

/** Extracts the leading JSON object from a tool result that may append a plain-text "Next step:" line. */
export function parseLeadingJson(raw?: string | null): Record<string, unknown> | null {
  if (!raw) return null
  const trimmed = raw.trim()

  if (!trimmed.startsWith('{')) return null

  const firstNewline = trimmed.indexOf('\n')
  const candidate = firstNewline === -1 ? trimmed : trimmed.slice(0, firstNewline)

  try {
    const parsed = JSON.parse(candidate)

    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
  } catch {
    try {
      const parsed = JSON.parse(trimmed)

      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
    } catch {
      return null
    }
  }
}

/**
 * Infers the clearest user-facing status for a finished tool call.
 * A rejected or expired plan apply returns `isError: false` on the wire so the model can continue,
 * yet showing "ok" misleads the operator into thinking the deployment happened.
 */
export function inferToolStatus(
  name: string,
  isError: boolean,
  preview?: string | null,
  approvalOutcome?: ApprovalDecisionOutcome | null,
): Exclude<ToolStatus, 'running' | 'waiting' | 'stopped'> {
  if (isError) return 'error'
  if (approvalOutcome === 'rejected') return 'rejected'
  if (approvalOutcome === 'expired') return 'expired'

  const parsed = parseLeadingJson(preview)

  if (name === 'squid_apply_plan') {
    if (typeof parsed?.status === 'string' && parsed.status.toLowerCase() === 'applied') return 'ok'
    if (preview) {
      if (/\breject(?:ed|ion)?\b/i.test(preview) && /\b(?:plan|approval)\b/i.test(preview)) return 'rejected'
      if (/\bexpir(?:ed|y)\b/i.test(preview) && /\b(?:plan|approval)\b/i.test(preview)) return 'expired'
    }
  }

  if (parsed && /plan/i.test(name)) {
    const refusals = Array.isArray(parsed.assistantRefusals) ? parsed.assistantRefusals : []
    const operations = Array.isArray(parsed.operations) ? parsed.operations : []
    const hasBlockedOp = operations.some((op) => op && typeof op === 'object' && (op as { outcome?: unknown }).outcome === 'Blocked')

    if (refusals.length > 0 || hasBlockedOp) return 'blocked'
  }

  return 'ok'
}
