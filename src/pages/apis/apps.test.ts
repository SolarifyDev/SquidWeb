import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { getApp, goBackTo, listApps, listAppServers, publishApp, type AppDetail, type AppVersion } from './apps'

describe('apps API', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server.restore())

  it('readsFromTheCanonicalRoutes', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [{ name: 'one' }], totalCount: 1 }) })
    expect(await listApps()).toEqual([{ name: 'one' }])
    await getApp(7)
    expect(await listAppServers()).toEqual([{ name: 'one' }])

    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['GET /v2/apps', 'GET /v2/apps/7', 'GET /v2/apps/servers'])
  })

  it('publishes', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ projectId: 7 }) })

    expect(await publishApp({ spaceId: 3, name: 'Shop', machineId: 41, packageId: 'shop', version: '1.0.1' })).toEqual({ projectId: 7 })
    expect(server.sent[0]).toMatchObject({ method: 'POST', url: '/v2/apps/publish', data: { spaceId: 3, name: 'Shop', machineId: 41, packageId: 'shop', version: '1.0.1' } })
  })

  it('goingBack_NamesTheAppsOwnServers', async () => {
    server = fakeApiServer({ status: 201, body: envelope({}, 201) })
    await goBackTo(3, { projectId: 7, environmentId: 5, servers: [{ id: 41, name: 'web-1' }] } as AppDetail, { releaseId: 1 } as AppVersion)

    expect(server.sent[0]).toMatchObject({ method: 'POST', url: '/v2/deployments/rollbacks', data: { spaceId: 3, projectId: 7, environmentId: 5, releaseId: 1, specificMachineIds: ['41'] } })
  })
})
