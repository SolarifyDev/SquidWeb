import type { PackageRetention, RetentionPreview } from 'pages/apis/builtInPackages'
import { formatBytes, formatDate } from './packageUi'

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

export function describeRetention(retention: PackageRetention) {
  if (retention.keepForever) return 'Every package version is kept forever.'

  return `Versions published more than ${plural(retention.days, 'day')} ago that no release uses are deleted.`
}

export function describeLastRun(retention: PackageRetention) {
  if (!retention.lastRunDate) return 'Retention has not run yet.'

  const deleted = retention.lastRunDeletedCount ?? 0

  return `Last run ${formatDate(retention.lastRunDate)}: ${deleted === 0 ? 'nothing was deleted' : `deleted ${plural(deleted, 'version')}`}.`
}

export function describePreview(preview: RetentionPreview) {
  if (preview.versionCount === 0) return 'Nothing would be deleted now.'

  return `Would delete ${plural(preview.versionCount, 'version')} of ${plural(preview.packageCount, 'package')} (${formatBytes(preview.sizeBytes)}) now.`
}

/** A whole number of days the server accepts. */
export function isValidRetentionDays(value: number | null | undefined, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}
