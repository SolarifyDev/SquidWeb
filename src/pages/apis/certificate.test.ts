import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createCertificate, deleteCertificates, getCertificates, type CertificateDto } from './certificate'

const CERTIFICATE = { id: 9, name: 'Wildcard' } as CertificateDto

describe('certificate api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists a page by skip/take and answers the legacy { count, certificates } shape', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [CERTIFICATE], totalCount: 1 }) })

    await expect(getCertificates({ pageSize: 1000, spaceId: 1 })).resolves.toEqual({ count: 1, certificates: [CERTIFICATE] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/certificates', params: { spaceId: 1, skip: 0, take: 500 }, data: undefined }])
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getCertificates()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('creates with POST and answers the created certificate of a 201', async () => {
    const command = { name: 'Wildcard', notes: '', environmentIds: [], spaceId: 1, commonName: '*.example.com' }
    server = fakeApiServer({ status: 201, body: envelope({ certificate: CERTIFICATE }, 201) })

    await expect(createCertificate(command)).resolves.toEqual(CERTIFICATE)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/certificates', params: undefined, data: command })
  })

  it('rejects a failed create with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'The certificate data is not valid') })

    await expect(createCertificate({ name: 'x', notes: '', environmentIds: [], spaceId: 1 })).rejects.toMatchObject({ code: 400, message: 'The certificate data is not valid' })
  })

  it('deletes each id with DELETE and reports a missing one in failIds', async () => {
    server = fakeApiServer({ status: 404, body: envelope({ failIds: [9] }, 404, 'Not found: 9') })

    await expect(deleteCertificates({ ids: [9] })).resolves.toEqual({ failIds: [9] })
    expect(server.sent[0]).toMatchObject({ method: 'DELETE', url: '/v2/certificates/9' })
  })
})
