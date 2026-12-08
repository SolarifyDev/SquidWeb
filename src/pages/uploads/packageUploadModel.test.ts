import { describe, expect, it } from 'vitest'
import { PackageUploadError, PackageUploadUnreachableError, type PackageUploadTicketDetails } from 'pages/apis/packageUpload'
import { canRetry, checkFile, checkFileWithinLimit, classifyUploadFailure, fileMismatchMessage, formatBytes, namesFile, sha256Hex } from './packageUploadModel'

// SHA-256 of the three bytes "abc".
const ABC_SHA = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'

const expected = (overrides: Partial<PackageUploadTicketDetails> = {}): PackageUploadTicketDetails => ({ ownerUserId: 7, packageId: 'Acme.Web', version: '1.0.0', sizeBytes: 3, sha256: ABC_SHA, maxSizeBytes: null, expiresAt: new Date(Date.now() + 60_000), ...overrides })

describe('checking the chosen file', () => {
  it('hashes with Web Crypto', async () => {
    expect(await sha256Hex(new Blob(['abc']))).toBe(ABC_SHA)
  })

  it('takes the file the ticket names', async () => {
    expect(await checkFile(new Blob(['abc']), expected())).toBeNull()
  })

  it('refuses a file of another size without reading it', async () => {
    let read = false

    expect(await checkFile(new Blob(['abcd']), expected(), async () => { read = true; return ABC_SHA })).toBe('size')
    expect(read).toBe(false)
  })

  it('refuses a file of the same size with other content', async () => {
    expect(await checkFile(new Blob(['abd']), expected())).toBe('digest')
  })
})

describe('a page-mode ticket that names no file', () => {
  const page = expected({ sizeBytes: null, sha256: null, maxSizeBytes: 10 })

  it('is told apart from one that names its file', () => {
    expect(namesFile(page)).toBe(false)
    expect(namesFile(expected())).toBe(true)
  })

  it.each([
    ['abc', null],
    ['', 'empty'],
    ['x'.repeat(11), 'tooLarge'],
  ])('takes any file with content up to its limit (%j)', (content, mismatch) => {
    expect(checkFileWithinLimit(new Blob([content]), page)).toBe(mismatch)
  })

  it('says why a file is refused before it is read', () => {
    expect(fileMismatchMessage('tooLarge', page, new Blob(['x'.repeat(11)]))).toBe('This file is 11 B, larger than the 10 B Squid accepts.')
    expect(fileMismatchMessage('empty', page, new Blob([]))).toMatch(/This file is empty/)
  })
})

describe('classifying a failed upload', () => {
  it.each([
    ['UploadSizeMismatch', 400, 'sizeMismatch'],
    ['UploadDigestMismatch', 400, 'digestMismatch'],
    ['UploadTicketExpired', 410, 'expired'],
    ['UploadTicketUsed', 409, 'used'],
    ['UploadTicketInvalid', 401, 'invalid'],
    ['UploadSignInRequired', 401, 'signIn'],
    [null, 410, 'expired'],
    [null, 409, 'used'],
    [null, 403, 'invalid'],
    [null, 413, 'tooLarge'],
    [null, 500, 'other'],
  ])('reads %s (HTTP %i) as %s', (errorKind, status, failure) => {
    expect(classifyUploadFailure(new PackageUploadError('refused', status, errorKind))).toBe(failure)
  })

  it('reads a network failure as unreachable', () => {
    expect(classifyUploadFailure(new PackageUploadUnreachableError())).toBe('unreachable')
  })

  it('lets the person try another file only while the link is still good', () => {
    expect(['sizeMismatch', 'digestMismatch', 'unreachable', 'other'].every((f) => canRetry(f as never))).toBe(true)
    expect(['expired', 'used', 'invalid', 'signIn', 'tooLarge'].some((f) => canRetry(f as never))).toBe(false)
  })
})

describe('formatBytes', () => {
  it.each([[512, '512 B'], [1536, '1.5 KB'], [20 * 1024 * 1024, '20.0 MB']])('%i is %s', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text)
  })
})
