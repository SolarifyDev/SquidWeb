import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AUTH_EXPIRES_AT_KEY, AUTH_TOKEN_KEY, clearAuthSession, setAuthSession } from 'utils/auth'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { changeMyPassword } from './account'
import {
  completeMfaPasswordChallenge,
  confirmMfaChallengeEnrollment,
  confirmMyMfaEnrollment,
  disableMyMfa,
  getAuthenticationSettings,
  getMyMfaStatus,
  resetUserMfa,
  rotateMyRecoveryCodes,
  startMfaChallengeEnrollment,
  startMyMfaEnrollment,
  updateAuthenticationSettings,
  verifyMfaChallenge,
} from './mfa'

describe('MFA and authentication settings API client', () => {
  let server: ReturnType<typeof fakeApiServer>

  beforeEach(() => {
    setAuthSession('old-jwt', { id: 4, userName: 'alice', displayName: 'Alice' }, { expiresAtUtc: '2099-12-31T00:00:00Z' })
  })

  afterEach(() => {
    server?.restore()
    clearAuthSession()
  })

  it('calls anonymous challenge endpoints without attaching spaceId', async () => {
    server = fakeApiServer(
      {
        status: 200,
        body: envelope({
          stage: 'enrollment-required',
          challengeToken: 'next-challenge',
          challengeExpiresAtUtc: '2026-12-23T01:10:00Z',
          userAccount: { id: 4, userName: 'alice', displayName: 'Alice', isSystem: false, createdDate: '2026-01-01' },
          mustChangePassword: false,
        }),
      },
      {
        status: 200,
        body: envelope({
          factorType: 'totp',
          manualEntryKey: 'JBSWY3DP',
          otpAuthUri: 'otpauth://totp/Squid:alice?secret=JBSWY3DP',
          issuer: 'Squid',
          accountName: 'alice',
        }),
      },
      {
        status: 200,
        body: envelope({
          stage: 'authenticated',
          factorType: 'totp',
          accessToken: 'enrolled-jwt',
          expiresAtUtc: '2026-12-24T01:00:00Z',
          userAccount: { id: 4, userName: 'alice', displayName: 'Alice', isSystem: false, createdDate: '2026-01-01' },
          recoveryCodes: ['AAAA-BBBB-CCCC-DDDD'],
        }),
      },
    )

    const pwNext = await completeMfaPasswordChallenge({ challengeToken: 'pw-tok', newPassword: 'new-strong-password' })
    expect(pwNext.stage).toBe('enrollment-required')
    expect(server.sent[0]).toEqual({
      method: 'POST',
      url: '/v2/mfa-challenges/password/complete',
      params: undefined,
      data: { challengeToken: 'pw-tok', newPassword: 'new-strong-password' },
    })

    const setup = await startMfaChallengeEnrollment({ challengeToken: 'next-challenge' })
    expect(setup.manualEntryKey).toBe('JBSWY3DP')
    expect(server.sent[1]).toEqual({
      method: 'POST',
      url: '/v2/mfa-challenges/enrollment/start',
      params: undefined,
      data: { challengeToken: 'next-challenge', factorType: 'totp' },
    })

    const confirmed = await confirmMfaChallengeEnrollment({ challengeToken: 'next-challenge', code: '123456' })
    expect(confirmed.recoveryCodes).toEqual(['AAAA-BBBB-CCCC-DDDD'])
    expect(server.sent[2]).toEqual({
      method: 'POST',
      url: '/v2/mfa-challenges/enrollment/confirm',
      params: undefined,
      data: { challengeToken: 'next-challenge', code: '123456' },
    })
  })

  it('sends only code or only recoveryCode to verifyMfaChallenge', async () => {
    server = fakeApiServer(
      {
        status: 200,
        body: envelope({
          stage: 'authenticated',
          accessToken: 'verified-jwt',
          expiresAtUtc: '2026-12-24T01:00:00Z',
          challengeToken: null,
          challengeExpiresAtUtc: null,
          userAccount: { id: 4, userName: 'alice', displayName: 'Alice', isSystem: false, createdDate: '2026-01-01' },
          mustChangePassword: false,
        }),
      },
      {
        status: 200,
        body: envelope({
          stage: 'enrollment-required',
          accessToken: null,
          expiresAtUtc: null,
          challengeToken: 're-enroll-tok',
          challengeExpiresAtUtc: '2026-12-23T01:15:00Z',
          userAccount: { id: 4, userName: 'alice', displayName: 'Alice', isSystem: false, createdDate: '2026-01-01' },
          mustChangePassword: false,
        }),
      },
    )

    await verifyMfaChallenge({ challengeToken: 'c1', code: '654321' })
    expect(server.sent[0].data).toEqual({ challengeToken: 'c1', code: '654321' })

    const reEnroll = await verifyMfaChallenge({ challengeToken: 'c2', recoveryCode: 'ABCD-EFGH-IJKL-MNOP' })
    expect(reEnroll.stage).toBe('enrollment-required')
    expect(server.sent[1].data).toEqual({ challengeToken: 'c2', recoveryCode: 'ABCD-EFGH-IJKL-MNOP' })
  })

  it('immediately replaces the stored JWT on self enrollment confirmation', async () => {
    server = fakeApiServer({
      status: 200,
      body: envelope({
        stage: 'authenticated',
        factorType: 'totp',
        accessToken: 'upgraded-mfa-jwt',
        expiresAtUtc: '2026-12-25T00:00:00Z',
        userAccount: { id: 4, userName: 'alice', displayName: 'Alice', isSystem: false, createdDate: '2026-01-01' },
        recoveryCodes: ['CODE-1', 'CODE-2'],
      }),
    })

    const result = await confirmMyMfaEnrollment({ code: '123456' })

    expect(result.accessToken).toBe('upgraded-mfa-jwt')
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBe('upgraded-mfa-jwt')
    expect(window.localStorage.getItem(AUTH_EXPIRES_AT_KEY)).toBe('2026-12-25T00:00:00Z')
    expect(server.sent[0]).toEqual({
      method: 'POST',
      url: '/v2/users/me/mfa/enrollment/confirm',
      params: undefined,
      data: { code: '123456' },
    })
  })

  it('immediately replaces the stored JWT on self password change via /v2/users/me/password', async () => {
    server = fakeApiServer({
      status: 200,
      body: envelope({
        accessToken: 'refreshed-pw-jwt',
        expiresAtUtc: '2026-12-25T02:00:00Z',
      }),
    })

    await changeMyPassword({ currentPassword: 'old-password', newPassword: 'new-password' })

    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBe('refreshed-pw-jwt')
    expect(window.localStorage.getItem(AUTH_EXPIRES_AT_KEY)).toBe('2026-12-25T02:00:00Z')
    expect(server.sent[0]).toEqual({
      method: 'POST',
      url: '/v2/users/me/password',
      params: undefined,
      data: { currentPassword: 'old-password', newPassword: 'new-password' },
    })
  })

  it('calls authentication settings, personal MFA management, and admin reset endpoints', async () => {
    server = fakeApiServer(
      {
        status: 200,
        body: envelope({
          requireTwoFactor: false,
          twoFactorPolicyVersion: 0,
          twoFactorEnforcedAt: null,
          masterKeyReady: true,
          callerMfaEnabled: true,
          enrolledUserCount: 3,
          totalInteractiveUserCount: 10,
          supportedFactorTypes: ['totp'],
        }),
      },
      {
        status: 200,
        body: envelope({
          requireTwoFactor: true,
          twoFactorPolicyVersion: 1,
          twoFactorEnforcedAt: '2026-12-23T01:00:00Z',
          masterKeyReady: true,
          callerMfaEnabled: true,
          enrolledUserCount: 3,
          totalInteractiveUserCount: 10,
          supportedFactorTypes: ['totp'],
        }),
      },
      {
        status: 200,
        body: envelope({
          enabled: true,
          factorType: 'totp',
          enabledAt: '2026-12-22T08:00:00Z',
          unusedRecoveryCodeCount: 8,
          requiredByPolicy: false,
        }),
      },
      { status: 200, body: envelope({ factorType: 'totp', manualEntryKey: 'KEY', otpAuthUri: 'otpauth://totp/x', issuer: 'Squid', accountName: 'alice' }) },
      { status: 200, body: envelope({ recoveryCodes: ['NEW-1'] }) },
      { status: 200, body: envelope(null) },
      { status: 200, body: envelope(null) },
    )

    const currentSettings = await getAuthenticationSettings()
    expect(currentSettings.enrolledUserCount).toBe(3)
    expect(currentSettings.supportedFactorTypes).toEqual(['totp'])

    const updatedSettings = await updateAuthenticationSettings({ requireTwoFactor: true, operatorVerificationCode: '111222' })
    expect(updatedSettings.requireTwoFactor).toBe(true)
    expect(server.sent[1].data).toEqual({ requireTwoFactor: true, operatorVerificationCode: '111222' })

    const myStatus = await getMyMfaStatus()
    expect(myStatus.unusedRecoveryCodeCount).toBe(8)

    await startMyMfaEnrollment({ currentPassword: 'pw' })
    expect(server.sent[3].data).toEqual({ currentPassword: 'pw', factorType: 'totp' })
    const rotated = await rotateMyRecoveryCodes({ currentPassword: 'pw', code: '333444' })
    expect(rotated.recoveryCodes).toEqual(['NEW-1'])

    await disableMyMfa({ currentPassword: 'pw', code: '555666' })
    await resetUserMfa(7, { operatorVerificationCode: '777888' })
    expect(server.sent[6].data).toEqual({ operatorVerificationCode: '777888' })

    expect(server.sent.map((r) => `${r.method} ${r.url}`)).toEqual([
      'GET /v2/authentication-settings',
      'PUT /v2/authentication-settings',
      'GET /v2/users/me/mfa',
      'POST /v2/users/me/mfa/enrollment/start',
      'POST /v2/users/me/mfa/recovery-codes/rotate',
      'POST /v2/users/me/mfa/disable',
      'POST /v2/users/7/mfa/reset',
    ])
  })

  it('keeps the user signed in when startMyMfaEnrollment, disableMyMfa, or rotateMyRecoveryCodes rejects a wrong password with 401 envelope', async () => {
    server = fakeApiServer(
      { status: 401, body: envelope(null, 401, 'Current password is incorrect') },
      { status: 401, body: envelope(null, 401, 'Current password is incorrect') },
      { status: 401, body: envelope(null, 401, 'Current password is incorrect') },
    )

    await expect(startMyMfaEnrollment({ currentPassword: 'wrong' })).rejects.toMatchObject({
      code: 401,
      message: 'Current password is incorrect',
    })
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBe('old-jwt')

    await expect(disableMyMfa({ currentPassword: 'wrong', code: '123456' })).rejects.toMatchObject({
      code: 401,
      message: 'Current password is incorrect',
    })
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBe('old-jwt')

    await expect(rotateMyRecoveryCodes({ currentPassword: 'wrong', code: '123456' })).rejects.toMatchObject({
      code: 401,
      message: 'Current password is incorrect',
    })
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBe('old-jwt')
  })
})
