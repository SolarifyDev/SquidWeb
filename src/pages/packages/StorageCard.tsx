import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { getBuiltInFeedSummary, type BuiltInFeedSummary } from 'pages/apis/builtInPackages'
import { formatBytes } from './packageUi'
import { AmberCallout, CopyablePath, RepositoryCard } from './RepositoryCard'

function usable(summary: BuiltInFeedSummary | null | undefined): summary is BuiltInFeedSummary {
  return summary != null && typeof summary.packageCount === 'number' && typeof summary.versionCount === 'number'
}

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function describeContents(summary: BuiltInFeedSummary) {
  const size = typeof summary.totalSizeBytes === 'number' ? `, ${formatBytes(summary.totalSizeBytes)} in total` : ''

  return `${plural(summary.packageCount, 'package')}, ${plural(summary.versionCount, 'version')}${size}`
}

function StorageWarnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null

  return (
    <div data-testid="storage-warnings" className="mt-3 space-y-2">
      {warnings.map((warning) => <AmberCallout key={warning}>{warning}</AmberCallout>)}
    </div>
  )
}

/** Where the built-in repository keeps its packages, and how much it holds. Renders nothing on a server that has no summary endpoint. */
export function StorageCard({ spaceSlug, canManage, refreshKey }: { spaceSlug: string; canManage: boolean; refreshKey: number }) {
  const [summary, setSummary] = useState<BuiltInFeedSummary | null>(null)

  useEffect(() => {
    let cancelled = false

    getBuiltInFeedSummary()
      .then((data) => !cancelled && setSummary(usable(data) ? data : null))
      .catch(() => !cancelled && setSummary(null))

    return () => {
      cancelled = true
    }
  }, [refreshKey])

  if (!summary) return null

  const manage = canManage ? <Link to={`/${spaceSlug}/settings/package-storage`} className="sq-btn sq-btn-quiet sq-btn-sm">Manage storage</Link> : null

  return (
    <RepositoryCard testId="storage-card" title="Storage" action={manage}>
      {summary.storeName && <div className="text-[13.5px] font-medium text-slate-800">{summary.storeName}</div>}
      {summary.storeLocation && <CopyablePath value={summary.storeLocation} testId="storage-location" />}
      <p className="m-0 mt-2 text-[13px] text-slate-600">{describeContents(summary)}</p>
      <StorageWarnings warnings={summary.storeWarnings ?? []} />
    </RepositoryCard>
  )
}
