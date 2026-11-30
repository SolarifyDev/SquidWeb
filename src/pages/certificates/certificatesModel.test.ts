import { describe, expect, it } from 'vitest'
import { buildCreateCommand, certificateMatches, certificateSummary, draftErrors, emptyDraft, expiryStatus, formatDay, mapCertificateDto, sortCertificates, type CertificateItem } from './certificatesModel'
import type { CertificateDto } from 'pages/apis/certificate'

const NOW = new Date('2026-11-30T12:00:00Z')

const cert = (patch: Partial<CertificateItem>): CertificateItem => ({ ...mapCertificateDto({ id: 1, name: 'web', certificateDataFormat: 0 } as CertificateDto), ...patch })

describe('certificates model', () => {
  it.each([
    [{ notAfter: '2026-11-01T00:00:00Z', isExpired: false }, { tone: 'danger', label: 'Expired 1 Nov 2026' }],
    [{ notAfter: '2027-03-12T00:00:00Z', isExpired: true }, { tone: 'danger', label: 'Expired 12 Mar 2027' }],
    [{ notAfter: '2026-12-01T12:00:00Z', isExpired: false }, { tone: 'warning', label: 'Expires in 1 day' }],
    [{ notAfter: '2026-12-30T00:00:00Z', isExpired: false }, { tone: 'warning', label: 'Expires in 30 days' }],
    [{ notAfter: '2027-03-12T00:00:00Z', isExpired: false }, { tone: 'neutral', label: 'Expires 12 Mar 2027' }],
    [{ notAfter: undefined, isExpired: true }, { tone: 'danger', label: 'Expired' }],
    [{ notAfter: undefined, isExpired: false }, null],
  ])('expiryStatus(%j)', (input, expected) => {
    expect(expiryStatus(input, NOW)).toEqual(expected)
  })

  it.each([
    ['2027-03-12T23:30:00Z', '12 Mar 2027'],
    [undefined, ''],
    ['not a date', 'not a date'],
  ])('formatDay(%j) = %j', (value, expected) => {
    expect(formatDay(value)).toBe(expected)
  })

  it.each([
    [{ subject: 'CN=web', thumbprint: 'ABCDEF0123456789' }, 'CN=web · Thumbprint ABCDEF012345…'],
    [{ subject: '', thumbprint: 'AB' }, 'Thumbprint AB'],
    [{ subject: '', thumbprint: '' }, 'No subject'],
  ])('certificateSummary(%j) = %j', (input, expected) => {
    expect(certificateSummary(input)).toBe(expected)
  })

  it.each([
    ['', true],
    ['WEB', true],
    ['cn=web', true],
    ['abcd', true],
    ['nope', false],
  ])('certificateMatches(%j) = %s', (query, expected) => {
    expect(certificateMatches(cert({ subject: 'CN=web', thumbprint: 'ABCD' }), query)).toBe(expected)
  })

  it('sortCertificates puts archived after active, each by name', () => {
    const sorted = sortCertificates([cert({ name: 'b', archived: true }), cert({ name: 'c' }), cert({ name: 'a', archived: true }), cert({ name: 'a' })])

    expect(sorted.map((item) => `${item.name}${item.archived ? '*' : ''}`)).toEqual(['a', 'c', 'a*', 'b*'])
  })

  it.each([
    [{}, ['name', 'data']],
    [{ name: 'x' }, ['data']],
    [{ name: 'x', fileBase64: 'AAA' }, []],
    [{ name: 'x', dataMode: 'paste-text' }, ['data']],
    [{ name: 'x', dataMode: 'paste-text', certificateText: 'MII' }, []],
    [{ name: 'x', dataMode: 'create-self-signed' }, ['data']],
    [{ name: 'x', dataMode: 'create-self-signed', selfSignedCommonName: 'web.example.com' }, []],
  ])('draftErrors(%j) flags %j', (patch, expected) => {
    expect(Object.keys(draftErrors({ ...emptyDraft(), ...patch } as never))).toEqual(expected)
  })

  it('buildCreateCommand for an uploaded file sends its base64 and password', () => {
    const command = buildCreateCommand({ ...emptyDraft(), name: ' web ', fileBase64: 'AAA', password: 'pw', environmentIds: [2] }, 1)

    expect(command).toEqual({ name: 'web', commonName: undefined, notes: '', certificateData: 'AAA', password: 'pw', environmentIds: [2], spaceId: 1, keyType: undefined, validityDays: undefined, subjectAlternativeNames: undefined })
  })

  it('buildCreateCommand base64-encodes pasted PEM and keeps pasted base64 as is', () => {
    expect(buildCreateCommand({ ...emptyDraft(), dataMode: 'paste-text', certificateText: '-----BEGIN X-----' }, 1).certificateData).toBe(btoa('-----BEGIN X-----'))
    expect(buildCreateCommand({ ...emptyDraft(), dataMode: 'paste-text', certificateText: ' MIIB ' }, 1).certificateData).toBe('MIIB')
  })

  it.each([
    ['NIST P-256', 2],
    ['NIST P-384', 3],
    ['NIST P-521', 4],
  ])('buildCreateCommand self-signed with %s sends keyType %s and no data or password', (algorithm, keyType) => {
    const command = buildCreateCommand({ ...emptyDraft(), name: 'ss', dataMode: 'create-self-signed', selfSignedCommonName: 'web', selfSignedKeyAlgorithm: algorithm }, 1)

    expect(command).toMatchObject({ commonName: 'web', certificateData: null, password: null, keyType, validityDays: 365, subjectAlternativeNames: [] })
  })
})
