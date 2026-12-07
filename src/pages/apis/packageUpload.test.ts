import { afterEach, describe, expect, it, vi } from 'vitest'
import * as auth from 'utils/auth'
import { fakeUploadXhr, ticketFor } from 'pages/uploads/fakeUploadXhr'
import { DECLARED_SHA256_HEADER, DECLARED_SIZE_HEADER, PackageUploadError, PackageUploadUnreachableError, packageUploadUrl, readTicketDetails, uploadPackageFile } from './packageUpload'

const SHA = 'ab'.repeat(32)

describe('readTicketDetails', () => {
  it('reads the package, version, size, digest and expiry the ticket names', () => {
    const details = readTicketDetails(ticketFor({ pkg: 'Acme.Web', ver: '1.2.3', size: 42, sha: SHA.toUpperCase(), exp: 1_800_000_000 }))

    expect(details).toEqual({ ownerUserId: 7, packageId: 'Acme.Web', version: '1.2.3', sizeBytes: 42, sha256: SHA, maxSizeBytes: null, expiresAt: new Date(1_800_000_000_000) })
  })

  it('reads a page-mode ticket that names no file: its mode and the largest file it takes instead', () => {
    const details = readTicketDetails(ticketFor({ pkg: 'Acme.Web', ver: null, size: 0, sha: null, exp: 1_800_000_000, mode: 'Page', max: 2147483648 }))

    expect(details).toEqual({ ownerUserId: 7, packageId: 'Acme.Web', version: null, sizeBytes: null, sha256: null, maxSizeBytes: 2147483648, expiresAt: new Date(1_800_000_000_000) })
  })

  it('reads a page-mode ticket that names its file as one that names it', () => {
    expect(readTicketDetails(ticketFor({ pkg: 'Acme.Web', size: 42, sha: SHA, exp: 1, mode: 'Page' }))).toMatchObject({ sizeBytes: 42, sha256: SHA, maxSizeBytes: null })
  })

  it('leaves the version to the version rule when the ticket names none', () => {
    expect(readTicketDetails(ticketFor({ pkg: 'Acme.Web', ver: null, size: 42, sha: SHA, exp: 1 }))?.version).toBeNull()
  })

  it.each([['not-a-ticket'], ['squ2.e30.sig'], ['squ1.%%%.sig'], [ticketFor({ pkg: 'Acme.Web' })], [ticketFor({ pkg: 'Acme.Web', exp: 1, sha: null, max: 10 })], [ticketFor({ pkg: 'Acme.Web', exp: 1, sha: null, mode: 'Page' })]])('reads nothing from %s', (ticket) => {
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

  it('declares the size and SHA-256 the page measured, with the signed-in person\'s own token, for a ticket that names no file', async () => {
    const { sent } = fakeUploadXhr({ status: 200, body: { code: 200, msg: null, data: { package: { packageId: 'Acme.Web', version: '1.0.0', sizeBytes: 3, sha256: SHA }, deduplicated: false } } })

    await uploadPackageFile('squ1.a.b', new Blob(['abc']), () => {}, { sizeBytes: 3, sha256: SHA, sessionToken: 'session-jwt' })

    expect(sent[0].headers).toEqual({ 'Content-Type': 'application/octet-stream', [DECLARED_SIZE_HEADER]: '3', [DECLARED_SHA256_HEADER]: SHA, Authorization: 'Bearer session-jwt' })
    expect(sent[0].withCredentials).toBe(false)
    expect([DECLARED_SIZE_HEADER, DECLARED_SHA256_HEADER]).toEqual(['X-Squid-File-Size', 'X-Squid-File-Sha256'])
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
