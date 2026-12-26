import { Alert, Button } from 'antd'
import { ClockCircleOutlined, FileTextOutlined, RightOutlined } from '@ant-design/icons'
import { Link, useOutletContext } from 'react-router-dom'
import { DeploymentStatusIcon } from 'components/deployments/DeploymentStatusIcon'
import { EmptyState, StatusChip } from 'components/listPage/ListPage'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import type { RunbookDetailOutletContext } from './RunbookDetailLayout'
import {
  buildRunbookRunsPath,
  classifyRunbookRun,
  formatRunbookTaskDateTime,
} from './shared'
import { useProjectRunbookContext } from './useProjectRunbookContext'

export default function RunbookOverviewPage() {
  const { runbook, canEdit, permissionsKnown, processState } = useOutletContext<RunbookDetailOutletContext>()
  const { spaceId, projectName } = useProjectRunbookContext()
  const latestTask = processState.runs[0] ?? null
  const latestStatus = latestTask ? classifyRunbookRun(latestTask) : null
  const runsPath = buildRunbookRunsPath(spaceId, projectName ?? '', runbook.id)

  if (processState.loading) {
    return <div className="max-w-[920px] px-6 py-6"><CalmLoadingPlaceholder rows={2} minHeight={160} label="Loading Runbook overview" variant="list" /></div>
  }

  return (
    <div className="sq-data-enter max-w-[920px] space-y-6 px-6 py-6">
      {runbook.description ? (
        <section>
          <h2 className="m-0 text-[15px] font-semibold text-[var(--sq-text-primary)]">Description</h2>
          <p className="m-0 mt-2 whitespace-pre-wrap break-words text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">{runbook.description}</p>
        </section>
      ) : null}

      {processState.processUnavailable ? (
        <Alert type="warning" showIcon message="Unable to load the Runbook process."
          action={<Button size="small" onClick={processState.reload}>Retry</Button>} />
      ) : null}

      {!processState.hasProcess && !latestTask && !processState.processUnavailable ? (
        <div className="sq-list-card">
          <EmptyState icon={<FileTextOutlined />} title="Add steps to your Runbook"
            description="Define the actions this Runbook performs each time it runs." />
        </div>
      ) : latestTask && latestStatus ? (
        <section>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="m-0 text-[15px] font-semibold text-[var(--sq-text-primary)]">Latest run</h2>
            <Link to={runsPath} className="text-[13px] font-medium text-[var(--sq-accent-text)] hover:underline">
              View all runs
            </Link>
          </div>
          <div className="sq-list-card">
            <Link to={`${runsPath}/by-id/${latestTask.id}`} aria-label="Run details"
              className="sq-list-row" data-interactive="true">
              <DeploymentStatusIcon tone={latestStatus.statusTone} size={32} title={latestStatus.label} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="sq-list-row-title tabular-nums">{formatRunbookTaskDateTime(latestTask.startTime ?? latestTask.createdDate)}</span>
                  <StatusChip tone={latestStatus.tone}>{latestStatus.label}</StatusChip>
                </div>
                <div className="mt-1 break-words text-[13px] text-[var(--sq-text-tertiary)]">
                  Version {latestTask.snapshotVersion} · {latestTask.environmentName || `Environment #${latestTask.environmentId}`}
                </div>
              </div>
              <span className="flex shrink-0 items-center gap-2 text-[13px] text-[var(--sq-accent-text)]">
                <span className="hidden sm:inline">Run details</span>
                <RightOutlined aria-hidden="true" className="text-[10px]" />
              </span>
            </Link>
          </div>
        </section>
      ) : !processState.runsUnavailable && !processState.runsDenied && processState.hasProcess ? (
        <div className="sq-list-card">
          <EmptyState icon={<ClockCircleOutlined />} title="There are no runs for this Runbook yet." />
        </div>
      ) : null}

      {processState.runsUnavailable || processState.runsDenied ? (
        <Alert type="warning" showIcon message={processState.runsDenied ? 'RunbookView is required to view run history.' : 'Runbook task history is currently unavailable.'}
          action={<Button size="small" onClick={processState.reload}>Retry</Button>} />
      ) : null}

      {permissionsKnown && !canEdit ? (
        <Alert
          type="warning"
          showIcon
          message="RunbookEdit is required to change this Runbook."
        />
      ) : null}
    </div>
  )
}
