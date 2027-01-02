import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert } from 'antd'
import {
  BranchesOutlined,
  CheckCircleFilled,
  CloseCircleFilled,
  CodeOutlined,
  MinusCircleFilled,
} from '@ant-design/icons'
import { useSpace } from 'contexts/SpaceContext'
import { getRelease } from 'pages/apis/release'
import { getProjectTriggerHistory, type ProjectTriggerDetail, type ProjectTriggerRun, type ProjectTriggerScope } from 'pages/apis/projectTrigger'
import { SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'
import type { TriggerSectionExpansion } from './TriggerEditorForm'
import { triggerErrorMessage, TRIGGER_PAGE_SIZE } from './projectTriggerUi'
import { useProjectTriggerPermissions } from './useProjectTriggerPermissions'

const runOutcomes: Record<string, { label: string; icon: 'success' | 'danger' | 'neutral' }> = {
  Pending: { label: 'Pending', icon: 'neutral' },
  AwaitingDispatch: { label: 'Awaiting dispatch', icon: 'neutral' },
  Dispatched: { label: 'Dispatched', icon: 'neutral' },
  Skipped: { label: 'No action taken', icon: 'neutral' },
  Failed: { label: 'Failed', icon: 'danger' },
  ReleaseCreated: { label: 'Release created', icon: 'success' },
}

/** Octopus renders full, human-readable timestamps in trigger history. */
export function formatTriggerLongDate(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const parts = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('weekday')}, ${part('month')} ${part('day')}, ${part('year')} at ${part('hour')}:${part('minute')}:${part('second')} ${part('dayPeriod')}`
}

function OutcomeValue({ status }: { status: string }) {
  const outcome = runOutcomes[status]
  const icon = outcome?.icon ?? 'neutral'
  return (
    <span className="inline-flex items-center gap-1.5">
      {icon === 'success' && <CheckCircleFilled className="text-[15px] text-emerald-600" aria-hidden />}
      {icon === 'danger' && <CloseCircleFilled className="text-[15px] text-red-600" aria-hidden />}
      {icon === 'neutral' && <MinusCircleFilled className="text-[15px] text-[var(--sq-text-tertiary)]" aria-hidden />}
      <span>{outcome?.label ?? status}</span>
    </span>
  )
}

function CommitChips({ run }: { run: ProjectTriggerRun }) {
  if (!run.gitBranch && !run.gitCommit) return <span>—</span>
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-[var(--sq-bg-subtle)] px-2.5 py-0.5 font-mono text-[12px] text-[var(--sq-text-primary)]">
      {run.gitBranch && (
        <span className="inline-flex items-center gap-1">
          <BranchesOutlined aria-hidden />
          {run.gitBranch}
        </span>
      )}
      {run.gitCommit && (
        <span className="inline-flex items-center gap-1">
          <CodeOutlined aria-hidden />
          {run.gitCommit.slice(0, 7)}
        </span>
      )}
    </span>
  )
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[150px_1fr] gap-2 text-[13.5px] leading-6">
      <span className="text-[var(--sq-text-secondary)]">{label}</span>
      <span className="min-w-0 break-words text-[var(--sq-text-primary)]">{children}</span>
    </div>
  )
}

export default function GitRepositoryTriggerHistory({
  scope: { projectId, spaceId }, trigger, expansion,
}: { scope: ProjectTriggerScope; trigger: ProjectTriggerDetail; expansion?: TriggerSectionExpansion }) {
  const { projectName = '' } = useParams()
  const { space } = useSpace()
  const [runs, setRuns] = useState<ProjectTriggerRun[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const projectPath = `/${space.slug}/projects/${encodeURIComponent(projectName)}`
  const [reload, setReload] = useState(0)
  const [releaseReload, setReleaseReload] = useState(0)
  const { hasPermission } = useProjectTriggerPermissions(projectId)
  const canViewRelease = hasPermission('ReleaseView')
  const latestRun = runs[0]
  const noRuns = !loading && !error && !latestRun
  const latestReleaseId = !canViewRelease ? null
    : trigger.lastReleaseId !== undefined
      ? trigger.lastReleaseId
      : runs.find((run) => (
        run.actionType === 'CreateRelease' && run.status === 'ReleaseCreated' && run.releaseId != null
      ))?.releaseId ?? null
  const hasDetailReleaseFields = latestReleaseId != null && trigger.lastReleaseId === latestReleaseId
  const [release, setRelease] = useState<{ id: number; version: string; created: string } | null>(null)
  const [releaseError, setReleaseError] = useState('')
  const [openExecution, setOpenExecution] = useState(true)
  const [openRelease, setOpenRelease] = useState(true)
  const executionTitle = 'Last Trigger Execution'
  const releaseTitle = 'Last Release Created'
  const executionOpen = expansion?.isOpen(executionTitle) ?? openExecution
  const releaseOpen = expansion?.isOpen(releaseTitle) ?? openRelease

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setRuns([])
    getProjectTriggerHistory(
      { projectId, spaceId, triggerId: trigger.id, pageIndex: 1, pageSize: TRIGGER_PAGE_SIZE },
      { signal: controller.signal },
    ).then(({ items }) => {
      if (!controller.signal.aborted) setRuns(items)
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load trigger history.'))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [projectId, spaceId, trigger.id, trigger.revision, reload])

  useEffect(() => {
    if (hasDetailReleaseFields) {
      setRelease(latestReleaseId == null ? null : {
        id: latestReleaseId,
        version: trigger?.lastReleaseVersion ?? '',
        created: trigger?.lastReleaseCreatedAt ?? '',
      })
      setReleaseError('')
      return
    }
    if (latestReleaseId == null) {
      setRelease(null)
      setReleaseError('')
      return
    }
    const controller = new AbortController()
    setRelease(null)
    setReleaseError('')
    getRelease(latestReleaseId, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setRelease({ id: data.id, version: data.version, created: data.assembled })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setReleaseError(triggerErrorMessage(err, 'Failed to load the created release.'))
      })
    return () => controller.abort()
  }, [hasDetailReleaseFields, latestReleaseId, trigger?.lastReleaseVersion, trigger?.lastReleaseCreatedAt, releaseReload])

  return (
    <>
      <div className="flex min-h-[39px] items-center border-y border-[var(--sq-border-hairline)] bg-[#fbfaf8] px-6 py-2 text-[13px] font-semibold leading-5 text-[var(--sq-text-primary)]">
        History
      </div>
      <SettingsDetailPanel
        title={executionTitle}
        subtitle="See details about the most recent trigger execution."
        isOpen={executionOpen}
        onToggle={() => expansion ? expansion.toggle(executionTitle) : setOpenExecution((value) => !value)}
        hasBorder
      >
        <div className="max-w-[640px]" aria-hidden={!executionOpen} ref={(node) => { if (node) node.inert = !executionOpen }}>
          {(trigger.lastCheckedAt || trigger.lastOutcome || noRuns) && (
            <p className="m-0 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">
              {trigger.lastCheckedAt && <>Last checked {formatTriggerLongDate(trigger.lastCheckedAt)}</>}
              {trigger.lastOutcome && <span className="block">{trigger.lastOutcome}</span>}
              {!trigger.lastCheckedAt && !trigger.lastOutcome && 'No recorded checks yet.'}
              {noRuns && trigger.isAvailable && !trigger.isDisabled && trigger.nextDueAt && (
                <span className="block">Next check {formatTriggerLongDate(trigger.nextDueAt)}</span>
              )}
            </p>
          )}
          {error ? (
            <Alert
              type="error"
              showIcon
              message={error}
              action={<button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={() => setReload((value) => value + 1)}>Retry</button>}
            />
          ) : loading ? (
            <p className="m-0 text-[13.5px] text-[var(--sq-text-tertiary)]">Loading trigger history…</p>
          ) : latestRun && (
            <div className="flex flex-col gap-1">
              <DetailRow label="Outcome:"><OutcomeValue status={latestRun.status} /></DetailRow>
              <DetailRow label="Reason:">{latestRun.reason || '—'}</DetailRow>
              <DetailRow label="Last executed at:">{formatTriggerLongDate(latestRun.completedAt ?? latestRun.observedAt)}</DetailRow>
              <DetailRow label="Discovered commits:"><CommitChips run={latestRun} /></DetailRow>
            </div>
          )}
        </div>
      </SettingsDetailPanel>
      <SettingsDetailPanel
        title={releaseTitle}
        subtitle="See details about the most recent trigger execution that resulted in a new release."
        isOpen={releaseOpen}
        onToggle={() => expansion ? expansion.toggle(releaseTitle) : setOpenRelease((value) => !value)}
        hasBorder={false}
      >
        <div className="max-w-[640px]" aria-hidden={!releaseOpen} ref={(node) => { if (node) node.inert = !releaseOpen }}>
          {!canViewRelease ? (
            <p className="m-0 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">Viewing releases requires ReleaseView.</p>
          ) : latestReleaseId == null && loading ? (
            <p className="m-0 text-[13.5px] text-[var(--sq-text-tertiary)]">Loading release history…</p>
          ) : latestReleaseId == null && error ? (
            <p className="m-0 text-[13.5px] text-[var(--sq-text-tertiary)]">Release history unavailable.</p>
          ) : latestReleaseId == null ? (
            <p className="m-0 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">
              No release found in recent runs.
            </p>
          ) : releaseError ? (
            <Alert
              type="error"
              showIcon
              message={releaseError}
              action={<button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={() => setReleaseReload((value) => value + 1)}>Retry</button>}
            />
          ) : !release ? (
            <p className="m-0 text-[13.5px] text-[var(--sq-text-tertiary)]">Loading the created release…</p>
          ) : (
            <Link
              to={`${projectPath}/releases/by-id/${release.id}`}
              className="text-[13.5px] text-[var(--sq-accent-text)] hover:underline"
            >
              Release {release.version || `#${release.id}`} on {formatTriggerLongDate(release.created)}
            </Link>
          )}
        </div>
      </SettingsDetailPanel>
    </>
  )
}
