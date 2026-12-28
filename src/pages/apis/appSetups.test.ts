import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { appSetupEventsPath, cancelAppSetup, getAppSetup, listOpenAppSetups, startAppSetup } from './appSetups'

describe('app setups API', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server.restore())

  it('starts, reads, lists and cancels', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ id: 12, items: [{ id: 12 }], totalCount: 1 }) })
    const command = { spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.2' }

    expect(await startAppSetup(command)).toMatchObject({ id: 12 })
    await getAppSetup(12)
    expect(await listOpenAppSetups(7)).toEqual([{ id: 12 }])
    await cancelAppSetup(12)

    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['POST /v2/apps/setups', 'GET /v2/apps/setups/12', 'GET /v2/apps/setups', 'POST /v2/apps/setups/12/cancellation'])
    expect(server.sent[0].data).toEqual(command)
    expect(server.sent[2].params).toMatchObject({ openOnly: true, projectId: 7 })
    expect(appSetupEventsPath(12)).toBe('/v2/apps/setups/12/events')
  })
})
