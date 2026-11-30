import type { CertificateDto, CreateCertificateCommand } from 'pages/apis/certificate'
import type { StatusTone } from 'components/listPage/ListPage'
import { matchesQuery } from 'components/listPage/listModel'

// Pure logic behind the Certificates list and form: mapping, expiry status, filtering and the create command.

export type CertificateFormat = 'PFX' | 'PEM' | 'DER'
export type CertificateDataMode = 'upload-file' | 'paste-text' | 'create-self-signed'

export interface CertificateItem {
  id: number
  name: string
  notes: string
  format: CertificateFormat
  thumbprint: string
  subject: string
  issuer: string
  subjectCommonName: string
  selfSigned: boolean
  hasPrivateKey: boolean
  version: number
  serialNumber: string
  signatureAlgorithmName: string
  notAfter?: string
  notBefore?: string
  isExpired: boolean
  archived: boolean
  environmentIds: number[]
}

export interface CertificateDraft {
  name: string
  notes: string
  dataMode: CertificateDataMode
  fileName: string
  fileBase64: string
  password: string
  certificateText: string
  selfSignedCommonName: string
  selfSignedKeyAlgorithm: string
  environmentIds: number[]
}

export const KEY_ALGORITHMS = ['NIST P-256', 'NIST P-384', 'NIST P-521']

const FORMATS: Record<number, CertificateFormat> = { 0: 'PFX', 1: 'DER', 2: 'PEM' }

const KEY_TYPES: Record<string, number> = { 'NIST P-256': 2, 'NIST P-384': 3, 'NIST P-521': 4 }

const EXPIRY_WARNING_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

export function mapCertificateDto(dto: CertificateDto): CertificateItem {
  return {
    id: dto.id,
    name: dto.name,
    notes: dto.notes ?? '',
    format: FORMATS[dto.certificateDataFormat] ?? 'PFX',
    thumbprint: dto.thumbprint ?? '',
    subject: dto.subjectDistinguishedName || dto.subjectCommonName || '',
    issuer: dto.issuerDistinguishedName || dto.issuerCommonName || '',
    subjectCommonName: dto.subjectCommonName ?? '',
    selfSigned: !!dto.selfSigned,
    hasPrivateKey: !!dto.hasPrivateKey,
    version: dto.version ?? 0,
    serialNumber: dto.serialNumber ?? '',
    signatureAlgorithmName: dto.signatureAlgorithmName ?? '',
    notAfter: dto.notAfter,
    notBefore: dto.notBefore,
    isExpired: !!dto.isExpired,
    archived: !!dto.archived,
    environmentIds: dto.environmentIds ?? [],
  }
}

/** "12 Mar 2027" — the same everywhere, independent of the viewer's time zone. */
export function formatDay(value?: string): string {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return value ?? ''

  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export interface ExpiryStatus {
  tone: StatusTone
  label: string
}

/** Expired → danger; expires within 30 days → warning; otherwise a neutral "Expires 12 Mar 2027". */
export function expiryStatus(cert: Pick<CertificateItem, 'notAfter' | 'isExpired'>, now: Date): ExpiryStatus | null {
  const expires = cert.notAfter ? new Date(cert.notAfter).getTime() : NaN
  if (Number.isNaN(expires)) return cert.isExpired ? { tone: 'danger', label: 'Expired' } : null

  const day = formatDay(cert.notAfter)
  const daysLeft = Math.ceil((expires - now.getTime()) / DAY_MS)

  if (cert.isExpired || daysLeft <= 0) return { tone: 'danger', label: `Expired ${day}` }
  if (daysLeft <= EXPIRY_WARNING_DAYS) return { tone: 'warning', label: `Expires in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}` }

  return { tone: 'neutral', label: `Expires ${day}` }
}

/** The row's one-line summary: subject, then a short thumbprint. */
export function certificateSummary(cert: Pick<CertificateItem, 'subject' | 'thumbprint'>): string {
  const thumbprint = cert.thumbprint ? `Thumbprint ${cert.thumbprint.slice(0, 12)}${cert.thumbprint.length > 12 ? '…' : ''}` : ''

  return [cert.subject, thumbprint].filter(Boolean).join(' · ') || 'No subject'
}

export function certificateMatches(cert: CertificateItem, query: string): boolean {
  return matchesQuery(query, cert.name, cert.subject, cert.thumbprint)
}

/** Active certificates first (by name), archived ones after them. */
export function sortCertificates(certs: CertificateItem[]): CertificateItem[] {
  return [...certs].sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name))
}

// ── Create form ──────────────────────────────────────────────────────────────

export function emptyDraft(): CertificateDraft {
  return { name: '', notes: '', dataMode: 'upload-file', fileName: '', fileBase64: '', password: '', certificateText: '', selfSignedCommonName: '', selfSignedKeyAlgorithm: 'NIST P-256', environmentIds: [] }
}

export type DraftErrors = Partial<Record<'name' | 'data', string>>

export function draftErrors(draft: CertificateDraft): DraftErrors {
  const errors: DraftErrors = {}

  if (!draft.name.trim()) errors.name = 'Enter a name for the certificate.'

  const dataError = dataModeError(draft)
  if (dataError) errors.data = dataError

  return errors
}

function dataModeError(draft: CertificateDraft): string | undefined {
  if (draft.dataMode === 'upload-file' && !draft.fileBase64) return 'Choose a certificate file to upload.'
  if (draft.dataMode === 'paste-text' && !draft.certificateText.trim()) return 'Paste the certificate text.'
  if (draft.dataMode === 'create-self-signed' && !draft.selfSignedCommonName.trim()) return 'Enter a common name for the self-signed certificate.'

  return undefined
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000

  for (let i = 0; i < bytes.length; i += chunkSize) binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))

  return btoa(binary)
}

function pastedCertificateData(text: string): string {
  return text.includes('-----BEGIN') ? bytesToBase64(new TextEncoder().encode(text)) : text.trim()
}

function certificateDataOf(draft: CertificateDraft): string | null {
  if (draft.dataMode === 'create-self-signed') return null
  if (draft.dataMode === 'upload-file') return draft.fileBase64

  return pastedCertificateData(draft.certificateText)
}

export function buildCreateCommand(draft: CertificateDraft, spaceId: number): CreateCertificateCommand {
  const selfSigned = draft.dataMode === 'create-self-signed'

  return {
    name: draft.name.trim(),
    commonName: selfSigned ? draft.selfSignedCommonName.trim() : undefined,
    notes: draft.notes.trim(),
    certificateData: certificateDataOf(draft),
    password: selfSigned ? null : draft.password,
    environmentIds: draft.environmentIds,
    spaceId,
    keyType: selfSigned ? KEY_TYPES[draft.selfSignedKeyAlgorithm] ?? 3 : undefined,
    validityDays: selfSigned ? 365 : undefined,
    subjectAlternativeNames: selfSigned ? [] : undefined,
  }
}

export function environmentSummary(ids: number[], names: Map<number, string>): string {
  if (ids.length === 0) return 'Any environment (default)'

  return ids.map((id) => names.get(id) ?? `Environment ${id}`).join(', ')
}

export const DATA_MODE_LABELS: Record<CertificateDataMode, string> = {
  'upload-file': 'Upload a file',
  'paste-text': 'Paste text',
  'create-self-signed': 'Create self-signed',
}
