// Pure helpers behind the Built-in Package Repository list, its detail page and the upload drop zone.

import type { BuiltInPackageDto } from 'pages/apis/builtInPackages'

/**
 * The total the pager works with. An older server sends no total and also ignores skip (both arrived together), so the
 * rows it sent are all there is: asking it for the next page would repeat this one.
 */
export function knownTotal(skip: number, count: number, total: number | null) {
  return total ?? skip + count
}

export function pageOfSkip(skip: number, pageSize: number) {
  return Math.floor(skip / pageSize) + 1
}

export function skipOfPage(page: number, pageSize: number) {
  return Math.max(0, (page - 1) * pageSize)
}

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

/** "Latest 2.1.0 · 3 versions"; an older server sends no highest version, so only the count is shown. */
export function packageSummary(pkg: Pick<BuiltInPackageDto, 'highestVersion' | 'versionCount'>) {
  const count = plural(pkg.versionCount ?? 0, 'version')

  return pkg.highestVersion ? `Latest ${pkg.highestVersion} · ${count}` : count
}

export type DropZoneState = 'idle' | 'dragging' | 'reading' | 'busy'

export function dropZoneState(dragging: boolean, reading: boolean, busy: boolean): DropZoneState {
  if (busy) return 'busy'
  if (reading) return 'reading'

  return dragging ? 'dragging' : 'idle'
}

const DROP_ZONE_TEXT: Record<DropZoneState, string> = {
  idle: 'Drag a .zip, .tar.gz or .tgz file, or a whole folder, here',
  dragging: 'Drop to add it',
  reading: 'Reading what was dropped…',
  busy: 'Wait for the current upload to finish',
}

export function dropZoneText(state: DropZoneState) {
  return DROP_ZONE_TEXT[state]
}

/** The waiting label of the upload button. */
export function uploadButtonLabel(phase: 'idle' | 'packing' | 'uploading') {
  if (phase === 'packing') return 'Packing…'

  return phase === 'uploading' ? 'Uploading…' : 'Upload'
}
