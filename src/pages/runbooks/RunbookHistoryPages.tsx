import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, Descriptions, Spin, Tag } from 'antd'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import { getRunbookApiErrorDetails, getRunbookRun, getRunbookRunLogs, type RunbookRunStatusDto } from 'pages/apis/runbook'
import { getServerTask, getServerTaskLogs, type ServerTaskLogElementDto, type ServerTaskSummaryDto } from 'pages/apis/serverTask'
import type { RunbookDetailOutletContext } from './RunbookDetailLayout'
import { FAILURE_MODES } from './runbookPreview'
import { classifyRunbookTask, formatRunbookTaskDateTime, formatRunbookTaskDuration, parsePositiveId } from './shared'
import { taskBelongsToRunbook } from './useRunbookProcessState'
import { WorkflowHeader } from './RunbookWorkflowPage'

function isTaskActive(state: string) {
  return ['pending', 'executing', 'cancelling'].includes(state.trim().toLowerCase())
}

const STATUS_COLORS = { success: 'green', danger: 'red', warning: 'gold', info: 'blue', neutral: 'default' }
const row = (label: string, value: ReactNode) => ({ key: label, label, children: value })

export function RunbookRunDetailPage() {
  const { runId, taskId, previewId } = useParams()
  const { preview } = useOutletContext<RunbookDetailOutletContext>()
  const run = preview.runs.find((item) => item.id === previewId)
  const parsedRunId = parsePositiveId(runId)
  if (parsedRunId) return <RunbookTaskDetails key={`run-${parsedRunId}`} id={parsedRunId} kind="run" />

  const parsedTaskId = parsePositiveId(taskId)
  if (parsedTaskId) return <RunbookTaskDetails key={`task-${parsedTaskId}`} id={parsedTaskId} kind="task" />

  return (
    <>
      <WorkflowHeader title={run ? `Run preview · ${run.environment}` : 'Run details'} backTo="../runs" backLabel="Runs" />
      <div className="space-y-4 px-5 py-4 sm:px-7">
        {run ? (
          <>
            <Alert type="info" showIcon message="This preview records your configuration. It does not execute a task." />
            <Descriptions bordered size="small" column={1} items={[
              row('State', <Tag color="blue">Preview</Tag>),
              row('Snapshot', run.snapshot),
              row('Environment', run.environment),
              row('Created', formatRunbookTaskDateTime(run.createdAt)),
              row('When', run.scheduledAt ? formatRunbookTaskDateTime(run.scheduledAt) : 'Now'),
              ...(run.packageVersion ? [row('Package version', run.packageVersion)] : []),
              row('Failure mode', FAILURE_MODES.find((mode) => mode.value === run.failureMode)?.label),
              row('Excluded steps', run.excludedSteps.join(', ') || 'None'),
              row('Targets', run.targetMode === 'all' ? 'All applicable targets' : `${run.targetMode === 'include' ? 'Include' : 'Exclude'}: ${run.targetTags.join(', ')}`),
            ]} />
          </>
        ) : <Alert type="warning" showIcon message="This run is not available." />}
      </div>
    </>
  )
}

