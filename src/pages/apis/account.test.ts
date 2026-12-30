import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { fakeLocalStorage } from 'utils/fakeLocalStorage'
import { AUTH_TOKEN_KEY, getAuthExpiresAt, getAuthToken, getAuthUser, getMustChangePassword, setAuthSession } from 'utils/auth'
import { changePassword, getCurrentUser, normalizeLoginResponse, updateUserStatus } from './account'

vi.mock('utils/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/auth')>()
  return { ...actual, getAuthToken: vi.fn(() => 'token') }
})

describe('account api (canonical successors of the signed-in /auth routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('reads the current user', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ id: 1, userName: 'admin', displayName: 'Admin', isSystem: false, createdDate: '2026-01-01' }) })

    await expect(getCurrentUser()).resolves.toEqual({ id: 1, userName: 'admin', displayName: 'Admin', isSystem: false, emailAddress: null, createdAtUtc: '2026-01-01' })
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/users/me' })
  })

  it("changes a user's password with POST on that user's route", async () => {
    const command = { userId: 7, currentPassword: 'old', newPassword: 'new-password' }
    server = fakeApiServer({ status: 200, body: envelope(null) })

    await expect(changePassword(command)).resolves.toBeUndefined()
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/users/7/password', params: undefined, data: command })
  })

  it("updates a user's status with PUT", async () => {
    server = fakeApiServer({ status: 200, body: envelope(null) })

    await updateUserStatus(7, { isDisabled: true })

    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/users/7/status', params: undefined, data: { isDisabled: true } })
  })

  it('refuses to start without a token, as before', async () => {
    vi.mocked(getAuthToken).mockReturnValueOnce(null)
    server = fakeApiServer({ status: 200, body: envelope(null) })

    const error = await getCurrentUser().catch((caught) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 401, message: 'Not authenticated' })
    expect(server.sent).toHaveLength(0)
  })
})

describe('the session after a password change', () => {
  const USER = { id: 7, userName: 'alice', displayName: 'Alice' }
  const OLD_EXPIRY = '2099-01-01T00:00:00Z'
  const NEW_EXPIRY = '2099-01-02T00:00:00Z'
  const command = { userId: 7, currentPassword: 'old', newPassword: 'new-password' }

  let server: ReturnType<typeof fakeApiServer>

  const storedToken = () => window.localStorage.getItem(AUTH_TOKEN_KEY)
  const assign = vi.fn()

  beforeEach(() => {
    fakeLocalStorage()
    vi.spyOn(window.location, 'assign').mockImplementation(assign)
    setAuthSession('token', USER, { expiresAtUtc: OLD_EXPIRY, mustChangePassword: true })
  })

  afterEach(() => {
    server?.restore()
    assign.mockClear()
    vi.mocked(window.location.assign).mockRestore()
    vi.unstubAllGlobals()
  })

  it('is the one the answer carries, for the same person', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ accessToken: 'renewed', expiresAtUtc: NEW_EXPIRY }) })

    await changePassword(command)

    expect(storedToken()).toBe('renewed')
    expect(getAuthExpiresAt()).toBe(NEW_EXPIRY)
    expect(getAuthUser()).toEqual(USER)
    expect(getMustChangePassword()).toBe(false)
  })

  it.each([
    ['an older server, or a reset of somebody else, answers no data', undefined],
    ['the answer names no token', { accessToken: null, expiresAtUtc: NEW_EXPIRY }],
  ])('stays as it was when %s', async (_, data) => {
    server = fakeApiServer({ status: 200, body: envelope(data) })

    await changePassword(command)

    expect(storedToken()).toBe('token')
    expect(getAuthExpiresAt()).toBe(OLD_EXPIRY)
  })

  it.each([
    ['the current password is wrong', 401, 'Current password is incorrect'],
    ['the new password is too short', 500, 'New password must be at least 6 characters'],
  ])('stays as it was when %s', async (_, status, msg) => {
    server = fakeApiServer({ status, body: envelope(null, status, msg) })

    await expect(changePassword(command)).rejects.toMatchObject({ code: status, message: msg })

    expect(storedToken()).toBe('token')
    expect(assign).not.toHaveBeenCalled()
  })

  it('ends when the server no longer accepts the sign-in, which it says without a body', async () => {
    server = fakeApiServer({ status: 401, body: '' })

    await expect(changePassword(command)).rejects.toMatchObject({ response: { status: 401 } })

    expect(storedToken()).toBeNull()
    expect(assign).toHaveBeenCalledWith(expect.stringMatching(/^\/users\/sign-in\?redirect=/))
  })
})

describe('normalizeLoginResponse', () => {
  it('treats legacy backend responses with accessToken and no stage as authenticated', () => {
    const normalized = normalizeLoginResponse({
      accessToken: 'legacy-jwt',
      expiresAtUtc: '2099-01-01T00:00:00Z',
      userAccount: { id: 1, userName: 'admin', displayName: 'Admin', isSystem: false, createdDate: '2026-01-01' },
      mustChangePassword: false,
    })

    expect(normalized.stage).toBe('authenticated')
    expect(normalized.accessToken).toBe('legacy-jwt')
    expect(normalized.userAccount.userName).toBe('admin')
  })

  it('preserves explicit challenge stages returned by 2FA-enabled backends', () => {
    const normalized = normalizeLoginResponse({
      stage: 'mfa-required',
      challengeToken: 'c-1',
      challengeExpiresAtUtc: '2099-01-01T00:05:00Z',
      factorType: 'totp',
      userAccount: { id: 2, userName: 'alice', displayName: 'Alice', isSystem: false, createdAtUtc: '2026-01-01' },
    })

    expect(normalized.stage).toBe('mfa-required')
    expect(normalized.accessToken).toBeNull()
    expect(normalized.challengeToken).toBe('c-1')
  })
})
