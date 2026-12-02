import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { getAuthToken } from 'utils/auth'
import { changePassword, getCurrentUser, updateUserStatus } from './account'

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

  it('rejects a wrong current password with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Current password is incorrect') })

    await expect(changePassword({ userId: 7, currentPassword: 'x', newPassword: 'y' })).rejects.toMatchObject({ code: 400, message: 'Current password is incorrect' })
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
