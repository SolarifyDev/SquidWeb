import { isAxiosError } from 'axios'
import { ApiError } from 'utils/request'
import {
  extractUnauthorizedInfo,
  shouldLogoutOn401,
  signInReasonForErrorKind,
  signInReasonForWwwAuthenticate,
  type SignInReason,
} from 'utils/auth'

export {
  extractUnauthorizedInfo,
  shouldLogoutOn401,
  signInReasonForErrorKind,
  signInReasonForWwwAuthenticate,
}
export type { SignInReason }

export type TwoFactorErrorKind =
  | 'TwoFactorRequired'
  | 'SessionRevoked'
  | 'MfaChallengeInvalid'
  | 'MfaChallengeExpired'
  | 'MfaChallengeLocked'
  | 'MfaVerificationFailed'
  | 'MfaRateLimited'
  | 'MfaMasterKeyRequired'
  | 'MfaNotEnrolled'
  | 'MfaAlreadyEnrolled'
  | 'MfaDisableForbiddenByPolicy'
  | 'MfaUnsupportedFactor'
  | 'MfaNotSupportedForAccount'
  | 'MfaSelfResetNotAllowed'
  | 'AuthenticationSettingsConcurrentChange'
  | 'InteractiveSessionRequired'

/** One field-level validation failure from the response envelope's `fieldErrors`. */
export interface ApiFieldError {
  field: string
  message: string
}

function envelopeOf(error: unknown): Record<string, unknown> | null {
  const raw = error instanceof ApiError ? error.raw : isAxiosError(error) ? error.response?.data : null

  return raw && typeof raw === 'object' ? raw as Record<string, unknown> : null
}

/** The machine-readable `errorKind` carried by canonical responses, when present. */
export function readErrorKind(error: unknown): string | null {
  const envelope = envelopeOf(error)
  const raw = envelope?.errorKind ?? envelope?.ErrorKind

  return typeof raw === 'string' && raw.trim() ? raw.trim() : null
}

/** The `Retry-After` delay in whole seconds attached to a 429 rate-limit error, when present. */
export function readRetryAfterSeconds(error: unknown): number | null {
  if (!(error instanceof ApiError)) return null
  const value = error.retryAfterSeconds

  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.ceil(value) : null
}

/** The validation failures a request was rejected with; empty when the error carries none. */
export function readFieldErrors(error: unknown): ApiFieldError[] {
  const list = envelopeOf(error)?.fieldErrors

  if (!Array.isArray(list)) return []

  return list
    .map((item) => ({ field: String(item?.field ?? item?.Field ?? '').trim(), message: String(item?.message ?? item?.Message ?? '').trim() }))
    .filter((item) => item.field && item.message)
}

/**
 * The message for a form field. Server field paths are matched case-insensitively ("ProviderConfig.ClusterName" and
 * "providerConfig.clusterName" are the same field), and any of several paths may name the same input.
 */
export function fieldErrorFor(errors: ApiFieldError[], ...fields: string[]): string | undefined {
  const wanted = new Set(fields.map((field) => field.toLowerCase()))

  return errors.find((error) => wanted.has(error.field.toLowerCase()))?.message
}

/** The field errors no input on the form shows, so they can still be listed. */
export function unmatchedFieldErrors(errors: ApiFieldError[], shownFields: string[]): ApiFieldError[] {
  const shown = new Set(shownFields.map((field) => field.toLowerCase()))

  return errors.filter((error) => !shown.has(error.field.toLowerCase()))
}

/** The envelope status a failure stands for (the backend answers HTTP 200 with the real status in `code`). */
export function apiErrorCode(error: unknown): number | null {
  return error instanceof ApiError ? error.code : null
}

/** The permission a 403 names in its envelope (`missingPermission`), when it names one. */
export function readMissingPermission(error: unknown): string | null {
  const value = envelopeOf(error)?.missingPermission

  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** A sentence for a refused request, naming the missing permission when the server says which. */
export function permissionDeniedMessage(error: unknown): string {
  const missing = readMissingPermission(error)

  return missing ? `You don't have permission to do this. It requires the ${missing} permission.` : "You don't have permission to do this."
}

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message

  return fallback
}
