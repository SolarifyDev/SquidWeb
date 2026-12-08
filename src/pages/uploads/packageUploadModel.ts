import {
  PackageUploadError,
  PackageUploadUnreachableError,
  UPLOAD_DIGEST_MISMATCH,
  UPLOAD_SIGN_IN_REQUIRED,
  UPLOAD_SIZE_MISMATCH,
  UPLOAD_TICKET_EXPIRED,
  UPLOAD_TICKET_INVALID,
  UPLOAD_TICKET_USED,
  type PackageUploadTicketDetails,
} from 'pages/apis/packageUpload'
import { Sha256 } from './sha256'

/** Why the chosen file cannot be sent: it is not the file the ticket was issued for, or (a ticket that names none) it is empty or too large. */
export type FileMismatch = 'size' | 'digest' | 'empty' | 'tooLarge'

/** Why an upload failed, as the page tells it apart. */
export type PackageUploadFailure = 'sizeMismatch' | 'digestMismatch' | 'expired' | 'used' | 'invalid' | 'signIn' | 'tooLarge' | 'unreachable' | 'other'

/** How much of a file is read at a time while it is hashed. */
export const HASH_CHUNK_BYTES = 4 * 1024 * 1024

/**
 * The SHA-256 of the file as lower-case hex, read a chunk at a time (`Blob.slice`), so a file of up to 2 GiB never sits in memory whole;
 * `onProgress` gets the fraction hashed so far (0–1).
 */
export async function sha256Hex(file: Blob, onProgress?: (fraction: number) => void, chunkBytes: number = HASH_CHUNK_BYTES): Promise<string> {
  const hash = new Sha256()

  for (let offset = 0; offset < file.size; offset += chunkBytes) {
    const end = Math.min(offset + chunkBytes, file.size)
    hash.update(new Uint8Array(await file.slice(offset, end).arrayBuffer()))
    onProgress?.(end / file.size)
  }

  return hash.hex()
}

/** Whether the ticket names the exact file (curl mode, or page mode with size and SHA-256), rather than leaving it to the person. */
export function namesFile(details: PackageUploadTicketDetails): boolean {
  return details.sizeBytes != null && details.sha256 != null
}

/** The size is compared first, so a file of the wrong size is never read; null when the file is the one the ticket names. */
export async function checkFile(file: Blob, expected: PackageUploadTicketDetails, digest: (file: Blob) => Promise<string> = sha256Hex): Promise<FileMismatch | null> {
  if (file.size !== expected.sizeBytes) return 'size'

  return (await digest(file)) === expected.sha256 ? null : 'digest'
}

/** For a ticket that names no file: any file with content, up to the ticket's limit; checked before the file is read. */
export function checkFileWithinLimit(file: Blob, expected: PackageUploadTicketDetails): FileMismatch | null {
  if (file.size === 0) return 'empty'

  return expected.maxSizeBytes != null && file.size > expected.maxSizeBytes ? 'tooLarge' : null
}

export function fileMismatchMessage(mismatch: FileMismatch, expected: PackageUploadTicketDetails, file: Blob): string {
  if (mismatch === 'empty') return 'This file is empty. Choose the package file your AI tool asked for.'
  if (mismatch === 'tooLarge') return `This file is ${formatBytes(file.size)}, larger than the ${formatBytes(expected.maxSizeBytes ?? 0)} Squid accepts.`
  if (mismatch === 'size') return `This file is ${formatBytes(file.size)}, but the upload link is for a file of exactly ${formatBytes(expected.sizeBytes ?? 0)} (${(expected.sizeBytes ?? 0).toLocaleString('en-US')} bytes). Choose the file your AI tool built.`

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
    case UPLOAD_SIGN_IN_REQUIRED: return 'signIn'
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
    case 'signIn':
      return 'Squid stores a file with this link only for the person who asked for it, signed in. Sign in as that person, then open the link again.'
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
