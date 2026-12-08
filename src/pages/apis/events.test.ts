import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { getEvents } from './events'

const event = (id: number) => ({ id, category: 1, messageTemplate: '' })

describe('events api (canonical route)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('reads the newest page with the filters and the cursor, answering the legacy keyset page', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [event(90), event(80)], totalCount: 7 }) })

    await expect(getEvents({ machineId: 4, documentType: 'Machine', beforeId: 100, take: 2 })).resolves.toEqual({ events: [event(90), event(80)], nextCursor: 80, hasMore: true })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/events', params: { machineId: 4, documentType: 'Machine', beforeId: 100, skip: 0, take: 2 }, data: undefined }])
  })

  it('reports no more pages once the filter matches nothing beyond this page', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [event(5)], totalCount: 1 }) })

    await expect(getEvents({ releaseId: 9 })).resolves.toEqual({ events: [event(5)], nextCursor: null, hasMore: false })
    expect(server.sent[0].params).toEqual({ releaseId: 9, skip: 0, take: 30 })
  })

  it('rejects a refused read with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getEvents({ releaseId: 9 })).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })
})
