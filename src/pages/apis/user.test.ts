import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createUser, getUsers } from './user'

const page = (items: unknown[], totalCount = items.length) => ({ status: 200, body: envelope({ items, totalCount }) })

describe('user api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('reads every user page by page and answers the legacy { users } shape, whatever page was asked for', async () => {
    const full = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, userName: `u${i + 1}`, displayName: `U${i + 1}` }))
    server = fakeApiServer(page(full, 501), page([{ id: 501, userName: 'last', displayName: 'Last', isDisabled: true }], 501))

    const result = await getUsers({ pageIndex: 1, pageSize: 1000 })

    expect(server.sent.map((request) => [request.method, request.url, request.params])).toEqual([
      ['GET', '/v2/users', { skip: 0, take: 500 }],
      ['GET', '/v2/users', { skip: 500, take: 500 }],
    ])
    expect(result.users).toHaveLength(501)
    expect(result.users[500]).toMatchObject({ id: 501, userName: 'last', isActive: false, isDisabled: true })
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getUsers()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('creates with POST and maps the created account', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ isSucceeded: true, userAccount: { id: 9, userName: 'svc', displayName: 'Svc' } }) })

    await expect(createUser({ userName: 'svc', displayName: 'Svc', password: '', isService: true })).resolves.toMatchObject({ id: 9, userName: 'svc' })
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/users', params: undefined, data: { userName: 'svc', displayName: 'Svc', password: '', isService: true } })
  })
})
