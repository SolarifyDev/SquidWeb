import { describe, expect, it } from 'vitest'
import { ApiError } from 'utils/request'
import {
  apiErrorCode,
  fieldErrorFor,
  permissionDeniedMessage,
  readErrorKind,
  readFieldErrors,
  readMissingPermission,
  readRetryAfterSeconds,
  shouldLogoutOn401,
  signInReasonForErrorKind,
  unmatchedFieldErrors,
} from './apiErrors'

const rejected = (fieldErrors: unknown) => new ApiError('Validation failed', 400, 200, { code: 400, msg: 'Validation failed', data: null, fieldErrors })

describe('api field errors', () => {
  it('readFieldErrors_ReadsTheEnvelopeList', () => {
    const errors = readFieldErrors(rejected([{ field: 'ProviderConfig.ClusterName', message: 'Required' }, { field: 'Proxy.Port', message: 'Not a port' }]))

    expect(errors).toEqual([{ field: 'ProviderConfig.ClusterName', message: 'Required' }, { field: 'Proxy.Port', message: 'Not a port' }])
  })

  it('readFieldErrors_IsEmptyForOtherErrors', () => {
    expect(readFieldErrors(new Error('boom'))).toEqual([])
    expect(readFieldErrors(rejected(null))).toEqual([])
  })

  it('fieldErrorFor_MatchesThePathCaseInsensitively', () => {
    const errors = [{ field: 'Credentials.secretKey', message: 'Needs a value' }]

    expect(fieldErrorFor(errors, 'credentials.SecretKey')).toBe('Needs a value')
    expect(fieldErrorFor(errors, 'Credentials.accessKey')).toBeUndefined()
  })

  it('unmatchedFieldErrors_KeepsOnlyTheOnesNoInputShows', () => {
    const errors = [{ field: 'Name', message: 'a' }, { field: 'ClearCredentialFields', message: 'b' }]

    expect(unmatchedFieldErrors(errors, ['name'])).toEqual([{ field: 'ClearCredentialFields', message: 'b' }])
  })

  it('apiErrorCode_IsTheEnvelopeCode', () => {
    expect(apiErrorCode(new ApiError('in use', 409, 200))).toBe(409)
    expect(apiErrorCode(new Error('x'))).toBeNull()
  })

  it('permissionDeniedMessage_NamesTheMissingPermissionWhenGiven', () => {
    const named = new ApiError('Permission denied', 403, 403, { code: 403, msg: 'Permission denied', missingPermission: 'UserEdit' })
    const unnamed = new ApiError('Permission denied', 403, 403, { code: 403, msg: 'Permission denied' })

    expect(readMissingPermission(named)).toBe('UserEdit')
    expect(readMissingPermission(unnamed)).toBeNull()
    expect(permissionDeniedMessage(named)).toBe("You don't have permission to do this. It requires the UserEdit permission.")
    expect(permissionDeniedMessage(unnamed)).toBe("You don't have permission to do this.")
  })

  it('reads errorKind, Retry-After seconds, and 401 logout classification', () => {
    const rateLimited = new ApiError('Slow down', 429, 429, { code: 429, errorKind: 'MfaRateLimited' }, 30)

    expect(readErrorKind(rateLimited)).toBe('MfaRateLimited')
    expect(readRetryAfterSeconds(rateLimited)).toBe(30)
    expect(readErrorKind(new Error('plain'))).toBeNull()
    expect(readRetryAfterSeconds(new Error('plain'))).toBeNull()

    expect(shouldLogoutOn401('MfaVerificationFailed')).toBe(false)
    expect(shouldLogoutOn401('MfaChallengeInvalid')).toBe(false)
    expect(shouldLogoutOn401('TwoFactorRequired')).toBe(true)
    expect(shouldLogoutOn401('SessionRevoked')).toBe(true)
    expect(shouldLogoutOn401(null)).toBe(true)

    expect(signInReasonForErrorKind('TwoFactorRequired')).toBe('two-factor-required')
    expect(signInReasonForErrorKind('SessionRevoked')).toBe('session-revoked')
    expect(signInReasonForErrorKind('MfaVerificationFailed')).toBeUndefined()
  })
})
