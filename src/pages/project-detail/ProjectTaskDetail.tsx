import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Descriptions } from 'antd'
import { StatusChip, type StatusTone } from 'components/listPage/ListPage'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { useSpace } from 'contexts/SpaceContext'
import { getServerTaskDetails, type ServerTaskActivityNodeDto, type ServerTaskDetailsDto } from 'pages/apis/serverTask'
import { ProjectPageHeader } from './ProjectPageHeader'
import { TriggerSection } from './TriggerSection'
import { formatTriggerDate, triggerErrorMessage } from './projectTriggerUi'

function taskStateTone(state: string): StatusTone {
  const normalized = state.trim().toLowerCase()
  if (normalized === 'success') return 'success'
  if (normalized === 'executing' || normalized === 'running' || normalized === 'cancelling') return 'info'
  if (normalized === 'failed' || normalized === 'timedout' || normalized === 'cancelled') return 'danger'
  return 'neutral'
}

function TaskActivity({ node }: { node: ServerTaskActivityNodeDto }) {
  return (
    <details
      className="rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-3.5 py-2.5"
      open={node.nodeType === 'Task' || node.parentId == null}
    >
      <summary className="cursor-pointer text-sm font-semibold text-[var(--sq-text-primary)]">{node.name}</summary>
      <div className="mt-2 space-y-2">
        {node.logElements.map((entry) => (
          <div key={entry.id} className="whitespace-pre-wrap break-words font-mono text-sm text-[var(--sq-text-secondary)]">
            {entry.messageText}
            {entry.detail && <div className="text-[var(--sq-text-tertiary)]">{entry.detail}</div>}
          </div>
        ))}
        {node.children.map((child) => <TaskActivity key={child.id} node={child} />)}
      </div>
    </details>
  )
}

function TaskDetail({ taskId, basePath, deploymentId }: { taskId: number; basePath: string; deploymentId: number }) {
  const [details, setDetails] = useState<ServerTaskDetailsDto | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    getServerTaskDetails(taskId, { tail: 500 }, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setDetails(data) })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load task details.'))
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [taskId, reload])

  const task = details?.task
  const activityLogs = details?.activityLogs ?? []
  return (
    <div className="flex min-h-full min-w-0 flex-col sq-page-enter">
      <ProjectPageHeader
        breadcrumb={
          <nav aria-label="Breadcrumb" className="text-[13px] text-[var(--sq-text-tertiary)]">
            <Link to={`${basePath}/tasks`} className="text-[var(--sq-accent-text)] hover:underline">Tasks</Link>
            <span aria-hidden="true" className="mx-1.5 text-[var(--sq-text-quaternary)]">/</span>
            <span aria-current="page" className="font-mono">#{taskId}</span>
          </nav>
        }
        title={task?.description || task?.name || `Task #${taskId}`}
        actions={
          <button
            type="button"
            className="sq-btn sq-btn-secondary sq-btn-sm"
            disabled={loading}
            aria-busy={loading}
            onClick={() => setReload((value) => value + 1)}
          >
            {loading ? <><span className="sq-btn-spinner" aria-hidden />Refreshing…</> : 'Refresh task'}
          </button>
        }
      />

      {error ? (
        <div className="px-6 py-5">
          <Alert type="error" showIcon message={error} />
        </div>
      ) : !task ? (
        <div className="px-6 py-4">
          <CalmLoadingPlaceholder label="Loading task details" variant="detail" />
        </div>
      ) : (
        <div className="sq-data-enter">
          <TriggerSection title="Overview" headingId="task-overview-heading" delayMs={40}>
            <div className="px-6 py-4">
              <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
                <Descriptions.Item label="State">
                  <StatusChip tone={taskStateTone(task.state)}>{task.state}</StatusChip>
                </Descriptions.Item>
                <Descriptions.Item label="Started">{formatTriggerDate(task.startTime)}</Descriptions.Item>
                <Descriptions.Item label="Completed">{formatTriggerDate(task.completedTime)}</Descriptions.Item>
              </Descriptions>
              {task.errorMessage && <Alert type="error" showIcon message={task.errorMessage} className="mt-4" />}
              {Number.isSafeInteger(deploymentId) && deploymentId > 0 && (
                <Link to={`${basePath}/deployments/${deploymentId}`} className="mt-3 inline-block text-[var(--sq-accent-text)] hover:underline">
                  Open deployment and task controls
                </Link>
              )}
            </div>
          </TriggerSection>

          <TriggerSection title="Task log" headingId="task-log-heading" delayMs={80}>
            <div className="space-y-2 px-6 py-4">
              {activityLogs.length
                ? activityLogs.map((node) => <TaskActivity key={node.id} node={node} />)
                : <p className="m-0 text-sm text-[var(--sq-text-tertiary)]">No activity logged yet.</p>}
            </div>
          </TriggerSection>
        </div>
      )}
    </div>
  )
}

export default function ProjectTaskDetail() {
  const { projectName = '', taskId: taskIdParam } = useParams()
  const { space } = useSpace()
  const [searchParams] = useSearchParams()
  const taskId = Number(taskIdParam)
  const basePath = `/${space.slug}/projects/${encodeURIComponent(projectName)}`
  if (!Number.isSafeInteger(taskId) || taskId < 1) {
    return (
      <div className="flex min-h-full min-w-0 flex-col sq-page-enter">
        <ProjectPageHeader
          breadcrumb={
            <nav aria-label="Breadcrumb" className="text-[13px]">
              <Link to={`${basePath}/tasks`} className="text-[var(--sq-accent-text)] hover:underline">Tasks</Link>
            </nav>
          }
          title="Task"
        />
        <div className="px-6 py-5">
          <Alert type="error" showIcon message="Invalid task ID." />
        </div>
      </div>
    )
  }
  return <TaskDetail key={`${basePath}/${taskId}`} taskId={taskId} basePath={basePath} deploymentId={Number(searchParams.get('deploymentId'))} />
}
