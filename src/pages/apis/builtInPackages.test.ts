import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { askForPackageAdvice, cancelPackageAdvice, deleteBuiltInPackageVersion, getBuiltInFeedSummary, getPackageAdvice, getPackageRetention, getPackageVersionRule, getRecipeRecommendations, listBuiltInPackageVersions, listBuiltInPackages, packageAdviceEventsPath, previewPackageRetention, pushBuiltInPackage, setPackageRetention, setPackageVersionRule, type BuiltInPackageVersionDto } from './builtInPackages'

const VERSION = { id: 1, packageId: 'Acme.Web', version: '1.2.3+build.5' } as BuiltInPackageVersionDto

describe('builtInPackages api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('keeps listing packages on the legacy route, whose answer carries the feed id', async () => {
    const data = { feedId: 9, totalCount: 1, packages: [] }
    server = fakeApiServer({ status: 200, body: envelope(data) })

    await expect(listBuiltInPackages('acme', { skip: 30 })).resolves.toEqual(data)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/builtin-feed/packages', params: { take: 30, skip: 30, filter: 'acme' } })
  })

  it('keeps pushing on the legacy route, where the package id may come from the file name', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ package: VERSION, deduplicated: false, replaced: false }) })

    await pushBuiltInPackage(new Blob(['x']), { spaceId: 1, fileName: 'Acme.Web.1.0.0.zip' })

    expect(server.sent[0]).toMatchObject({ method: 'POST', url: '/builtin-feed/packages/push', params: { spaceId: 1, fileName: 'Acme.Web.1.0.0.zip', source: 'Upload' } })
  })

  it('reads every version of a package, all pages, as the legacy array', async () => {
    const full = Array.from({ length: 500 }, (_, i) => ({ ...VERSION, id: i }))
    server = fakeApiServer({ status: 200, body: envelope({ items: full, totalCount: 501 }) }, { status: 200, body: envelope({ items: [VERSION], totalCount: 501 }) })

    const versions = await listBuiltInPackageVersions('Acme.Web')

    expect(versions).toHaveLength(501)
    expect(server.sent.map((request) => [request.method, request.url, request.params])).toEqual([
      ['GET', '/v2/packages/Acme.Web/versions', { skip: 0, take: 500 }],
      ['GET', '/v2/packages/Acme.Web/versions', { skip: 500, take: 500 }],
    ])
  })

  it('rejects a refused version list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(listBuiltInPackageVersions('Acme.Web')).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('deletes a version with DELETE on its encoded path, the space in the query', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ deleted: true }) })

    await expect(deleteBuiltInPackageVersion(1, 'Acme.Web', '1.2.3+build.5')).resolves.toEqual({ deleted: true })
    expect(server.sent[0]).toEqual({ method: 'DELETE', url: '/v2/packages/Acme.Web/versions/1.2.3%2Bbuild.5', params: { spaceId: 1 }, data: undefined })
  })

  it.each([[409, 'A release uses this version'], [404, 'Not found']])('rejects a delete answered %i with the envelope error', async (status, msg) => {
    server = fakeApiServer({ status, body: envelope(null, status, msg) })

    await expect(deleteBuiltInPackageVersion(1, 'Acme.Web', '1.0.0')).rejects.toMatchObject({ code: status, message: msg })
  })

  it('asks for, reads and stops the advice about a version on its encoded path', async () => {
    const question = { spaceId: 3, packageSha256: 'sha', provider: 'api.example.com', model: 'model-1' }
    const advice = { available: true, id: 5, status: 'Running' }
    server = fakeApiServer(...[1, 2, 3].map(() => ({ status: 200, body: envelope(advice) })))

    await expect(getPackageAdvice('Acme.Web', '1.2.3+build.5')).resolves.toEqual(advice)
    await askForPackageAdvice('Acme.Web', '1.2.3+build.5', question)
    await cancelPackageAdvice('Acme.Web', '1.2.3+build.5', 3)

    const path = '/v2/packages/Acme.Web/versions/1.2.3%2Bbuild.5/advice'
    expect(server.sent.map(({ method, url, data }) => [method, url, data])).toEqual([['GET', path, undefined], ['POST', path, question], ['POST', `${path}/cancellation`, { spaceId: 3 }]])
    expect(packageAdviceEventsPath('Acme.Web', '1.2.3+build.5')).toBe(`${path}/events`)
  })

  it('reads the recipe recommendations of a version', async () => {
    const recommendations = { inspected: true, selection: { candidates: [], validKinds: [] } }
    server = fakeApiServer({ status: 200, body: envelope(recommendations) })

    await expect(getRecipeRecommendations('Acme.Web', '1.0.0')).resolves.toEqual(recommendations)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/packages/Acme.Web/versions/1.0.0/recipe-recommendations' })
  })

  it('reads, previews and sets the retention policy', async () => {
    const retention = { keepForever: false, days: 30 }
    server = fakeApiServer({ status: 200, body: envelope(retention) })

    await expect(getPackageRetention()).resolves.toEqual(retention)
    await previewPackageRetention(30)
    await expect(setPackageRetention(1, false, 30)).resolves.toEqual(retention)

    expect(server.sent).toEqual([
      { method: 'GET', url: '/v2/packages/retention-policy', params: undefined, data: undefined },
      { method: 'GET', url: '/v2/packages/retention-policy/preview', params: { days: 30 }, data: undefined },
      { method: 'POST', url: '/v2/packages/retention-policy', params: undefined, data: { spaceId: 1, keepForever: false, days: 30 } },
    ])
  })

  it('rejects an invalid retention with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Days must be between 1 and 3650') })

    await expect(setPackageRetention(1, false, 0)).rejects.toMatchObject({ code: 400, message: 'Days must be between 1 and 3650' })
  })

  it('reads the summary', async () => {
    const summary = { feedId: 9, packageCount: 1, versionCount: 2, totalSizeBytes: 3 }
    server = fakeApiServer({ status: 200, body: envelope(summary) })

    await expect(getBuiltInFeedSummary()).resolves.toEqual(summary)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/packages/summary' })
  })

  it("reads and sets a package's version rule under its feed", async () => {
    const rule = { feedId: 9, packageId: 'Acme.Web', versionTemplate: '1.0.{build}', isDefault: false }
    server = fakeApiServer({ status: 200, body: envelope(rule) })

    await expect(getPackageVersionRule(9, 'Acme.Web')).resolves.toEqual(rule)
    await expect(setPackageVersionRule(9, 'Acme.Web', '1.0.{build}')).resolves.toEqual(rule)

    expect(server.sent).toEqual([
      { method: 'GET', url: '/v2/external-feeds/9/package-version-rules/Acme.Web', params: undefined, data: undefined },
      { method: 'POST', url: '/v2/external-feeds/9/package-version-rules', params: undefined, data: { feedId: 9, packageId: 'Acme.Web', versionTemplate: '1.0.{build}' } },
    ])
  })

  it('rejects an invalid version rule with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Unknown token') })

    await expect(setPackageVersionRule(9, 'Acme.Web', '{nope}')).rejects.toMatchObject({ code: 400, message: 'Unknown token' })
  })
})
