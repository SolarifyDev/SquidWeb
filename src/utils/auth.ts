export const AUTH_TOKEN_KEY = 'AUTH_TOKEN'
export const AUTH_USER_KEY = 'AUTH_USER'
export const AUTH_EXPIRES_AT_KEY = 'AUTH_EXPIRES_AT_UTC'
export const AUTH_MUST_CHANGE_PASSWORD_KEY = 'AUTH_MUST_CHANGE_PASSWORD'
export const AUTH_SIGN_IN_REASON_KEY = 'SQUID_SIGN_IN_REASON'

const TOKEN_EXPIRY_SKEW_MS = 5 * 60 * 1000

export type SignInReason = 'two-factor-required' | 'session-revoked' | 'session-expired'

const SIGN_IN_REASON_PRIORITY: Record<SignInReason, number> = {
  'session-expired': 1,
  'session-revoked': 2,
  'two-factor-required': 3,
}

let activeUnauthorizedRedirectReason: SignInReason | null = null

export function isSignInReason(value: unknown): value is SignInReason {
  return value === 'two-factor-required' || value === 'session-revoked' || value === 'session-expired'
}

export function peekPendingSignInReason(): SignInReason | null {
  try {
    const raw = window.sessionStorage.getItem(AUTH_SIGN_IN_REASON_KEY)
    return isSignInReason(raw) ? raw : null
  } catch {
    return null
  }
}

export function setPendingSignInReason(reason: SignInReason) {
  try {
    const existing = peekPendingSignInReason()
    if (existing && SIGN_IN_REASON_PRIORITY[existing] >= SIGN_IN_REASON_PRIORITY[reason]) return
    window.sessionStorage.setItem(AUTH_SIGN_IN_REASON_KEY, reason)
  } catch {
    // ignore storage failures
  }
}

export function clearPendingSignInReason() {
  activeUnauthorizedRedirectReason = null
  try {
    window.sessionStorage.removeItem(AUTH_SIGN_IN_REASON_KEY)
  } catch {
    // ignore storage failures
  }
}

export interface AuthUser {
  id: number
  userName: string
  displayName: string
}

interface SetAuthSessionOptions {
  expiresAtUtc?: string | null
  mustChangePassword?: boolean
}

export function getAuthToken(): string | null {
  try {
    return window.localStorage.getItem(AUTH_TOKEN_KEY)
  } catch {
    return null
  }
}

export function getAuthExpiresAt(): string | null {
  try {
    return window.localStorage.getItem(AUTH_EXPIRES_AT_KEY)
  } catch {
    return null
  }
}

function parseUtcTimestamp(value: string | null) {
  if (!value) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function isAuthTokenExpired(now = Date.now()): boolean {
  const expiresAt = parseUtcTimestamp(getAuthExpiresAt())
  if (expiresAt == null) return false
  return now >= expiresAt
}

export function isAuthTokenExpiringSoon(thresholdMs = TOKEN_EXPIRY_SKEW_MS, now = Date.now()): boolean {
  const expiresAt = parseUtcTimestamp(getAuthExpiresAt())
  if (expiresAt == null) return false
  return now >= expiresAt - Math.max(thresholdMs, 0)
}

export function isAuthenticated(): boolean {
  const token = getAuthToken()
  if (!token) return false
  if (isAuthTokenExpired()) {
    clearAuthSession()
    return false
  }
  return true
}

export function setAuthSession(token: string, user?: AuthUser | null, options?: SetAuthSessionOptions) {
  clearPendingSignInReason()
  try {
    window.localStorage.setItem(AUTH_TOKEN_KEY, token)
    if (user) {
      window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user))
    }
    if (options?.expiresAtUtc) {
      window.localStorage.setItem(AUTH_EXPIRES_AT_KEY, options.expiresAtUtc)
    } else {
      window.localStorage.removeItem(AUTH_EXPIRES_AT_KEY)
    }
    if (typeof options?.mustChangePassword === 'boolean') {
      window.localStorage.setItem(AUTH_MUST_CHANGE_PASSWORD_KEY, options.mustChangePassword ? 'true' : 'false')
    } else {
      window.localStorage.removeItem(AUTH_MUST_CHANGE_PASSWORD_KEY)
    }
  } catch {
    // ignore storage failures
  }
}

export function updateAuthToken(token: string, expiresAtUtc?: string | null) {
  try {
    window.localStorage.setItem(AUTH_TOKEN_KEY, token)
    if (expiresAtUtc) {
      window.localStorage.setItem(AUTH_EXPIRES_AT_KEY, expiresAtUtc)
    } else if (expiresAtUtc === null) {
      window.localStorage.removeItem(AUTH_EXPIRES_AT_KEY)
    }
  } catch {
    // ignore storage failures
  }
}

export function clearAuthSession() {
  try {
    window.localStorage.removeItem(AUTH_TOKEN_KEY)
    window.localStorage.removeItem(AUTH_USER_KEY)
    window.localStorage.removeItem(AUTH_EXPIRES_AT_KEY)
    window.localStorage.removeItem(AUTH_MUST_CHANGE_PASSWORD_KEY)
  } catch {
    // ignore storage failures
  }
}

export function getAuthUser(): AuthUser | null {
  try {
    const raw = window.localStorage.getItem(AUTH_USER_KEY)
    if (!raw) return null
    return JSON.parse(raw) as AuthUser
  } catch {
    return null
  }
}

