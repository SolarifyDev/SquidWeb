const RISK_NAMES: Record<string, string> = { '1': 'Low', '2': 'Medium', '3': 'High', low: 'Low', medium: 'Medium', high: 'High' }

/** The server sends `ChangeRisk` as a number (1, 2, 3); a name works too. */
export function riskLabel(risk: number | string | null | undefined): string {
  return RISK_NAMES[String(risk ?? '').toLowerCase()] ?? 'Unknown'
}

export function riskColor(risk: number | string | null | undefined): string {
  const label = riskLabel(risk)

  return label === 'High' ? 'red' : label === 'Medium' ? 'orange' : label === 'Low' ? 'green' : 'default'
}

/** How long is left until `expiresAt`, such as `4m 05s left`; `Expired` at or past it. */
export function formatCountdown(expiresAt: string, now: number): string {
  const seconds = Math.floor((Date.parse(expiresAt) - now) / 1000)

  if (!Number.isFinite(seconds) || seconds <= 0) return 'Expired'

  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = String(seconds % 60).padStart(2, '0')

  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m left`

  return `${minutes}m ${rest}s left`
}

export type ApprovalAction = 'approve' | 'reject'

/** What a refused approve or reject means for the person, by the HTTP status the server answered. */
export function approvalFailureText(status: number | undefined, action: ApprovalAction, fallback: string): string {
  if (status === 404) return 'This plan is no longer waiting for your approval.'
  if (status === 409) return 'This plan was already decided.'
  if (status === 410) return 'This plan has expired. Ask the assistant to preview it again.'

  return fallback || `The plan could not be ${action === 'approve' ? 'approved' : 'rejected'}. Try again.`
}

/** Who asked for a plan: nothing for a person, otherwise the assistant or the API key's name. */
export function requesterText(requester: { origin: number | string; label?: string | null } | null | undefined): string | null {
  const origin = String(requester?.origin ?? 0).toLowerCase()
  const label = requester?.label?.trim()

  if (origin === '0' || origin === 'none') return null
  if (origin === '3' || origin === 'assistant') return `Requested by ${label || 'Squid assistant'}`

  // A key named "API key 2" already says what it is.
  if (label && /^api key\b/i.test(label)) return `Requested by ${label}`

  return label ? `Requested by API key ${label}` : 'Requested by an AI agent'
}
