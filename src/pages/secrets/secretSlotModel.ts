import { HUMAN_ONLY_OPERATION, SECRET_SLOT_CLOSED, SECRET_SLOT_CONSUMED, SECRET_SLOT_FILLED, SECRET_SLOT_REVEAL, SecretSlotUnreachableError, type SecretSlot } from 'pages/apis/secretSlot'
import { ApiError, isNotFound } from 'utils/request'

/** Where a slot is for the page: still takes a value (pending / filled), or no longer does (consumed / expired). */
export type SecretSlotPhase = 'pending' | 'filled' | 'consumed' | 'expired'

/** Why a request failed, as the page tells it apart. */
export type SecretSlotFailure = 'notFound' | 'closed' | 'humanOnly' | 'unreachable' | 'other'

const STATE_NAMES: Record<string, number> = { pending: 1, filled: 2, consumed: 3 }

/** The state as a number, whether the server sends the enum as a number or by name. */
function stateNumber(state: unknown): number {
  if (typeof state === 'number') return state

  return STATE_NAMES[String(state ?? '').toLowerCase()] ?? Number(state)
}

/** Whether the slot holds a value Squid kept for the person to view once (kind 2, or `Reveal` by name), not one they enter. */
export function isRevealSlot(slot: SecretSlot): boolean {
  return slot.kind === SECRET_SLOT_REVEAL || String(slot.kind ?? '').toLowerCase() === 'reveal'
}

export function msUntilExpiry(slot: SecretSlot, now: number): number {
  const expiresAt = Date.parse(slot.expiresAt)

  return Number.isFinite(expiresAt) ? expiresAt - now : 0
}

export function slotPhase(slot: SecretSlot, now: number): SecretSlotPhase {
  const state = stateNumber(slot.state)

  if (state === SECRET_SLOT_CONSUMED) return 'consumed'
  if (msUntilExpiry(slot, now) <= 0) return 'expired'

  return state === SECRET_SLOT_FILLED ? 'filled' : 'pending'
}

export function acceptsValue(phase: SecretSlotPhase): boolean {
  return phase === 'pending' || phase === 'filled'
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Time left as `1h 05m`, `4m 09s` or `12s`; `0s` once it has run out. */
export function formatTimeLeft(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  if (hours > 0) return `${hours}h ${pad(minutes)}m`
  if (minutes > 0) return `${minutes}m ${pad(seconds)}s`

  return `${seconds}s`
}

function errorKindOf(error: unknown): string | null {
  const raw = error instanceof ApiError ? error.raw : null
  const kind = raw && typeof raw === 'object' ? (raw as Record<string, unknown>).errorKind : null

  return typeof kind === 'string' ? kind : null
}

export function classifyFailure(error: unknown): SecretSlotFailure {
  if (error instanceof SecretSlotUnreachableError) return 'unreachable'
  if (isNotFound(error)) return 'notFound'
  if (errorKindOf(error) === SECRET_SLOT_CLOSED || (error instanceof ApiError && error.status === 409)) return 'closed'
  if (errorKindOf(error) === HUMAN_ONLY_OPERATION || (error instanceof ApiError && error.status === 403)) return 'humanOnly'

  return 'other'
}

/** The sentence a failure is shown with; the server's own message (never the value) for anything the page does not name. */
export function failureMessage(failure: SecretSlotFailure, error: unknown): string {
  switch (failure) {
    case 'notFound':
      return 'No secret request with this link belongs to you. It may have been removed, or it was asked for by someone else: check that you are signed in as the person whose AI tool asked for it.'
    case 'closed':
      return 'This secret request has expired or was already used, so it no longer takes a value. Ask your AI tool to request the secret again.'
    case 'humanOnly':
      return 'Only a person signed in to Squid can enter this value, not an AI agent or an API key.'
    case 'unreachable':
      return 'Squid could not be reached. Check your connection and try again.'
    default:
      return error instanceof ApiError && error.message ? error.message : 'Something went wrong. Try again.'
  }
}