function RunbookTaskDetails({ id, kind }: { id: number; kind: 'run' | 'task' }) {
  const { state } = useLocation()
  const { runbook } = useOutletContext<RunbookDetailOutletContext>()
  const { id: runbookId, name: runbookName, projectId, spaceId } = runbook
  const navigation = state as { runId?: number; environmentId?: number; environmentName?: string } | null
  const [result, setResult] = useState<RunbookRunStatusDto | ServerTaskSummaryDto | null>(null)
  const [logs, setLogs] = useState<ServerTaskLogElementDto[]>([])
  const cursor = useRef<number>()
  const [hasMoreLogs, setHasMoreLogs] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    let refreshTimer: number | undefined
    setLoading(true)
    setError(null)
    const load = async () => {
      try {
        const next = kind === 'run' ? await getRunbookRun(id) : await getServerTask(id, { silentLoading: true })
        if (!active) return
        if (!next || next.id !== id || next.projectId !== projectId || next.spaceId !== spaceId) {
          throw new Error('This Runbook run is not available.')
        }
        if ('runbookId' in next) {
          if (next.runbookId !== runbookId) throw new Error('This Runbook run is not available.')
        } else {
          const descriptionPrefix = `Run Runbook ${runbookName} version `
          const matchesRunbook = next.name === 'Runbook'
            ? next.description?.startsWith(descriptionPrefix) && /^\d+$/.test(next.description.slice(descriptionPrefix.length))
            : taskBelongsToRunbook(next, { id: runbookId, name: runbookName })
          if (!matchesRunbook) throw new Error('This Runbook run is not available.')
        }
        const params = { afterSequenceNumber: cursor.current }
        const page = kind === 'run'
          ? await getRunbookRunLogs(id, params)
          : await getServerTaskLogs(id, params, { silentLoading: true })
        if (!active) return
        setResult(next)
        if (page.items.length) {
          cursor.current = page.nextAfterSequenceNumber ?? page.items[page.items.length - 1].sequenceNumber
          setLogs((current) => [...current, ...page.items])
        }
        setHasMoreLogs(page.hasMore)
        if (isTaskActive(next.state)) {
          refreshTimer = window.setTimeout(() => { void load() }, 3000)
        }
      } catch (caught) {
        if (active) {
          setResult(null)
          setLogs([])
          cursor.current = undefined
          setHasMoreLogs(false)
          setError(getRunbookApiErrorDetails(caught).message)
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()
    return () => {
      active = false
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer)
    }
  }, [id, kind, projectId, spaceId, runbookId, runbookName, reloadKey])

  const run = result && 'runbookId' in result ? result : null
  const task = result && 'queueTime' in result ? result : null
  const terminal = result ? !isTaskActive(result.state) : false
  const status = result ? classifyRunbookTask({
    state: result.state,
    hasPendingInterruptions: task?.hasPendingInterruptions ?? task?.HasPendingInterruptions ?? false,
    isCompleted: terminal,
  }) : null
  const environmentName = run && navigation?.runId === run.id && navigation.environmentId === run.environmentId
    ? navigation.environmentName : undefined
  const items = result && status ? [
    row('State', <Tag color={STATUS_COLORS[status.tone]}>{status.label}</Tag>),
    row('Task ID', run?.taskId ?? task?.id),
    ...(task ? [row('Description', task.description || '—')] : []),
    row('Environment', environmentName ?? (result.environmentId ? `Environment #${result.environmentId}` : '—')),
    row('Queued', formatRunbookTaskDateTime(run?.createdDate ?? task?.queueTime)),
    row('Started', formatRunbookTaskDateTime(result.startTime)),
    row('Completed', formatRunbookTaskDateTime(result.completedTime)),
    ...(task ? [row('Duration', formatRunbookTaskDuration(task.durationSeconds ?? 0))] : []),
    ...(run ? [row('Runbook version', run.snapshotVersion), row('Run ID', run.id)] : []),
    ...(result.errorMessage ? [row('Error', result.errorMessage)] : []),
  ] : []

  return (
    <>
      <WorkflowHeader title="Run details" backTo="../runs" backLabel="Runs" />
      <div className="space-y-4 px-5 py-4 sm:px-7">
        {loading && !result ? <div className="flex min-h-[120px] items-center justify-center"><Spin /></div> : null}
        {error ? <Alert type="error" showIcon message="Unable to refresh Runbook status or logs." description={error}
          action={<Button size="small" onClick={() => setReloadKey((value) => value + 1)}>Retry</Button>} /> : null}
        {result ? <>
          <Descriptions bordered size="small" column={1} items={items} />
          <section aria-labelledby="runbook-task-logs" className="space-y-2">
            <h3 id="runbook-task-logs" className="m-0 text-sm font-semibold text-slate-900">Task logs</h3>
            {logs.length ? (
              <ol className="m-0 max-h-[50vh] list-none overflow-auto rounded border border-slate-200 bg-slate-50 p-3 font-mono text-sm">
                {logs.map((log) => (
                  <li key={log.id} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-2 py-1">
                    <span className="text-right text-xs text-slate-500">{log.sequenceNumber}</span>
                    <div className="whitespace-pre-wrap break-words">
                      {log.messageText}
                      {log.detail ? <div className="text-xs text-slate-600">{log.detail}</div> : null}
                    </div>
                  </li>
                ))}
              </ol>
            ) : !error && !loading ? <p className="m-0 text-sm text-slate-500">No task logs yet.</p> : null}
            {hasMoreLogs && terminal && !error ? (
              <Button size="small" loading={loading} onClick={() => setReloadKey((value) => value + 1)}>Load more logs</Button>
            ) : null}
          </section>
        </> : null}
      </div>
    </>
  )
}

export function RunbookAuditPage() {
  const { preview } = useOutletContext<RunbookDetailOutletContext>()
  const entries = [
    ...preview.publishedSnapshots.map((snapshot) => ({
      id: `publish-${snapshot.publishedAt}`,
      date: snapshot.publishedAt,
      text: `Published preview snapshot ${snapshot.name}`,
    })),
    ...preview.runs.map((run) => ({
      id: run.id,
      date: run.createdAt,
      text: `Created run preview for ${run.environment}`,
      to: `../runs/preview/${run.id}`,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date))

  return (
    <>
      <WorkflowHeader title="Audit Trail" backTo=".." backLabel="Overview" />
      <div className="space-y-4 px-5 py-4 sm:px-7">
        <Alert type="info" showIcon message="Showing preview activity saved in this tab." />
        {entries.length ? (
          <ul className="m-0 list-none divide-y divide-slate-200 rounded border border-slate-200 p-0">
            {entries.map((event) => (
              <li key={event.id} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
                {'to' in event && event.to ? <Link to={event.to} className="text-squid-blue hover:underline">{event.text}</Link> : <span>{event.text}</span>}
                <span className="text-slate-500">{formatRunbookTaskDateTime(event.date)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="m-0 py-6 text-center text-sm text-slate-500">No preview activity yet.</p>}
      </div>
    </>
  )
}
