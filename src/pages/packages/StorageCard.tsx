import { useEffect, useState } from 'react'
import { WarningOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { getBuiltInFeedSummary, type BuiltInFeedSummary } from 'pages/apis/builtInPackages'
import { formatBytes } from './packageUi'

function usable(summary: BuiltInFeedSummary | null | undefined): summary is BuiltInFeedSummary {
  return summary != null && typeof summary.packageCount === 'number' && typeof summary.versionCount === 'number'
}

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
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

  const warnings = summary.storeWarnings ?? []

  return (
    <section data-testid="storage-card" className="rounded-xl border border-slate-200/70 bg-white p-5 shadow-card">
      <h2 className="mb-2 mt-0 text-base font-semibold text-slate-900">Storage</h2>
      {summary.storeName && <div className="text-sm font-medium text-slate-800">{summary.storeName}</div>}
      {summary.storeLocation && <div data-testid="storage-location" className="mt-1 break-all font-mono text-xs text-slate-600">{summary.storeLocation}</div>}
      <div className="mt-2 text-sm text-slate-700">
        {plural(summary.packageCount, 'package')}, {plural(summary.versionCount, 'version')}
        {typeof summary.totalSizeBytes === 'number' && <>, {formatBytes(summary.totalSizeBytes)} in total</>}
      </div>
      {warnings.length > 0 && (
        <div data-testid="storage-warnings" className="mt-3 space-y-2">
          {warnings.map((warning) => (
            <div key={warning} className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <WarningOutlined className="mt-0.5" />
              <span className="min-w-0 break-all">{warning}</span>
            </div>
          ))}
        </div>
      )}
      {canManage && (
        <div className="mt-3">
          <Link to={`/${spaceSlug}/settings/package-storage`} className="text-sm text-squid-blue hover:underline">Manage storage</Link>
        </div>
      )}
    </section>
  )
}
