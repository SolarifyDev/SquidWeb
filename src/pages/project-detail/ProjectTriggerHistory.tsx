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
import {
  getProjectTriggerHistory,
  type ProjectTriggerDetail,
  type ProjectTriggerKey,
  type ProjectTriggerPage,
  type ProjectTriggerRun,
} from 'pages/apis/projectTrigger'
import { SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'
import { triggerErrorMessage, TRIGGER_PAGE_SIZE } from './projectTriggerUi'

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
    <div className="grid grid-cols-[130px_1fr] gap-2 text-[13.5px] leading-6">
      <span className="text-[var(--sq-text-secondary)]">{label}</span>
      <span className="min-w-0 break-words text-[var(--sq-text-primary)]">{children}</span>
    </div>
  )
}

export default function ProjectTriggerHistory({
  projectId, spaceId, triggerId, trigger,
}: ProjectTriggerKey & { trigger?: ProjectTriggerDetail | null }) {
  const { projectName = '' } = useParams()
  const { space } = useSpace()
  const [result, setResult] = useState<ProjectTriggerPage<ProjectTriggerRun>>({ totalCount: 0, items: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const projectPath = `/${space.slug}/projects/${encodeURIComponent(projectName)}`
  /** Octopus reports the newest evaluation first, so the first row is "the last time the trigger was evaluated". */
  const latestRun = result.items[0]
  /** 3.4.2 DetailDto returns lastRelease* directly, so a release older than the first history page is still found. */
  const hasDetailReleaseFields = trigger != null && 'lastReleaseId' in trigger
  const latestReleaseId = hasDetailReleaseFields
    ? trigger?.lastReleaseId ?? null
    : result.items.find((run) => run.releaseId != null)?.releaseId ?? null
  const [release, setRelease] = useState<{ id: number; version: string; created: string } | null>(null)
  const [releaseError, setReleaseError] = useState('')
  const [openExecution, setOpenExecution] = useState(true)
  const [openRelease, setOpenRelease] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    getProjectTriggerHistory({ projectId, spaceId, triggerId, pageIndex: 1, pageSize: TRIGGER_PAGE_SIZE }, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load trigger history.'))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [projectId, spaceId, triggerId])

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
    setReleaseError('')
    getRelease(latestReleaseId)
      .then((data) => {
        if (!controller.signal.aborted) setRelease({ id: data.id, version: data.version, created: data.assembled })
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setReleaseError(triggerErrorMessage(err, 'Failed to load the created release.'))
      })
    return () => controller.abort()
  }, [hasDetailReleaseFields, latestReleaseId, trigger?.lastReleaseVersion, trigger?.lastReleaseCreatedAt])

  return (
    <>
      <div className="border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-6 py-2.5 text-[13px] text-[var(--sq-text-primary)]">
        History
      </div>
      <SettingsDetailPanel
        title="Last Trigger Execution"
        subtitle="See details about the most recent trigger execution."
        isOpen={openExecution}
        onToggle={() => setOpenExecution((value) => !value)}
        hasBorder
        compact
      >
        <div className="max-w-[640px]">
          {error ? (
            <Alert type="error" showIcon message={error} />
          ) : loading ? (
            <p className="m-0 text-[13.5px] text-[var(--sq-text-tertiary)]">Loading trigger history…</p>
          ) : !latestRun ? (
            <p className="m-0 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">
              This trigger hasn&apos;t executed yet. It runs every three minutes to check the repositories you&apos;ve selected for new commits.
            </p>
          ) : (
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
        title="Last Release Created"
        subtitle="See details about the most recent trigger execution that resulted in a new release."
        isOpen={openRelease}
        onToggle={() => setOpenRelease((value) => !value)}
        hasBorder={false}
        compact
      >
        <div className="max-w-[640px]">
          {latestReleaseId == null ? (
            <p className="m-0 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">
              This trigger hasn&apos;t created a release yet.
            </p>
          ) : releaseError ? (
            <Alert type="error" showIcon message={releaseError} />
          ) : !release ? (
            <p className="m-0 text-[13.5px] text-[var(--sq-text-tertiary)]">Loading the created release…</p>
          ) : (
            <Link
              to={`${projectPath}/releases/${encodeURIComponent(release.version)}?releaseId=${release.id}`}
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
