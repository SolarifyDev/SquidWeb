import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { getAllPermissions, getMyPermissions } from './permission'

describe('permission api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('reads every permission and answers the legacy array', async () => {
    const permissions = [{ name: 'ProjectView', scope: 'SpaceOnly' }]
    server = fakeApiServer({ status: 200, body: envelope({ items: permissions, totalCount: 1 }) })

    await expect(getAllPermissions()).resolves.toEqual(permissions)
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/permissions', params: { skip: 0, take: 500 }, data: undefined }])
  })

  it("reads the caller's permissions", async () => {
    server = fakeApiServer({ status: 200, body: envelope({ userId: 1, permissions: ['ProjectView'] }) })

    await expect(getMyPermissions()).resolves.toEqual({ userId: 1, permissions: ['ProjectView'] })
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/users/me/permissions' })
  })

  it('rejects a refused read with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getAllPermissions()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })
})
