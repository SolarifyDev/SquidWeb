import { useCallback, useEffect, useState } from 'react'
import {
  apiErrorMessage,
  permissionDeniedMessage,
  readErrorKind,
  readMissingPermission,
  readRetryAfterSeconds,
} from 'utils/apiErrors'
import { ApiError } from 'utils/request'

/** Strips whitespace/hyphens and keeps up to 6 numeric digits for standard RFC 6238 TOTP input. */
export function normalizeTotpCode(value: string): string {
  return value.replace(/[^0-9]/g, '').slice(0, 6)
}

/** Normalizes a pasted recovery code by trimming leading/trailing whitespace. */
export function normalizeRecoveryCode(value: string): string {
  return value.trim()
}

/** Whether a challenge error requires discarding the in-memory challengeToken and returning to password sign-in. */
export function isChallengeResetError(error: unknown): boolean {
  const kind = readErrorKind(error)
  if (kind === 'MfaChallengeInvalid' || kind === 'MfaChallengeExpired' || kind === 'MfaChallengeLocked') {
    return true
  }
  return error instanceof ApiError && error.status === 410
}

/** Formats a Retry-After duration in seconds for human-readable countdowns (handles exponential backoff up to 24h). */
export function formatRetryAfterShort(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds))
  if (clamped < 60) return `${clamped}s`
  const hours = Math.floor(clamped / 3600)
  const minutes = Math.floor((clamped % 3600) / 60)
  const seconds = clamped % 60
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  }
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
}

export function formatRetryAfterLong(totalSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(totalSeconds))
  if (clamped < 60) return `${clamped} second${clamped === 1 ? '' : 's'}`
  const hours = Math.floor(clamped / 3600)
  const minutes = Math.floor((clamped % 3600) / 60)
  const seconds = clamped % 60
  if (hours > 0) {
    const h = `${hours} hour${hours === 1 ? '' : 's'}`
    return minutes > 0 ? `${h} ${minutes} minute${minutes === 1 ? '' : 's'}` : h
  }
  const m = `${minutes} minute${minutes === 1 ? '' : 's'}`
  return seconds > 0 ? `${m} ${seconds} second${seconds === 1 ? '' : 's'}` : m
}

/** Maps backend MFA errorKind values to clear user-facing copy. Never interpolates secrets. */
export function mfaErrorMessage(error: unknown, fallback: string): string {
  const kind = readErrorKind(error)
  switch (kind) {
    case 'MfaVerificationFailed':
      return 'Invalid or already used verification code. If you just used this code, wait for the next 30-second code and try again.'
    case 'MfaChallengeInvalid':
      return 'Your verification session is no longer valid. Please sign in again.'
    case 'MfaChallengeExpired':
      return 'Your verification session has expired. Please sign in again.'
    case 'MfaChallengeLocked':
      return 'Too many failed verification attempts. Please sign in again.'
    case 'MfaRateLimited': {
      const retry = readRetryAfterSeconds(error)
      return retry
        ? `Too many attempts. Please wait ${formatRetryAfterLong(retry)} before trying again.`
        : 'Too many attempts. Please wait before trying again.'
    }
    case 'MfaMasterKeyRequired':
      return 'Two-factor authentication requires a strong active encryption key. Check Security:VariableEncryption:MasterKey or Security:VariableEncryption:Keys with Security:VariableEncryption:ActiveKeyId on the server.'
    case 'MfaNotEnrolled':
      return 'You must enable two-factor authentication on your own account before performing this action.'
    case 'MfaAlreadyEnrolled':
      return 'Two-factor authentication is already enabled on this account.'
    case 'MfaDisableForbiddenByPolicy':
      return 'Administrator policy requires two-factor authentication for your account, so it cannot be disabled.'
    case 'MfaSelfResetNotAllowed':
      return 'You cannot reset your own two-factor authentication here. Manage it in Personal Settings or contact another administrator.'
    case 'AuthenticationSettingsConcurrentChange':
      return 'Authentication settings were updated by another administrator. The latest settings have been loaded — please review and try again.'
    case 'InteractiveSessionRequired':
      return 'This action requires an interactive browser sign-in session.'
    case 'MfaNotSupportedForAccount':
      return apiErrorMessage(error, 'Only standard interactive user accounts are supported for two-factor authentication policies.')
    case 'MfaUnsupportedFactor':
      return apiErrorMessage(error, fallback)
    default:
      if (readMissingPermission(error)) {
        return permissionDeniedMessage(error)
      }
      return apiErrorMessage(error, fallback)
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fall through to textarea fallback
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const copied = document.execCommand('copy')
    document.body.removeChild(textarea)
    return copied
  } catch {
    return false
  }
}

export function formatRecoveryCodesDocument(codes: string[], accountName?: string): string {
  const header = [
    'Squid Deploy — Two-Factor Authentication Recovery Codes',
    accountName ? `Account: ${accountName}` : null,
    `Generated: ${new Date().toISOString()}`,
    '',
    'Store these recovery codes in a safe place. Each code can be used once to sign in if you lose access to your authenticator app.',
    '',
  ]
    .filter((line): line is string => line !== null)
    .join('\n')

  return `${header}${codes.join('\n')}\n`
}

export function downloadRecoveryCodes(codes: string[], accountName?: string) {
  const content = formatRecoveryCodesDocument(codes, accountName)
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = accountName ? `squid-recovery-codes-${accountName}.txt` : 'squid-recovery-codes.txt'
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Tracks a `Retry-After` rate-limit cooldown in whole seconds. */
export function useRateLimitCountdown() {
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const isRateLimited = remainingSeconds > 0

  useEffect(() => {
    if (!isRateLimited) return
    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [isRateLimited])

  const startCountdown = useCallback((seconds: number) => {
    const next = Math.max(0, Math.ceil(seconds))
    setRemainingSeconds(next)
  }, [])

  const applyRateLimitFromError = useCallback((error: unknown) => {
    if (readErrorKind(error) !== 'MfaRateLimited') return false
    const seconds = readRetryAfterSeconds(error) ?? 30
    setRemainingSeconds(seconds)
    return true
  }, [])

  const resetCountdown = useCallback(() => setRemainingSeconds(0), [])

  return {
    remainingSeconds,
    isRateLimited: remainingSeconds > 0,
    startCountdown,
    applyRateLimitFromError,
    resetCountdown,
  }
}

function secondsUntil(expiresAtUtc: string | null): number | null {
  if (!expiresAtUtc) return null
  const target = Date.parse(expiresAtUtc)
  if (!Number.isFinite(target)) return null
  return Math.max(0, Math.ceil((target - Date.now()) / 1000))
}

export function formatMinutesSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(clamped / 60)
  const seconds = clamped % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

/** Tracks remaining lifetime of an MFA challenge token so the user knows when it expires. */
export function useExpiryCountdown(expiresAtUtc: string | null) {
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(() => secondsUntil(expiresAtUtc))

  useEffect(() => {
    const initial = secondsUntil(expiresAtUtc)
    setRemainingSeconds(initial)
    if (!expiresAtUtc || initial === null || initial <= 0) return
    const timer = window.setInterval(() => {
      const next = secondsUntil(expiresAtUtc)
      setRemainingSeconds(next)
      if (next === null || next <= 0) {
        window.clearInterval(timer)
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [expiresAtUtc])

  return {
    remainingSeconds,
    isExpired: remainingSeconds !== null && remainingSeconds <= 0,
    formatted: remainingSeconds !== null ? formatMinutesSeconds(remainingSeconds) : null,
  }
}
