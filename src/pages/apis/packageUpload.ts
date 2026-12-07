import { resolveApiBaseUrl } from 'utils/apiBase'

/** The `errorKind`s the upload endpoint answers a refused file or ticket with (Squid's `PackageUpload*Exception.ErrorKind`). */
export const UPLOAD_SIZE_MISMATCH = 'UploadSizeMismatch'
export const UPLOAD_DIGEST_MISMATCH = 'UploadDigestMismatch'
export const UPLOAD_TICKET_EXPIRED = 'UploadTicketExpired'
export const UPLOAD_TICKET_USED = 'UploadTicketUsed'
export const UPLOAD_TICKET_INVALID = 'UploadTicketInvalid'
export const UPLOAD_SIGN_IN_REQUIRED = 'UploadSignInRequired'

/**
 * The headers a page-mode upload declares the file in (Squid's `PackageUploadHeaders`): its size in bytes and its SHA-256 as hex. The server
 * checks the bytes it receives against them.
 */
export const DECLARED_SIZE_HEADER = 'X-Squid-File-Size'
export const DECLARED_SHA256_HEADER = 'X-Squid-File-Sha256'

/**
 * What a ticket says about the file it takes, read for display only: the server checks the signature and every value again. A page-mode
 * ticket for an AI tool without a shell names no file (size and SHA-256 null): the page measures the file the person chooses instead, up to
 * `maxSizeBytes`.
 */
export interface PackageUploadTicketDetails {
  /** The user the ticket was issued to: a ticket that names no file uploads only from their signed-in session. */
  ownerUserId: number | null
  packageId: string
  /** Null when the package's version rule picks the version. */
  version: string | null
  /** Null when the ticket names no file. */
  sizeBytes: number | null
  /** Lower-case hex; null when the ticket names no file. */
  sha256: string | null
  /** The largest file a ticket that names none takes; null for one that names its file. */
  maxSizeBytes: number | null
  expiresAt: Date
}

/**
 * What the page sends with a ticket that names no file: the file's size and SHA-256 as it measured them, and the signed-in person's own token.
 * Such a ticket binds no digest and its link passed through an AI tool, so Squid stores the file only for the session of the person it was
 * issued to.
 */
export interface DeclaredFile {
  sizeBytes: number
  sha256: string
  sessionToken: string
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
    if (typeof payload?.pkg !== 'string' || typeof payload?.exp !== 'number') return null

    const common = { ownerUserId: typeof payload.sub === 'number' ? payload.sub : null, packageId: payload.pkg, version: typeof payload.ver === 'string' ? payload.ver : null, expiresAt: new Date(payload.exp * 1000) }

    if (typeof payload.size === 'number' && typeof payload.sha === 'string') return { ...common, sizeBytes: payload.size, sha256: payload.sha.toLowerCase(), maxSizeBytes: null }

    // A page-mode ticket that names no file: its mode and the largest file it takes instead.
    if (payload.mode === 'Page' && payload.sha == null && typeof payload.max === 'number') return { ...common, sizeBytes: null, sha256: null, maxSizeBytes: payload.max }

    return null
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
 * not the app's API client, and the ticket is never logged. For a ticket that names its file the ticket is the only credential: no
 * Authorization header, API key or cookie is sent. For one that names none, `declared` carries the file's size and SHA-256 as the page
 * measured them and the signed-in person's own token, sent as a bearer token (never a cookie or API key).
 */
export function uploadPackageFile(ticket: string, file: Blob, onProgress: (fraction: number) => void, declared?: DeclaredFile): Promise<PackageUploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()

    xhr.open('POST', packageUploadUrl(ticket))
    xhr.withCredentials = false
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    if (declared) {
      xhr.setRequestHeader(DECLARED_SIZE_HEADER, String(declared.sizeBytes))
      xhr.setRequestHeader(DECLARED_SHA256_HEADER, declared.sha256)
      xhr.setRequestHeader('Authorization', `Bearer ${declared.sessionToken}`)
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total)
    }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve(resultOf(xhr)) : reject(errorOf(xhr)))
    xhr.onerror = () => reject(new PackageUploadUnreachableError())
    xhr.onabort = () => reject(new PackageUploadUnreachableError())
    xhr.send(file)
  })
}
