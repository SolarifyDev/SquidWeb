import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Input, Table, Tag } from 'antd'
import { ExportOutlined, NodeIndexOutlined, SearchOutlined } from '@ant-design/icons'
import { StatusChip } from 'components/listPage/ListPage'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { useSpace } from 'contexts/SpaceContext'
import { getLifecycles } from 'pages/apis/lifecycle'
import type { ProjectTriggerDetail, ProjectTriggerRun } from 'pages/apis/projectTrigger'
import { SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'
import { formatTriggerDate, triggerRunStates } from './projectTriggerUi'
import { useProjectTriggerPermissions } from './useProjectTriggerPermissions'
import {
  externalFeedKindLabel,
  filterExternalFeedSourceRows,
  type ExternalFeedSourceRow,
} from './externalFeedTriggerModel'

/**
 * The Collapsible settings section header used by the trigger pages. Shared so the detail page and the
 * editor keep the same grouped layout.
 */
export function TriggerGroupHeader({ title }: { title: string }) {
  return (
    <div className="flex min-h-[39px] items-center border-b border-[var(--sq-border-hairline)] bg-[#fbfaf8] px-6 py-2">
      <h2 className="m-0 text-[13px] font-semibold leading-5 text-[var(--sq-text-primary)]">{title}</h2>
    </div>
  )
}

/**
 * Loads the phases of the lifecycle a channel adopts (or the project lifecycle when the channel has none).
 * Both the read-only detail page and the editor show the same preview, so they share the request too.
 */
export function useExternalFeedLifecycle(lifecycleId: number | null) {
  const [phases, setPhases] = useState<{ id: number; name: string }[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setPhases(null)
    setFailed(false)
    if (lifecycleId == null) return
    const controller = new AbortController()
    getLifecycles({ pageSize: 1000 }, { signal: controller.signal })
      .then(({ lifecycles }) => {
        if (controller.signal.aborted) return
        const lifecycle = lifecycles.find((item) => item.id === lifecycleId)
        setPhases((lifecycle?.phases ?? []).slice().sort((left, right) => left.sortOrder - right.sortOrder))
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setFailed(true)
        setPhases([])
      })
    return () => controller.abort()
  }, [lifecycleId])

  return { phases, failed }
}

/** The Octopus-style lifecycle timeline shown in the Channel section of both trigger pages. */
export function ExternalFeedLifecyclePreview({
  lifecycleId,
  phases,
  failed,
}: {
  lifecycleId: number | null
  phases: { id: number; name: string }[] | null
  failed: boolean
}) {
  const { space } = useSpace()

  return (
    <div className="rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-4">
      <div className="text-sm font-semibold text-[var(--sq-text-primary)]">Lifecycle preview</div>
      <div className="mt-1 text-sm text-[var(--sq-text-secondary)]">Here&apos;s how releases created by this trigger will be deployed:</div>
      {lifecycleId == null ? (
        <p className="mb-0 mt-3 text-[13px] text-[var(--sq-text-tertiary)]">This channel uses the project lifecycle.</p>
      ) : failed ? (
        <p className="mb-0 mt-3 text-[13px] text-[var(--sq-text-tertiary)]">Lifecycle preview is unavailable.</p>
      ) : phases == null ? (
        <p className="mb-0 mt-3 text-[13px] text-[var(--sq-text-tertiary)]">Loading lifecycle…</p>
      ) : phases.length === 0 ? (
        <p className="mb-0 mt-3 text-[13px] text-[var(--sq-text-tertiary)]">This lifecycle has no phases yet.</p>
      ) : (
        <ol className="m-0 mt-3 list-none p-0">
          {phases.map((phase, index) => (
            <li
              key={phase.id}
              className="relative flex items-center gap-3 py-1 text-[12px] font-semibold uppercase tracking-wide text-[var(--sq-text-secondary)]"
            >
              {index < phases.length - 1 && (
                <span className="absolute left-[5px] top-[16px] h-[16px] w-px bg-[var(--sq-border-control)]" aria-hidden />
              )}
              <span className="h-[11px] w-[11px] shrink-0 bg-slate-400" aria-hidden />
              <span>{phase.name}</span>
            </li>
          ))}
        </ol>
      )}
      <Link
        to={`/${space.slug}/lifecycles`}
        className="mt-3 inline-flex items-center gap-1 text-sm text-[var(--sq-accent-text)] hover:underline"
      >
        Edit lifecycle <ExportOutlined className="text-[11px]" aria-hidden />
      </Link>
    </div>
  )
}

