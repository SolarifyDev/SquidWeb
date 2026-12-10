import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createTargetTag, getTargetTags } from './targetTag'

const TAG = { id: 2, name: 'web', spaceId: 1 }

describe('targetTag api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists every tag as { targetTags }', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [TAG], totalCount: 1 }) })

    await expect(getTargetTags()).resolves.toEqual({ targetTags: [TAG] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/target-tags', params: { skip: 0, take: 500 }, data: undefined }])
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getTargetTags()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('creates with POST and answers the created tag', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ targetTag: TAG }) })

    await expect(createTargetTag({ name: 'web', spaceId: 1 })).resolves.toEqual(TAG)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/target-tags', params: undefined, data: { name: 'web', spaceId: 1 } })
  })

  it('rejects a conflicting create with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Tag exists') })

    await expect(createTargetTag({ name: 'web', spaceId: 1 })).rejects.toMatchObject({ code: 409, message: 'Tag exists' })
  })
})
