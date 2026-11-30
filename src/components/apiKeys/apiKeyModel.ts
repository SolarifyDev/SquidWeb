import type { ApiKeyItem, CreateApiKeyCommand } from 'pages/apis/apiKey'

const MASK = '••••••••'
const MINUTE_MS = 60 * 1000

const RELATIVE_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 60 * 24 * 365],
  ['month', 60 * 24 * 30],
  ['week', 60 * 24 * 7],
  ['day', 60 * 24],
  ['hour', 60],
  ['minute', 1],
]

export type RelativeStyle = 'long' | 'short'

const RELATIVE_FORMATS: Record<RelativeStyle, Intl.RelativeTimeFormat> = {
  long: new Intl.RelativeTimeFormat('en', { numeric: 'auto' }),
  short: new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' }),
}

/** "in 5 months" / "4 months ago" / "yesterday" ("in 5 mo." / "4 mo. ago" when short); the value as given when it is not a date. */
export function relativeTime(value: string, now: number = Date.now(), style: RelativeStyle = 'long'): string {
  const parsed = Date.parse(value)

  if (!Number.isFinite(parsed)) return value || '-'

  const diffMinutes = Math.round((parsed - now) / MINUTE_MS)
  const [unit, minutesPerUnit] = RELATIVE_UNITS.find(([, size]) => Math.abs(diffMinutes) >= size) ?? ['minute', 1]

  return RELATIVE_FORMATS[style].format(Math.round(diffMinutes / minutesPerUnit), unit)
}

export function absoluteTime(value: string | null | undefined): string {
  const parsed = Date.parse(value ?? '')

  if (!Number.isFinite(parsed)) return value || '-'

  return new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(parsed))
}

/** The hint followed by a fixed mask (`API-H0G4••••••••`), or null when the key has no hint. */
export function maskedHint(hint: string | null | undefined): string | null {
  const trimmed = hint?.trim()

  return trimmed ? `${trimmed}${MASK}` : null
}

export function keyTitle(key: ApiKeyItem): string {
  return key.purpose?.trim() || `API key ${key.id}`
}

/** When the key last authenticated, relative ("3 days ago"), or "Never". */
export function lastUsedText(key: Pick<ApiKeyItem, 'lastUsedAt'>, now: number = Date.now()): string {
  return key.lastUsedAt ? relativeTime(key.lastUsedAt, now) : 'Never'
}

export type ExpiryTone = 'valid' | 'never' | 'expired'

export interface ExpiryStatus {
  tone: ExpiryTone
  text: string
}

export function expiryStatus(key: Pick<ApiKeyItem, 'expiresAt' | 'isExpired'>, now: number = Date.now(), style: RelativeStyle = 'long'): ExpiryStatus {
  if (!key.expiresAt) return { tone: 'never', text: 'Does not expire' }

  const expiresAt = Date.parse(key.expiresAt)
  const pastDate = Number.isFinite(expiresAt) && expiresAt <= now

  // The server's isExpired wins; when this browser's clock disagrees, do not say "Expired in 3 days".
  if (key.isExpired && !pastDate) return { tone: 'expired', text: 'Expired' }

  if (key.isExpired || pastDate) return { tone: 'expired', text: `Expired ${relativeTime(key.expiresAt, now, style)}` }

  return { tone: 'valid', text: `Expires ${relativeTime(key.expiresAt, now, style)}` }
}

// ── Create form ─────────────────────────────────────────────────────────────

export type ExpiryChoice = '30' | '90' | '180' | '365' | 'never' | 'custom'

export const EXPIRY_CHOICES: Array<{ value: ExpiryChoice; label: string }> = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '180', label: '180 days' },
  { value: '365', label: '1 year' },
  { value: 'never', label: 'Does not expire' },
  { value: 'custom', label: 'Custom date' },
]

export const DEFAULT_EXPIRY_CHOICE: ExpiryChoice = '180'

export interface CreateKeyForm {
  purpose: string
  expiry: ExpiryChoice
  /** The chosen calendar day (local), only read for a custom expiry. */
  customDate: Date | null
}

export type CreateKeyFormErrors = Partial<Record<'purpose' | 'customDate', string>>

function endOfLocalDay(date: Date): Date {
  const end = new Date(date)
  end.setHours(23, 59, 59, 999)
  return end
}

export function validateCreateKeyForm(form: CreateKeyForm, now: number = Date.now()): CreateKeyFormErrors {
  const errors: CreateKeyFormErrors = {}

  if (!form.purpose.trim()) errors.purpose = 'Purpose is required.'

  if (form.expiry === 'custom' && !form.customDate) errors.customDate = 'Choose the date the key expires.'
  else if (form.expiry === 'custom' && form.customDate && endOfLocalDay(form.customDate).getTime() <= now) errors.customDate = 'The expiry date must be in the future.'

  return errors
}

/** Presets send `expiresInDays`, a custom date sends `expiresAt` (the end of that local day), "does not expire" sends neither. */
export function buildCreateCommand(form: CreateKeyForm): CreateApiKeyCommand {
  const purpose = form.purpose.trim()

  if (form.expiry === 'never') return { purpose }

  if (form.expiry === 'custom') return { purpose, expiresAt: endOfLocalDay(form.customDate as Date).toISOString() }

  return { purpose, expiresInDays: Number(form.expiry) }
}

// ── Paging ──────────────────────────────────────────────────────────────────

/** "1 - 30 of 134 API Keys"; "0 API Keys" when there are none. */
export function pagerText(skip: number, shown: number, totalCount: number, noun = 'API Keys'): string {
  if (totalCount === 0 || shown === 0) return `0 ${noun}`

  return `${skip + 1} - ${skip + shown} of ${totalCount} ${noun}`
}
