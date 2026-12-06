import { resolveApiBaseUrl } from 'utils/apiBase'

/** The `errorKind`s the upload endpoint answers a refused file or ticket with (Squid's `PackageUpload*Exception.ErrorKind`). */
export const UPLOAD_SIZE_MISMATCH = 'UploadSizeMismatch'
export const UPLOAD_DIGEST_MISMATCH = 'UploadDigestMismatch'
export const UPLOAD_TICKET_EXPIRED = 'UploadTicketExpired'
export const UPLOAD_TICKET_USED = 'UploadTicketUsed'
export const UPLOAD_TICKET_INVALID = 'UploadTicketInvalid'

/** What a ticket says about the file it takes, read for display only: the server checks the signature and every value again. */
export interface PackageUploadTicketDetails {
  packageId: string
  /** Null when the package's version rule picks the version. */
  version: string | null
  sizeBytes: number
  /** Lower-case hex. */
  sha256: string
  expiresAt: Date
}

/** The stored version, as the upload endpoint answers it. */
export interface UploadedPackage {
  packageId: string
  version: string
  sizeBytes: number
  sha256: string
}

export interface PackageUploadResult {
  package: UploadedPackage
  deduplicated: boolean
}

/** A refusal from the upload endpoint: its HTTP status and the error envelope's message and kind. */
export class PackageUploadError extends Error {
  status: number
  errorKind: string | null

  constructor(message: string, status: number, errorKind: string | null) {
    super(message)
    this.name = 'PackageUploadError'
    this.status = status
    this.errorKind = errorKind
  }
}

/** The upload did not reach Squid (network, aborted). */
export class PackageUploadUnreachableError extends Error {
  constructor() {
    super('Squid could not be reached.')
    this.name = 'PackageUploadUnreachableError'
  }
}

function base64UrlDecode(segment: string): string {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(segment.length / 4) * 4, '=')
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))

  return new TextDecoder().decode(bytes)
}

/**
 * The file a ticket (`squ1.<base64url payload JSON>.<signature>`) is for, or null when it cannot be read. Nothing in it is secret; the
 * ticket itself is the credential, so it is only ever sent to the upload endpoint.
 */
export function readTicketDetails(ticket: string): PackageUploadTicketDetails | null {
  const segments = ticket.split('.')
  if (segments.length !== 3 || segments[0] !== 'squ1') return null

  try {
    const payload = JSON.parse(base64UrlDecode(segments[1]))
    if (typeof payload?.pkg !== 'string' || typeof payload?.size !== 'number' || typeof payload?.sha !== 'string' || typeof payload?.exp !== 'number') return null

    return { packageId: payload.pkg, version: typeof payload.ver === 'string' ? payload.ver : null, sizeBytes: payload.size, sha256: payload.sha.toLowerCase(), expiresAt: new Date(payload.exp * 1000) }
  } catch {
    return null
  }
}

export function packageUploadUrl(ticket: string): string {
  return `${resolveApiBaseUrl()}/v2/package-uploads/${encodeURIComponent(ticket)}`
}

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const body = JSON.parse(text)
    return body && typeof body === 'object' ? body : null
  } catch {
    return null
  }
}

function resultOf(xhr: XMLHttpRequest): PackageUploadResult {
  const data = (parseJson(xhr.responseText)?.data ?? {}) as { package?: UploadedPackage; deduplicated?: boolean }

  return { package: data.package as UploadedPackage, deduplicated: Boolean(data.deduplicated) }
}

function errorOf(xhr: XMLHttpRequest): PackageUploadError {
  const body = parseJson(xhr.responseText)
  const message = typeof body?.msg === 'string' && body.msg ? body.msg : `Squid refused the upload (HTTP ${xhr.status}).`

  return new PackageUploadError(message, xhr.status, typeof body?.errorKind === 'string' ? body.errorKind : null)
}

/**
 * Sends the file as the raw body of a POST to the ticket's upload URL, reporting progress (0–1). It goes straight through XMLHttpRequest,
 * not the app's API client: the ticket is the only credential, so no Authorization header, API key or cookie is sent with it, and the
 * ticket is never logged.
 */
export function uploadPackageFile(ticket: string, file: Blob, onProgress: (fraction: number) => void): Promise<PackageUploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()

    xhr.open('POST', packageUploadUrl(ticket))
    xhr.withCredentials = false
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total)
    }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve(resultOf(xhr)) : reject(errorOf(xhr)))
    xhr.onerror = () => reject(new PackageUploadUnreachableError())
    xhr.onabort = () => reject(new PackageUploadUnreachableError())
    xhr.send(file)
  })
}
