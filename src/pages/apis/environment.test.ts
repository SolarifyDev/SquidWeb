import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createEnvironment, getEnvironments, updateEnvironmentProtection, type EnvironmentDto } from './environment'

const ENVIRONMENT = { id: 2, name: 'Production', slug: 'production', sortOrder: 1 } as EnvironmentDto

describe('environment api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists a page by skip/take and answers the legacy { count, environments } shape', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [ENVIRONMENT], totalCount: 1 }) })

    await expect(getEnvironments({ pageSize: 1000, spaceId: 1 })).resolves.toEqual({ count: 1, environments: [ENVIRONMENT] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/environments', params: { spaceId: 1, skip: 0, take: 500 }, data: undefined }])
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getEnvironments()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('creates with POST and answers the created environment of a 201', async () => {
    const command = { spaceId: 1, slug: 'production', name: 'Production', description: '', sortOrder: 1, useGuidedFailure: false, allowDynamicInfrastructure: false }
    server = fakeApiServer({ status: 201, body: envelope({ environment: ENVIRONMENT }, 201) })

    await expect(createEnvironment(command)).resolves.toEqual(ENVIRONMENT)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/environments', params: undefined, data: command })
  })

  it('rejects a failed create with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Name is required') })

    await expect(createEnvironment({ spaceId: 1, slug: '', name: '', description: '', sortOrder: 0, useGuidedFailure: false, allowDynamicInfrastructure: false })).rejects.toMatchObject({ code: 400, message: 'Name is required' })
  })

  it.each([true, false])('changes protection to %s with PUT to its own route and answers the environment', async (isProtected) => {
    const changed = { ...ENVIRONMENT, spaceId: 1, isProtected }
    server = fakeApiServer({ status: 200, body: envelope({ environment: changed }) })

    await expect(updateEnvironmentProtection({ id: 2, spaceId: 1 }, isProtected)).resolves.toEqual(changed)
    expect(server.sent).toEqual([{ method: 'PUT', url: '/v2/environments/2/protection', params: undefined, data: { id: 2, spaceId: 1, isProtected } }])
  })

  it('rejects a refused protection change with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(updateEnvironmentProtection({ id: 2, spaceId: 1 }, true)).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })
})
