import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from 'utils/request'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createExternalFeed, deleteExternalFeed, getExternalFeedPackageNotes, getExternalFeeds, listExternalFeedPackageVersions, searchExternalFeedPackages, testExternalFeed, updateExternalFeed, type ExternalFeedDto } from './externalFeed'

const FEED = { id: 3, name: 'Helm', feedType: 'Helm', feedUri: 'https://charts', slug: 'helm', username: '', packageAcquisitionLocationOptions: [], spaceId: 1 } as ExternalFeedDto
const SAVE = { feedType: 'Helm', feedUri: 'https://charts', username: '', name: 'Helm', slug: 'helm', packageAcquisitionLocationOptions: [], spaceId: 1 }

describe('externalFeed api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists a page by skip/take and answers the legacy { count, externalFeeds } shape', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [FEED], totalCount: 1 }) })

    await expect(getExternalFeeds({ pageSize: 20, spaceId: 1 })).resolves.toEqual({ count: 1, externalFeeds: [FEED] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/external-feeds', params: { skip: 0, take: 20 }, data: undefined }])
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getExternalFeeds()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('creates with POST and answers the created feed of a 201', async () => {
    server = fakeApiServer({ status: 201, body: envelope({ externalFeed: FEED }, 201) })

    await expect(createExternalFeed({ ...SAVE, password: 'p' })).resolves.toEqual(FEED)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/external-feeds', params: undefined, data: { ...SAVE, password: 'p' } })
  })

  it('updates with PUT on the feed route', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ externalFeed: FEED }) })

    await expect(updateExternalFeed({ ...SAVE, id: 3 })).resolves.toEqual(FEED)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/external-feeds/3', params: undefined, data: { ...SAVE, id: 3 } })
  })

  it('rejects a failed update with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Name in use') })

    const error = await updateExternalFeed({ ...SAVE, id: 3 }).catch((caught) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 409, message: 'Name in use' })
  })

  it('tests a saved feed through its connection-tests route', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ success: true, message: 'OK' }) })

    await expect(testExternalFeed(3)).resolves.toEqual({ success: true, message: 'OK' })
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/external-feeds/3/connection-tests', params: undefined, data: { id: 3 } })
  })

  it.each([
    [{ status: 200, body: envelope({ failIds: [] }) }],
    [{ status: 404, body: envelope({ failIds: [3] }, 404, 'Not found: 3') }],
  ])('deletes with DELETE, a feed already gone counting as deleted: %#', async (answer) => {
    server = fakeApiServer(answer)

    await expect(deleteExternalFeed(3)).resolves.toBeUndefined()
    expect(server.sent).toEqual([{ method: 'DELETE', url: '/v2/external-feeds/3', params: undefined, data: undefined }])
  })

  it('rejects a delete refused for another reason', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Feed in use') })

    await expect(deleteExternalFeed(3)).rejects.toMatchObject({ code: 409, message: 'Feed in use' })
  })

  it("searches a feed's packages on the feed route", async () => {
    server = fakeApiServer({ status: 200, body: envelope({ packages: ['nginx'] }) })

    await expect(searchExternalFeedPackages({ feedId: 3, query: 'ng' })).resolves.toEqual({ packages: ['nginx'] })
    expect(server.sent[0]).toEqual({ method: 'GET', url: '/v2/external-feeds/3/packages', params: { query: 'ng', take: 20 }, data: undefined })
  })

  it('keeps listing package versions on the legacy route (a path segment cannot hold an image name with a slash)', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ versions: ['1.0.0'] }) })

    await expect(listExternalFeedPackageVersions({ feedId: 3, packageId: 'bitnami/nginx' })).resolves.toEqual({ versions: ['1.0.0'] })
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/external-feeds/package-versions', params: { feedId: 3, packageId: 'bitnami/nginx', take: 30, includePreRelease: false } })
  })

  it('reads package notes with a GET whose packages are indexed query keys', async () => {
    const notes = { packages: [{ feedId: 3, packageId: 'a/b', version: '1.0.0+x', succeeded: true, notes: 'n', failureReason: null, published: null }] }
    server = fakeApiServer({ status: 200, body: envelope(notes) })

    await expect(getExternalFeedPackageNotes({ spaceId: 1, packages: [{ feedId: 3, packageId: 'a/b', version: '1.0.0+x' }] })).resolves.toEqual(notes)
    expect(server.sent[0].method).toBe('GET')
    expect(server.sent[0].url).toBe('/v2/external-feeds/package-notes?spaceId=1&packages%5B0%5D.feedId=3&packages%5B0%5D.packageId=a%2Fb&packages%5B0%5D.version=1.0.0%2Bx')
  })

  it('rejects refused package notes with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getExternalFeedPackageNotes({ packages: [] })).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })
})
