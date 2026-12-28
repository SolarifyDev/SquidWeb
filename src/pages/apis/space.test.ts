import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createSpace, deleteSpace, getAppRunRetention, getSpace, getSpaceManagers, getSpaces, setAppRunRetention, updateSpace } from './space'

const SPACE = { id: 2, name: 'Team B', slug: 'team-b', description: 'd', isDefault: false, taskQueueStopped: false, isPrivate: true }
const ok = (data: unknown, code = 200) => ({ status: code, body: envelope(data, code) })

describe('space api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('reads every space and answers the legacy array', async () => {
    server = fakeApiServer(ok({ items: [SPACE], totalCount: 1 }))

    await expect(getSpaces()).resolves.toEqual([SPACE])
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/spaces', params: { skip: 0, take: 500 }, data: undefined }])
  })

  it('reads one space and its managers', async () => {
    server = fakeApiServer(ok(SPACE), ok({ teams: [{ teamId: 4, teamName: 'Owners' }], users: [{ userId: 1, userName: 'admin', displayName: 'Admin' }] }))

    await expect(getSpace(2)).resolves.toEqual(SPACE)
    await expect(getSpaceManagers(2)).resolves.toEqual({ teams: [{ teamId: 4, teamName: 'Owners' }], users: [{ userId: 1, userName: 'admin', displayName: 'Admin' }] })
    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['GET /v2/spaces/2', 'GET /v2/spaces/2/managers'])
  })

  it('rejects a missing space with the envelope error', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Space 2 not found') })

    await expect(getSpace(2)).rejects.toMatchObject({ code: 404, message: 'Space 2 not found' })
  })

  it('creates with POST and answers the created space of a 201', async () => {
    const command = { name: 'Team B', isPrivate: true, ownerTeamIds: [4] }
    server = fakeApiServer(ok(SPACE, 201))

    await expect(createSpace(command)).resolves.toEqual(SPACE)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/spaces', params: undefined, data: command })
  })

  it('updates with PUT on the space route', async () => {
    const command = { id: 2, name: 'Team B', taskQueueStopped: true }
    server = fakeApiServer(ok(SPACE))

    await expect(updateSpace(command)).resolves.toEqual(SPACE)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/spaces/2', params: undefined, data: command })
  })

  it('deletes with DELETE on the space route and rejects a refused delete', async () => {
    server = fakeApiServer(ok(null), { status: 409, body: envelope(null, 409, 'The default space cannot be deleted') })

    await deleteSpace({ id: 2 })
    await expect(deleteSpace({ id: 1 })).rejects.toMatchObject({ code: 409, message: 'The default space cannot be deleted' })
    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['DELETE /v2/spaces/2', 'DELETE /v2/spaces/1'])
  })

  it('reads and sets how long app publish records are kept', async () => {
    const policy = { mode: 'Days' as const, quantity: 7 }
    server = fakeApiServer(ok({ mode: 'Default', quantity: null }), ok(policy))

    await expect(getAppRunRetention(2)).resolves.toEqual({ mode: 'Default', quantity: null })
    await expect(setAppRunRetention(2, policy)).resolves.toEqual(policy)
    expect(server.sent[1]).toEqual({ method: 'PUT', url: '/v2/spaces/2/app-run-retention-policy', params: undefined, data: policy })
  })
})