export interface ExternalFeedSourcesPickerProps {
  /** Every package reference bound to the channel, including stored ones the process no longer offers. */
  rows: ExternalFeedSourceRow[]
  selectedKeys: string[]
  onSelectedKeysChange: (keys: string[]) => void
  /** Read-only viewers cannot change the selection, but still see what is watched. */
  selectionDisabled?: boolean
  loading?: boolean
  /** Shown when the channel offers no package references at all. */
  emptyText: ReactNode
  loadingText: string
  noMatchText: string
  searchPlaceholder?: string
  scroll?: { x?: number | 'max-content'; y?: number }
  sourceError?: string
  referenceError?: string | null
  onReloadReferences?: () => void
  feedError?: string | null
  onReloadFeeds?: () => void
  unmatchedWarning?: string
  /** Explains that the stored legacy single-package configuration is converted on save. */
  legacyNote?: string
}

/**
 * The shared "Trigger sources" picker: search, package/step table, selection, and the feed/reference
 * diagnostics that used to be duplicated between the editor and the read-only detail page.
 */
export function ExternalFeedSourcesPicker({
  rows,
  selectedKeys,
  onSelectedKeysChange,
  selectionDisabled = false,
  loading = false,
  emptyText,
  loadingText,
  noMatchText,
  searchPlaceholder = 'Search by step or package name',
  scroll,
  sourceError,
  referenceError,
  onReloadReferences,
  feedError,
  onReloadFeeds,
  unmatchedWarning,
  legacyNote,
}: ExternalFeedSourcesPickerProps) {
  const [query, setQuery] = useState('')
  const visibleRows = useMemo(() => filterExternalFeedSourceRows(rows, query), [rows, query])
  const tableEmpty = loading ? loadingText : rows.length === 0 ? emptyText : noMatchText

  return (
    <div className="space-y-3">
      <Input
        allowClear
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={searchPlaceholder}
        prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
      />
      {referenceError && (
        <Alert
          type="error"
          showIcon
          message={referenceError}
          action={onReloadReferences && <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={onReloadReferences}>Retry</button>}
        />
      )}
      {feedError && (
        <Alert
          type="error"
          showIcon
          message={feedError}
          description="Package references cannot be classified without feed metadata."
          action={onReloadFeeds && <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={onReloadFeeds}>Retry</button>}
        />
      )}
      <Table<ExternalFeedSourceRow>
        rowKey="key"
        size="small"
        pagination={false}
        scroll={scroll}
        dataSource={visibleRows}
        loading={loading}
        locale={{ emptyText: tableEmpty }}
        rowSelection={{
          preserveSelectedRowKeys: true,
          selectedRowKeys: selectedKeys,
          onChange: (keys) => onSelectedKeysChange(keys.map(String)),
          getCheckboxProps: (row) => ({
            // An unselectable row cannot be selected, but a stored key stays removable so the user can clear it and save.
            disabled: selectionDisabled || (!row.selectable && !selectedKeys.includes(row.key)),
            'aria-label': `Select ${row.packageLabel} in ${row.actionName}`,
          }),
        }}
        columns={[
          {
            title: 'Package',
            dataIndex: 'packageLabel',
            render: (_value: string, row: ExternalFeedSourceRow) => (
              <div>
                <div className="font-medium text-[var(--sq-text-primary)]">{row.packageLabel}</div>
                {row.note ? (
                  <div className="text-xs text-[var(--sq-warning)]">{row.note}</div>
                ) : row.feedName || row.kind ? (
                  <div className="text-xs text-[var(--sq-text-tertiary)]">
                    {[row.feedName, row.kind ? externalFeedKindLabel(row.kind) : null].filter(Boolean).join(' · ')}
                  </div>
                ) : null}
              </div>
            ),
          },
          {
            title: 'Step',
            dataIndex: 'actionName',
            render: (value: string) => (
              <span className="inline-flex items-center gap-2">
                <NodeIndexOutlined className="text-[var(--sq-accent-text)]" aria-hidden />
                {value || '—'}
              </span>
            ),
          },
        ]}
      />
      {sourceError && <Alert type="error" showIcon message={sourceError} />}
      {unmatchedWarning && <Alert type="warning" showIcon message={unmatchedWarning} />}
      {legacyNote && <Alert type="info" showIcon message={legacyNote} />}
      <p className="m-0 text-xs text-[var(--sq-text-tertiary)]">
        New versions of any of the container images or Helm Charts you select will trigger release creation.
      </p>
    </div>
  )
}

