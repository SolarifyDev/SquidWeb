import {
  PackageUploadError,
  PackageUploadUnreachableError,
  UPLOAD_DIGEST_MISMATCH,
  UPLOAD_SIZE_MISMATCH,
  UPLOAD_TICKET_EXPIRED,
  UPLOAD_TICKET_INVALID,
  UPLOAD_TICKET_USED,
  type PackageUploadTicketDetails,
} from 'pages/apis/packageUpload'

/** Why the chosen file cannot be sent: it is not the file the ticket was issued for. */
export type FileMismatch = 'size' | 'digest'

/** Why an upload failed, as the page tells it apart. */
export type PackageUploadFailure = 'sizeMismatch' | 'digestMismatch' | 'expired' | 'used' | 'invalid' | 'tooLarge' | 'unreachable' | 'other'

/** The SHA-256 of the file as lower-case hex (Web Crypto). */
export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())

  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** The size is compared first, so a file of the wrong size is never read; null when the file is the one the ticket names. */
export async function checkFile(file: Blob, expected: PackageUploadTicketDetails, digest: (file: Blob) => Promise<string> = sha256Hex): Promise<FileMismatch | null> {
  if (file.size !== expected.sizeBytes) return 'size'

  return (await digest(file)) === expected.sha256 ? null : 'digest'
}

export function fileMismatchMessage(mismatch: FileMismatch, expected: PackageUploadTicketDetails, file: Blob): string {
  if (mismatch === 'size') return `This file is ${formatBytes(file.size)}, but the upload link is for a file of exactly ${formatBytes(expected.sizeBytes)} (${expected.sizeBytes.toLocaleString('en-US')} bytes). Choose the file your AI tool built.`

  return 'This file has the right size but different content (its SHA-256 does not match). Choose the file your AI tool built, or ask it for a new upload link if the file changed.'
}

export function classifyUploadFailure(error: unknown): PackageUploadFailure {
  if (error instanceof PackageUploadUnreachableError) return 'unreachable'
  if (!(error instanceof PackageUploadError)) return 'other'

  switch (error.errorKind) {
    case UPLOAD_SIZE_MISMATCH: return 'sizeMismatch'
    case UPLOAD_DIGEST_MISMATCH: return 'digestMismatch'
    case UPLOAD_TICKET_EXPIRED: return 'expired'
    case UPLOAD_TICKET_USED: return 'used'
    case UPLOAD_TICKET_INVALID: return 'invalid'
  }

  if (error.status === 410) return 'expired'
  if (error.status === 409) return 'used'
  if (error.status === 401 || error.status === 403) return 'invalid'
  if (error.status === 413) return 'tooLarge'

  return 'other'
}

/** The sentence a failure is shown with; the server's own message for anything the page does not name. */
export function uploadFailureMessage(failure: PackageUploadFailure, error: unknown): string {
  switch (failure) {
    case 'sizeMismatch':
      return 'Squid refused the file: its size is not the size the upload link was issued for. Choose the file your AI tool built.'
    case 'digestMismatch':
      return 'Squid refused the file: its content (SHA-256) is not what the upload link was issued for. Choose the file your AI tool built, or ask it for a new upload link.'
    case 'expired':
      return 'This upload link has expired. Ask your AI tool for a new one.'
    case 'used':
      return 'This upload link was already used. Return to your AI tool; if it still needs the file, ask it for a new link.'
    case 'invalid':
      return 'This upload link is not valid (it may be incomplete, or the person who asked for it can no longer upload). Ask your AI tool for a new one.'
    case 'tooLarge':
      return 'The file is larger than the built-in feed accepts.'
    case 'unreachable':
      return 'Squid could not be reached. Check your connection and try again.'
    default:
      return error instanceof Error && error.message ? error.message : 'Something went wrong. Try again.'
  }
}

/** Whether the person can try again with this link: only after a file it refused, not once the link itself is spent. */
export function canRetry(failure: PackageUploadFailure): boolean {
  return failure === 'sizeMismatch' || failure === 'digestMismatch' || failure === 'unreachable' || failure === 'other'
}

const UNITS = ['B', 'KB', 'MB', 'GB']

/** `512 B`, `1.5 KB`, `20.0 MB`. */
export function formatBytes(bytes: number): string {
  let value = bytes
  let unit = 0

  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit += 1
  }

  return unit === 0 ? `${value} B` : `${value.toFixed(1)} ${UNITS[unit]}`
}
