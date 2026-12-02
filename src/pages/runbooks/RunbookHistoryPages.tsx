import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Button, Descriptions, Popconfirm, Tag } from 'antd'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import { cancelRunbookRun, getRunbookApiErrorDetails, getRunbookRun, getRunbookRunLogs, type RunbookRunStatusDto } from 'pages/apis/runbook'
import { getServerTask, getServerTaskLogs, type ServerTaskLogElementDto, type ServerTaskSummaryDto } from 'pages/apis/serverTask'
import { TaskActivityBar, TaskFacts, TaskHeaderMeta, TaskSkeleton, TaskStatusTile, useNow } from 'pages/project-detail/deploymentTaskView'
import { taskTone } from 'pages/project-detail/deploymentTaskModel'
import type { RunbookDetailOutletContext } from './RunbookDetailLayout'
import { FAILURE_MODES } from './runbookPreview'
import { formatRunbookTaskDateTime, parsePositiveId } from './shared'
import { taskBelongsToRunbook } from './useRunbookProcessState'
import { WorkflowHeader } from './RunbookWorkflowPage'

function isTaskActive(state: string) {
  return ['pending', 'executing', 'cancelling'].includes(state.trim().toLowerCase())
}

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
  const { runbook, canRun } = useOutletContext<RunbookDetailOutletContext>()
  const { id: runbookId, name: runbookName, projectId, spaceId } = runbook
  const navigation = state as { runId?: number; environmentId?: number; environmentName?: string } | null
  const [result, setResult] = useState<RunbookRunStatusDto | ServerTaskSummaryDto | null>(null)
  const [logs, setLogs] = useState<ServerTaskLogElementDto[]>([])
  const cursor = useRef<number>()
  const [hasMoreLogs, setHasMoreLogs] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [tab, setTab] = useState<'summary' | 'log'>('summary')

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
  const activeTask = result ? isTaskActive(result.state) : false
  const tone = taskTone(result?.state, task?.hasPendingInterruptions ?? task?.HasPendingInterruptions ?? false)
  const now = useNow(activeTask)
  const selectedEnvironmentName = run && navigation?.runId === run.id && navigation.environmentId === run.environmentId
    ? navigation.environmentName : undefined
  const environmentName = run?.environmentName || selectedEnvironmentName
    || (result?.environmentId ? `Environment #${result.environmentId}` : '—')

  const cancel = async () => {
    if (!run || cancelling) return
    setCancelling(true)
    setCancelError(null)
    try {
      await cancelRunbookRun(run.id, run.spaceId)
    } catch (caught) {
      setCancelError(getRunbookApiErrorDetails(caught).message)
    } finally {
      setCancelling(false)
      setReloadKey((key) => key + 1)
    }
  }

  if (loading && !result) return <TaskSkeleton />

  return (
    <div className="min-h-full overflow-hidden rounded-xl border border-slate-200/70 bg-white shadow-card">
      <TaskActivityBar tone={tone} active={activeTask} />
      <header className="border-b border-slate-200 px-6 py-4">
        <nav aria-label="Breadcrumb" className="mb-2.5 text-sm">
          <Link to="../runs" className="text-squid-blue hover:underline">Runs</Link>
        </nav>
        <div className="flex items-start gap-3">
          {result && <TaskStatusTile tone={tone} celebrate={false} />}
          <div className="min-w-0">
            <h1 className="m-0 truncate text-[22px] font-semibold leading-8 text-slate-900">Run {runbookName}</h1>
            {result && <TaskHeaderMeta tone={tone} state={result.state} startedAt={result.startTime}
              completedAt={result.completedTime} active={activeTask} isImported={false} now={now} />}
          </div>
          {canRun && run && ['Pending', 'Executing'].includes(run.state) && (
            <Popconfirm title="Cancel this Runbook run?" okText="Cancel run" cancelText="Keep running" onConfirm={cancel}>
              <Button className="ml-auto" danger loading={cancelling}>Cancel run</Button>
            </Popconfirm>
          )}
        </div>
      </header>
      {cancelError && <Alert className="mx-6 mt-4" type="error" showIcon message={cancelError} />}
      {error && <div className="px-6 py-4">
        <Alert type="error" showIcon message="Unable to refresh Runbook status or logs." description={error}
          action={<Button size="small" onClick={() => setReloadKey((value) => value + 1)}>Retry</Button>} />
      </div>}
      {result && <>
        <div className="border-b border-slate-200 px-4" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'summary'} className="sq-task-tab" onClick={() => setTab('summary')}>Task Summary</button>
          <button type="button" role="tab" aria-selected={tab === 'log'} className="sq-task-tab" onClick={() => setTab('log')}>Task Log</button>
        </div>
        {tab === 'summary' ? (
          <div role="tabpanel" className="animate-step-enter space-y-5 px-6 py-5">
            <TaskFacts environmentName={environmentName} releaseVersion={run ? String(run.snapshotVersion) : '—'}
              versionLabel="Runbook version" startedAt={result.startTime} completedAt={result.completedTime} active={activeTask} now={now} />
            <p className="m-0 text-sm text-slate-500">Task #{run?.taskId ?? task?.id}{run && <> · Run #{run.id}</>}</p>
            {result.errorMessage && <Alert type="error" showIcon message={result.errorMessage} />}
          </div>
        ) : (
          <div role="tabpanel" className="animate-step-enter px-6 py-4">
            <div className="mb-2 border-b border-slate-100 pb-2.5 text-[13px] text-slate-500">
              {activeTask ? 'Live output' : `${logs.length} log lines`}
            </div>
            {logs.length ? (
              <ol className="m-0 list-none p-0">
                {logs.map((log) => (
                  <li key={log.id} className="sq-task-line" data-category={log.category === 2 || String(log.category).toLowerCase() === 'error' ? 'error' : undefined}>
                    <span className="sq-task-line-no">{log.sequenceNumber}</span>
                    <div className="min-w-0 whitespace-pre-wrap break-words">
                      {log.messageText}
                      {log.detail ? <div className="text-xs text-slate-600">{log.detail}</div> : null}
                    </div>
                  </li>
                ))}
              </ol>
            ) : !error && !loading ? <p className="px-1 py-8 text-[13px] text-slate-400">
              {activeTask ? 'Waiting for the first log lines…' : 'This task produced no log output.'}
            </p> : null}
            {hasMoreLogs && !activeTask && !error ? (
              <Button size="small" loading={loading} onClick={() => setReloadKey((value) => value + 1)}>Load more logs</Button>
            ) : null}
          </div>
        )}
      </>}
    </div>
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
