import { Popover } from 'antd'
import { Link } from 'react-router-dom'
import type { BuiltInPackageVersionDto, PackageVersionUsage } from 'pages/apis/builtInPackages'

const OUT_OF_SIGHT = 'something you cannot see'

/** How many releases use the version; null when an older server does not say. */
export function usageCount(version: BuiltInPackageVersionDto) {
  if (typeof version.usedByReleaseCount === 'number') return version.usedByReleaseCount

  return version.usedBy ? version.usedBy.length : null
}

export function releasePath(spaceSlug: string, usage: PackageVersionUsage) {
  return `/${spaceSlug}/projects/${encodeURIComponent(usage.projectName)}/releases/${encodeURIComponent(usage.releaseVersion)}?releaseId=${usage.releaseId}`
}

export function describeUsage(usage: PackageVersionUsage) {
  return `${usage.projectName} ${usage.releaseVersion}`
}

function moreCount(version: BuiltInPackageVersionDto) {
  return Math.max(0, (usageCount(version) ?? 0) - (version.usedBy?.length ?? 0))
}

/** Why a version cannot be deleted, naming the releases; null when it can. */
export function inUseReason(version: BuiltInPackageVersionDto) {
  const count = usageCount(version)
  if (!count) return version.isUsedOutOfSight ? `Used by ${OUT_OF_SIGHT}, so it cannot be deleted.` : null

  const names = (version.usedBy ?? []).map(describeUsage).join(', ')
  const more = moreCount(version)

  return `Used by ${names}${more > 0 ? ` and ${more} more` : ''}${version.isUsedOutOfSight ? `, and by ${OUT_OF_SIGHT}` : ''}. Delete the release${count === 1 ? '' : 's'} first.`
}

export function UsedBy({ spaceSlug, version }: { spaceSlug: string; version: BuiltInPackageVersionDto }) {
  const count = usageCount(version)

  if (count == null) return <span className="text-gray-400">—</span>
  if (count === 0) return <span className="text-gray-400">{version.isUsedOutOfSight ? 'In use' : 'Not used'}</span>

  const more = moreCount(version)
  const content = (
    <ul data-testid="used-by-list" className="m-0 list-none space-y-1 p-0 text-sm" onClick={(event) => event.stopPropagation()}>
      {(version.usedBy ?? []).map((usage) => (
        <li key={usage.releaseId}>
          <Link to={releasePath(spaceSlug, usage)} className="text-squid-blue hover:underline">{describeUsage(usage)}</Link>
        </li>
      ))}
      {more > 0 && <li className="text-gray-500">and {more} more</li>}
      {version.isUsedOutOfSight && <li className="text-gray-500">and {OUT_OF_SIGHT}</li>}
    </ul>
  )

  return (
    <Popover content={content} trigger={['hover', 'click']} title="Used by">
      <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-squid-blue hover:underline" onClick={(event) => event.stopPropagation()}>
        {count} {count === 1 ? 'release' : 'releases'}
      </button>
    </Popover>
  )
}
