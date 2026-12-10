import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createPackageStore, deletePackageStore, getPackageStoreProviders, getPackageStores, setDefaultPackageStore, testPackageStore, testPackageStoreSettings, updatePackageStore, type PackageStoreDto } from './packageStore'

const STORE = { id: 2, name: 'Local', kind: 'LocalFolder', properties: {}, secretHasValue: {}, isDefault: true, warnings: [] } as PackageStoreDto
const SAVE = { name: 'Local', properties: { path: '/data' }, secrets: {} }

describe('packageStore api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('reads every store, all pages, normalised as the legacy array', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [{ ...STORE, properties: null, secretHasValue: null, warnings: null }], totalCount: 1 }) })

    await expect(getPackageStores()).resolves.toEqual([STORE])
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/package-stores', params: { skip: 0, take: 500 }, data: undefined }])
  })

  it('reads every provider, fields without options normalised', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [{ kind: 'S3', displayName: 'S3', fields: [{ key: 'bucket', label: 'Bucket', kind: 'Text', required: true }] }], totalCount: 1 }) })

    const providers = await getPackageStoreProviders()

    expect(providers[0].fields[0].options).toEqual([])
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/package-stores/providers', params: { skip: 0, take: 500 } })
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getPackageStores()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('creates with POST and answers the created store of a 201', async () => {
    server = fakeApiServer({ status: 201, body: envelope(STORE, 201) })

    await expect(createPackageStore({ ...SAVE, kind: 'LocalFolder' })).resolves.toEqual(STORE)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/package-stores', params: undefined, data: { ...SAVE, kind: 'LocalFolder' } })
  })

  it('updates with PUT on the store route', async () => {
    server = fakeApiServer({ status: 200, body: envelope(STORE) })

    await expect(updatePackageStore({ ...SAVE, id: 2 })).resolves.toEqual(STORE)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/package-stores/2', params: undefined, data: { ...SAVE, id: 2 } })
  })

  it('deletes with DELETE on the store route', async () => {
    server = fakeApiServer({ status: 200, body: envelope(null) })

    await expect(deletePackageStore(2)).resolves.toBeNull()
    expect(server.sent[0]).toEqual({ method: 'DELETE', url: '/v2/package-stores/2', params: undefined, data: undefined })
  })

  it('rejects a refused delete with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'The default store cannot be deleted') })

    await expect(deletePackageStore(2)).rejects.toMatchObject({ code: 409, message: 'The default store cannot be deleted' })
  })

  it('makes a store the default through its default route', async () => {
    server = fakeApiServer({ status: 200, body: envelope(STORE) })

    await expect(setDefaultPackageStore(2)).resolves.toEqual(STORE)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/package-stores/2/default', params: undefined, data: { id: 2 } })
  })

  it('tests a saved store and unsaved settings through the connection-tests routes', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ success: true, message: 'OK' }) })
    const settings = { kind: 'S3', properties: {}, secrets: {}, storeId: 2 }

    await expect(testPackageStore(2)).resolves.toEqual({ success: true, message: 'OK' })
    await testPackageStoreSettings(settings)

    expect(server.sent).toEqual([
      { method: 'POST', url: '/v2/package-stores/2/connection-tests', params: undefined, data: { id: 2 } },
      { method: 'POST', url: '/v2/package-stores/connection-tests', params: undefined, data: settings },
    ])
  })
})
