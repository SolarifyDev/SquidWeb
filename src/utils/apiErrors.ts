import { isAxiosError } from 'axios'
import { ApiError } from 'utils/request'

/** One field-level validation failure from the response envelope's `fieldErrors`. */
export interface ApiFieldError {
  field: string
  message: string
}

function envelopeOf(error: unknown): Record<string, unknown> | null {
  const raw = error instanceof ApiError ? error.raw : isAxiosError(error) ? error.response?.data : null

  return raw && typeof raw === 'object' ? raw as Record<string, unknown> : null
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

export function apiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message

  return fallback
}