export interface CreateReleaseTriggerHistoryProps {
  trigger: ProjectTriggerDetail
  runs: ProjectTriggerRun[]
  loading: boolean
  error: string
  retry: () => void
  projectPath: string
  /** Lets the host page drive the section state (for Expand all / Collapse all). */
  openPanel?: (key: 'lastExecution' | 'lastRelease') => boolean
  onTogglePanel?: (key: 'lastExecution' | 'lastRelease') => void
}

type HistoryPanelKey = 'lastExecution' | 'lastRelease'

/**
 * The two read-only history sections shared by every Create Release trigger detail view (External Feed
 * today, Git triggers with SquidWeb#135). Only the trigger summary filters out deleted or inaccessible
 * releases, so run history is used for execution details only.
 */
export function CreateReleaseTriggerHistory({
  trigger,
  runs,
  loading,
  error,
  retry,
  projectPath,
  openPanel,
  onTogglePanel,
}: CreateReleaseTriggerHistoryProps) {
  const [expanded, setExpanded] = useState<Partial<Record<HistoryPanelKey, boolean>>>({})
  const { hasPermission } = useProjectTriggerPermissions(trigger.projectId)
  const canViewRelease = hasPermission('ReleaseView')
  const orderedRuns = useMemo(
    () => runs.slice().sort((left, right) => right.observedAt.localeCompare(left.observedAt)),
    [runs],
  )
  const latestRun = orderedRuns[0]
  const { lastReleaseId, lastReleaseVersion, lastReleaseCreatedAt: lastReleaseAt } = trigger
  const latestOutcome = latestRun ? triggerRunStates[latestRun.status]?.label ?? latestRun.status : '—'
  const checkSummary = trigger.lastCheckedAt
    ? `Last checked ${formatTriggerDate(trigger.lastCheckedAt)}${trigger.lastOutcome ? ' · ' + trigger.lastOutcome : ''}`
    : 'This trigger has not been checked yet.'
  const historyStatus = loading ? 'Loading history…' : error ? 'History unavailable' : null
  const executionSummary = historyStatus ?? (latestRun
    ? `${latestOutcome} · ${formatTriggerDate(latestRun.observedAt)}`
    : checkSummary)
  const releaseSummary = !canViewRelease
    ? 'Viewing releases requires ReleaseView.'
    : lastReleaseId != null
      ? `Release ${lastReleaseVersion ?? `#${lastReleaseId}`} on ${formatTriggerDate(lastReleaseAt)}`
      : historyStatus ?? "This trigger hasn't created a release yet."

  const isOpen = (key: HistoryPanelKey) => (openPanel ? openPanel(key) : !!expanded[key])
  const toggle = (key: HistoryPanelKey) => {
    if (onTogglePanel) {
      onTogglePanel(key)
      return
    }
    setExpanded((current) => ({ ...current, [key]: !current[key] }))
  }

  return (
    <>
      <TriggerGroupHeader title="History" />
      {error && (
        <div className="px-6 pt-4">
          <Alert
            type="error"
            showIcon
            message={error}
            action={<button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={retry}>Retry</button>}
          />
        </div>
      )}

      <SettingsDetailPanel
        title="Last Trigger Execution"
        subtitle={isOpen('lastExecution') ? 'See details about the most recent trigger execution.' : executionSummary}
        isOpen={isOpen('lastExecution')}
        onToggle={() => toggle('lastExecution')}
      >
        {error ? (
          <p>{checkSummary}</p>
        ) : loading ? (
          <CalmLoadingPlaceholder rows={2} minHeight={80} label="Loading trigger history" />
        ) : !latestRun ? (
          <p className="m-0 text-[13.5px] text-[var(--sq-text-secondary)]">
            {checkSummary}
            {!trigger.isDisabled && trigger.isAvailable && trigger.nextDueAt && (
              <span className="block">Next check {formatTriggerDate(trigger.nextDueAt)}</span>
            )}
          </p>
        ) : (
          <dl className="m-0 grid grid-cols-[160px_minmax(0,1fr)] gap-x-4 gap-y-2">
            {trigger.lastCheckedAt && <div className="col-span-2 text-[var(--sq-text-secondary)]">{checkSummary}</div>}
            <dt className="text-[13px] text-[var(--sq-text-tertiary)]">Outcome:</dt>
            <dd className="m-0 min-w-0 text-[13.5px] text-[var(--sq-text-secondary)]">
              <StatusChip tone={triggerRunStates[latestRun.status]?.tone ?? 'neutral'}>{latestOutcome}</StatusChip>
            </dd>
            <dt className="text-[13px] text-[var(--sq-text-tertiary)]">Reason:</dt>
            <dd className="m-0 min-w-0 text-[13.5px] text-[var(--sq-text-secondary)]">{latestRun.reason ?? '—'}</dd>
            <dt className="text-[13px] text-[var(--sq-text-tertiary)]">Last executed at:</dt>
            <dd className="m-0 min-w-0 text-[13.5px] text-[var(--sq-text-secondary)]">{formatTriggerDate(latestRun.observedAt)}</dd>
            <dt className="text-[13px] text-[var(--sq-text-tertiary)]">Discovered packages:</dt>
            <dd className="m-0 min-w-0 text-[13.5px] text-[var(--sq-text-secondary)]">
              {latestRun.discoveredPackages?.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {latestRun.discoveredPackages.map((pkg, index) => (
                    <Tag
                      key={`${pkg.feedId ?? 'feed'}:${pkg.packageReferenceName ?? pkg.actionName ?? 'package'}:${pkg.version ?? ''}:${index}`}
                      className="m-0"
                    >
                      {pkg.packageId ?? pkg.packageReferenceName ?? pkg.actionName ?? 'package'}: {pkg.version ?? '—'}
                    </Tag>
                  ))}
                </div>
              ) : '—'}
            </dd>
          </dl>
        )}
      </SettingsDetailPanel>

      <SettingsDetailPanel
        title="Last Release Created"
        subtitle={isOpen('lastRelease') ? 'See details about the most recent trigger execution that resulted in a new release.' : releaseSummary}
        isOpen={isOpen('lastRelease')}
        onToggle={() => toggle('lastRelease')}
        hasBorder={false}
      >
        {!canViewRelease || lastReleaseId == null ? (
          <p className="m-0 text-[13.5px] text-[var(--sq-text-secondary)]">{releaseSummary}</p>
        ) : (
          <p className="m-0 text-[13.5px] text-[var(--sq-text-secondary)]">
            <Link
              className="text-[var(--sq-accent-text)] hover:underline"
              to={`${projectPath}/releases/by-id/${lastReleaseId}`}
            >
              Release {lastReleaseVersion ?? `#${lastReleaseId}`}
            </Link>
            {' '}on {formatTriggerDate(lastReleaseAt)}
          </p>
        )}
      </SettingsDetailPanel>
    </>
  )
}
