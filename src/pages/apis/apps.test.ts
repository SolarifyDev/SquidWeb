import { afterEach, describe, expect, it, vi } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { axiosInstance } from 'utils/request'
import { askForFailureAdvice, cancelFailureAdvice, deleteAppVersion, failureAdviceEventsPath, getApp, getFailureAdvice, goBackTo, listApps, listAppServers, publishApp, pushAppVersion, type AppDetail, type AppVersion } from './apps'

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

  it('theAdviceAboutAFailure_BelongsToTheAppAndItsTask', async () => {
    const question = { provider: 'api.example.com', model: 'model-1', textSha256: 'sha' }
    server = fakeApiServer(...[1, 2, 3].map(() => ({ status: 200, body: envelope({ available: true }) })))

    await getFailureAdvice(7, 200)
    await askForFailureAdvice(7, 200, question)
    await cancelFailureAdvice(7, 200)

    const path = '/v2/apps/7/failures/200/advice'
    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual([`GET ${path}`, `POST ${path}`, `POST ${path}/cancellation`])
    expect(server.sent[1].data).toMatchObject(question)
    expect(failureAdviceEventsPath(7, 200)).toBe(`${path}/events`)
  })

  it('goingBack_NamesTheAppsOwnServers', async () => {
    server = fakeApiServer({ status: 201, body: envelope({}, 201) })
    await goBackTo(3, { projectId: 7, environmentId: 5, servers: [{ id: 41, name: 'web-1' }] } as AppDetail, { releaseId: 1 } as AppVersion)

    expect(server.sent[0]).toMatchObject({ method: 'POST', url: '/v2/deployments/rollbacks', data: { spaceId: 3, projectId: 7, environmentId: 5, releaseId: 1, specificMachineIds: ['41'] } })
  })
  it('aNewVersion_IsTheFileItself_SentToTheApp_AndTakenBackThere', async () => {
    const file = new Blob(['x'])
    const onProgress = vi.fn()
    const post = vi.spyOn(axiosInstance, 'post')
    server = fakeApiServer({ status: 200, body: envelope({ deduplicated: false }) }, { status: 200, body: envelope({ deleted: true }) })

    await pushAppVersion(7, file, { fileName: 'shop.zip', onProgress })
    await deleteAppVersion(7, '1.0.2+build 5')

    expect(server.sent[0]).toMatchObject({ method: 'POST', url: '/v2/apps/7/versions', params: { fileName: 'shop.zip' }, data: file })
    expect(server.sent[1]).toMatchObject({ method: 'DELETE', url: '/v2/apps/7/versions/1.0.2%2Bbuild%205' })

    const config = post.mock.calls[0][2]
    expect(config).toMatchObject({ timeout: 0, skipSpaceIdInjection: true, headers: { 'Content-Type': 'application/octet-stream' } })
    config?.onUploadProgress?.({ loaded: 1 } as never)
    expect(onProgress).toHaveBeenCalledWith(1, file.size)
    post.mockRestore()
  })
})
