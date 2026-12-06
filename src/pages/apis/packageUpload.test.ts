import { afterEach, describe, expect, it, vi } from 'vitest'
import * as auth from 'utils/auth'
import { fakeUploadXhr, ticketFor } from 'pages/uploads/fakeUploadXhr'
import { PackageUploadError, PackageUploadUnreachableError, packageUploadUrl, readTicketDetails, uploadPackageFile } from './packageUpload'

const SHA = 'ab'.repeat(32)

describe('readTicketDetails', () => {
  it('reads the package, version, size, digest and expiry the ticket names', () => {
    const details = readTicketDetails(ticketFor({ pkg: 'Acme.Web', ver: '1.2.3', size: 42, sha: SHA.toUpperCase(), exp: 1_800_000_000 }))

    expect(details).toEqual({ packageId: 'Acme.Web', version: '1.2.3', sizeBytes: 42, sha256: SHA, expiresAt: new Date(1_800_000_000_000) })
  })

  it('leaves the version to the version rule when the ticket names none', () => {
    expect(readTicketDetails(ticketFor({ pkg: 'Acme.Web', ver: null, size: 42, sha: SHA, exp: 1 }))?.version).toBeNull()
  })

  it.each([['not-a-ticket'], ['squ2.e30.sig'], ['squ1.%%%.sig'], [ticketFor({ pkg: 'Acme.Web' })]])('reads nothing from %s', (ticket) => {
    expect(readTicketDetails(ticket)).toBeNull()
  })
})

describe('uploadPackageFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('posts the file as the raw body to the ticket URL, with no credential but the ticket even for a signed-in person, and reports progress', async () => {
    vi.spyOn(auth, 'getAuthToken').mockReturnValue('person-session-token')
    const { sent } = fakeUploadXhr({ status: 200, body: { code: 200, msg: null, data: { package: { packageId: 'Acme.Web', version: '1.2.3', sizeBytes: 3, sha256: SHA }, deduplicated: false } } })
    const file = new Blob([new Uint8Array([1, 2, 3])])
    const progress: number[] = []

    const result = await uploadPackageFile('squ1.a.b', file, (fraction) => progress.push(fraction))

    expect(result.package.version).toBe('1.2.3')
    expect(progress).toEqual([0.5, 1])
    expect(sent).toEqual([{ method: 'POST', url: `${window.location.origin}/api/v2/package-uploads/squ1.a.b`, headers: { 'Content-Type': 'application/octet-stream' }, withCredentials: false, body: file }])
    expect(packageUploadUrl('squ1.a.b')).toBe(sent[0].url)
  })

  it('rejects with the status and error kind of a refusal', async () => {
    fakeUploadXhr({ status: 400, body: { code: 400, msg: 'The upload does not match the SHA-256', errorKind: 'UploadDigestMismatch' } })

    const error = await uploadPackageFile('squ1.a.b', new Blob([]), () => {}).catch((e) => e)

    expect(error).toBeInstanceOf(PackageUploadError)
    expect(error).toMatchObject({ status: 400, errorKind: 'UploadDigestMismatch', message: 'The upload does not match the SHA-256' })
  })

  it('rejects with a refusal that has no envelope', async () => {
    fakeUploadXhr({ status: 502 })

    await expect(uploadPackageFile('squ1.a.b', new Blob([]), () => {})).rejects.toMatchObject({ status: 502, errorKind: null })
  })

  it('rejects as unreachable when the request never gets an answer', async () => {
    fakeUploadXhr({ status: 0, networkError: true })

    await expect(uploadPackageFile('squ1.a.b', new Blob([]), () => {})).rejects.toBeInstanceOf(PackageUploadUnreachableError)
  })
})