export function getMustChangePassword(): boolean {
  try {
    return window.localStorage.getItem(AUTH_MUST_CHANGE_PASSWORD_KEY) === 'true'
  } catch {
    return false
  }
}

export function clearMustChangePasswordRequirement() {
  try {
    window.localStorage.removeItem(AUTH_MUST_CHANGE_PASSWORD_KEY)
  } catch {
    // ignore storage failures
  }
}

const NON_LOGOUT_401_ERROR_KINDS = new Set<string>([
  'MfaVerificationFailed',
  'MfaChallengeInvalid',
])

export function shouldLogoutOn401(errorKind: string | null | undefined): boolean {
  return !errorKind || !NON_LOGOUT_401_ERROR_KINDS.has(errorKind)
}

export function signInReasonForErrorKind(errorKind: string | null | undefined): SignInReason | undefined {
  if (errorKind === 'TwoFactorRequired') return 'two-factor-required'
  if (errorKind === 'SessionRevoked') return 'session-revoked'
  return undefined
}

function readHeaderValue(headers: unknown, targetName: string): string | null {
  if (!headers || typeof headers !== 'object') return null
  const lower = targetName.toLowerCase()
  const headerObj = headers as Record<string, unknown> & { get?: (name: string) => unknown }
  if (typeof headerObj.get === 'function') {
    const value = headerObj.get(targetName) ?? headerObj.get(lower)
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  for (const [key, value] of Object.entries(headerObj)) {
    if (key.toLowerCase() === lower && typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  }
  return null
}

/**
 * Parses RFC 9470 (`insufficient_user_authentication`) and RFC 6750 (`invalid_token`)
 * challenges from a `WWW-Authenticate` response header as a fallback when JSON `errorKind` is absent.
 */
export function signInReasonForWwwAuthenticate(headerValue: string | null | undefined): SignInReason | undefined {
  if (!headerValue) return undefined
  const match = headerValue.match(/(?:^|[\s,])error\s*=\s*"?([a-zA-Z0-9_-]+)"?/i)
  const errorCode = match?.[1]?.toLowerCase()
  if (errorCode === 'insufficient_user_authentication') return 'two-factor-required'
  if (errorCode === 'invalid_token') return 'session-revoked'
  return undefined
}

function parseBodyObject(body: unknown): Record<string, unknown> | null {
  if (body && typeof body === 'object') return body as Record<string, unknown>
  if (typeof body === 'string') {
    const trimmed = body.trim()
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
      } catch {
        return null
      }
    }
  }
  return null
}

/** Extracts `errorKind` and the resolved sign-in banner reason from a 401 body and optional response headers. */
export function extractUnauthorizedInfo(
  body: unknown,
  headers?: unknown,
): { errorKind: string | null; reason: SignInReason | undefined } {
  const parsed = parseBodyObject(body)
  const rawKind = parsed?.errorKind ?? parsed?.ErrorKind
  const errorKind = typeof rawKind === 'string' && rawKind.trim() ? rawKind.trim() : null
  const reasonFromBody = signInReasonForErrorKind(errorKind)
  if (reasonFromBody) return { errorKind, reason: reasonFromBody }

  // Do not infer a session-logout reason from WWW-Authenticate when the route explicitly returned a non-logout MFA error.
  if (errorKind && !shouldLogoutOn401(errorKind)) {
    return { errorKind, reason: undefined }
  }

  const wwwAuthenticate = readHeaderValue(headers, 'www-authenticate')
  return { errorKind, reason: signInReasonForWwwAuthenticate(wwwAuthenticate) }
}

export function redirectToSignIn(redirectPath?: string | null, reason?: SignInReason) {
  try {
    const currentPath = redirectPath ?? `${window.location.pathname}${window.location.search}${window.location.hash}`
    if (window.location.pathname.startsWith('/users/sign-in')) return
    const redirect = encodeURIComponent(currentPath)
    const reasonParam = reason ? `&reason=${encodeURIComponent(reason)}` : ''
    window.location.assign(`/users/sign-in?redirect=${redirect}${reasonParam}`)
  } catch {
    // ignore navigation failures in non-browser contexts
  }
}

/**
 * Ends the session after a 401. `refused` is the Authorization header of the refused request: when the browser holds another sign-in
 * by now, a password change or self-service MFA enrollment replaced the refused one while the request was on its way, and the session
 * carries on with the new one.
 *
 * Also deduplicates concurrent 401 redirects so a follow-up request without a token (after `clearAuthSession`) cannot clobber a
 * higher-priority reason such as `two-factor-required` or `session-revoked`.
 */
export function handleUnauthorizedSession(refused?: string, reason?: SignInReason) {
  const current = getAuthToken()

  if (refused && current && refused !== `Bearer ${current}`) return

  const effectiveReason: SignInReason = reason ?? 'session-expired'

  // Already redirecting due to a 401 in this page lifecycle: never downgrade or re-trigger `location.assign`.
  if (
    activeUnauthorizedRedirectReason &&
    SIGN_IN_REASON_PRIORITY[activeUnauthorizedRedirectReason] >= SIGN_IN_REASON_PRIORITY[effectiveReason]
  ) {
    clearAuthSession()
    return
  }

  activeUnauthorizedRedirectReason = effectiveReason
  setPendingSignInReason(effectiveReason)
  clearAuthSession()
  redirectToSignIn(undefined, effectiveReason)
}
