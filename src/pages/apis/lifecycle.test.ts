import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createLifecycle, deleteLifecycles, getLifecycles, updateLifecycle, type LifecycleDetailDto } from './lifecycle'

const DETAIL = {
  lifecycle: { id: 5, name: 'Default', slug: 'default', description: 'd', spaceId: 1 },
  phases: [{ id: 1, lifecycleId: 5, name: 'Dev', sortOrder: 0, isOptionalPhase: false }],
} as unknown as LifecycleDetailDto

describe('lifecycle api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists a page by skip/take and maps it to the legacy { count, lifecycles } rows', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [DETAIL], totalCount: 1 }) })

    const result = await getLifecycles({ pageIndex: 2, pageSize: 50 })

    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/lifecycles', params: { skip: 50, take: 50 }, data: undefined }])
    expect(result).toEqual({
      count: 1,
      lifecycles: [{ id: 5, name: 'Default', slug: 'default', description: 'd', spaceId: 1, json: JSON.stringify({ phases: [{ name: 'Dev', isOptionalPhase: false }] }), lastModifiedOn: null, lastModifiedBy: '', phases: DETAIL.phases, lifecycle: DETAIL.lifecycle }],
    })
  })

  it('defaults to the first 100 lifecycles', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [], totalCount: 0 }) })

    await getLifecycles()

    expect(server.sent[0].params).toEqual({ skip: 0, take: 100 })
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getLifecycles()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('creates with POST and answers the created lifecycle of a 201', async () => {
    server = fakeApiServer({ status: 201, body: envelope({ lifecyclePhase: DETAIL }, 201) })

    await expect(createLifecycle({ lifecyclePhase: DETAIL })).resolves.toEqual(DETAIL)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/lifecycles', params: undefined, data: { lifecyclePhase: DETAIL } })
  })

  it('updates with PUT on the lifecycle route', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ lifecyclePhase: DETAIL }) })

    await expect(updateLifecycle({ id: 5, lifecyclePhase: DETAIL })).resolves.toEqual(DETAIL)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/lifecycles/5', params: undefined, data: { id: 5, lifecyclePhase: DETAIL } })
  })

  it('rejects a failed update with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Name in use') })

    await expect(updateLifecycle({ id: 5, lifecyclePhase: DETAIL })).rejects.toMatchObject({ code: 409, message: 'Name in use' })
  })

  it('deletes each id with DELETE and returns the ids not found', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ failIds: [] }) }, { status: 404, body: envelope({ failIds: [6] }, 404, 'Not found: 6') })

    await expect(deleteLifecycles([5, 6])).resolves.toEqual([6])
    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['DELETE /v2/lifecycles/5', 'DELETE /v2/lifecycles/6'])
  })

  it('rejects a delete refused for another reason', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Lifecycle in use') })

    await expect(deleteLifecycles([5])).rejects.toMatchObject({ code: 409, message: 'Lifecycle in use' })
  })
})
