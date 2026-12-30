import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearPendingSignInReason,
  extractUnauthorizedInfo,
  getAuthToken,
  handleUnauthorizedSession,
  peekPendingSignInReason,
  setAuthSession,
  signInReasonForWwwAuthenticate,
} from './auth'
import { fakeLocalStorage } from './fakeLocalStorage'

describe('a 401 answer', () => {
  const assign = vi.fn()

  beforeEach(() => {
    fakeLocalStorage()
    window.sessionStorage.clear()
    clearPendingSignInReason()
    vi.spyOn(window.location, 'assign').mockImplementation(assign)
    setAuthSession('current')
  })

  afterEach(() => {
    assign.mockClear()
    clearPendingSignInReason()
    window.sessionStorage.clear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each([
    ['the sign-in this browser holds', 'Bearer current'],
    ['a request that carried none', undefined],
  ])('ends the session when it refused %s', (_, refused) => {
    handleUnauthorizedSession(refused)

    expect(getAuthToken()).toBeNull()
    expect(assign).toHaveBeenCalledTimes(1)
    expect(assign.mock.calls[0][0]).toMatch(/^\/users\/sign-in\?redirect=.*&reason=session-expired$/)
    expect(peekPendingSignInReason()).toBe('session-expired')
  })

  it('ends nothing when it refused a sign-in that a password change has replaced since', () => {
    handleUnauthorizedSession('Bearer before-the-change')

    expect(getAuthToken()).toBe('current')
    expect(assign).not.toHaveBeenCalled()
    expect(peekPendingSignInReason()).toBeNull()
  })

  it('does not let a follow-up plain 401 clobber a two-factor-required redirect', () => {
    handleUnauthorizedSession('Bearer current', 'two-factor-required')
    // Follow-up request sent after clearAuthSession() has no token and no errorKind
    handleUnauthorizedSession(undefined, undefined)

    expect(assign).toHaveBeenCalledTimes(1)
    expect(assign.mock.calls[0][0]).toContain('reason=two-factor-required')
    expect(peekPendingSignInReason()).toBe('two-factor-required')
  })

  it('upgrades an in-flight session-expired redirect when a higher-priority TwoFactorRequired 401 arrives', () => {
    handleUnauthorizedSession('Bearer current')
    handleUnauthorizedSession('Bearer current', 'two-factor-required')

    expect(assign).toHaveBeenCalledTimes(2)
    expect(assign.mock.calls[1][0]).toContain('reason=two-factor-required')
    expect(peekPendingSignInReason()).toBe('two-factor-required')
  })

  it('clears the pending sign-in reason when a new auth session is stored', () => {
    handleUnauthorizedSession('Bearer current', 'two-factor-required')
    expect(peekPendingSignInReason()).toBe('two-factor-required')

    setAuthSession('renewed')
    expect(peekPendingSignInReason()).toBeNull()
  })
})

describe('extractUnauthorizedInfo and RFC 9470 WWW-Authenticate fallback', () => {
  it('parses RFC 9470 insufficient_user_authentication and RFC 6750 invalid_token headers', () => {
    expect(
      signInReasonForWwwAuthenticate('Bearer error="insufficient_user_authentication", error_description="Two-factor authentication is required"'),
    ).toBe('two-factor-required')
    expect(
      signInReasonForWwwAuthenticate('Bearer error="invalid_token", error_description="Your session is no longer valid"'),
    ).toBe('session-revoked')
    expect(signInReasonForWwwAuthenticate('Bearer')).toBeUndefined()
  })

  it('falls back to WWW-Authenticate when body has no errorKind, and parses JSON-string bodies', () => {
    expect(
      extractUnauthorizedInfo('', { 'WWW-Authenticate': 'Bearer error="insufficient_user_authentication"' }),
    ).toEqual({ errorKind: null, reason: 'two-factor-required' })

    expect(
      extractUnauthorizedInfo('{"code":401,"errorKind":"SessionRevoked","msg":"Revoked"}', {}),
    ).toEqual({ errorKind: 'SessionRevoked', reason: 'session-revoked' })

    // Non-logout MFA challenge/verification errors must never be upgraded to a session logout reason via headers
    expect(
      extractUnauthorizedInfo(
        { code: 401, errorKind: 'MfaVerificationFailed' },
        { 'www-authenticate': 'Bearer error="insufficient_user_authentication"' },
      ),
    ).toEqual({ errorKind: 'MfaVerificationFailed', reason: undefined })
  })
})
