import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Popconfirm } from 'antd'
import { Link, useLocation, useOutletContext, useParams } from 'react-router-dom'
import { cancelRunbookRun, getRunbookApiErrorDetails, getRunbookRun, getRunbookRunLogs, getRunbookRuns, RUNBOOK_API_PAGE_SIZE, type RunbookRunStatusDto } from 'pages/apis/runbook'
import type { ServerTaskLogElementDto } from 'pages/apis/serverTask'
import { getEvents } from 'pages/apis/events'
import DocumentChangeHistory from 'components/changeHistory/DocumentChangeHistory'
import { TaskActivityBar, TaskFacts, TaskHeaderMeta, TaskSkeleton, TaskStatusTile, useNow } from 'pages/project-detail/deploymentTaskView'
import { taskTone } from 'pages/project-detail/deploymentTaskModel'
import type { RunbookDetailOutletContext } from './RunbookDetailLayout'
import { isActiveRunbookRun, parsePositiveId } from './shared'
import { RunbookBackLink } from './RunbookPageShell'

function HistoryHeader({ title, backTo, backLabel }: { title: string; backTo: string; backLabel: string }) {
  return (
    <header className="border-b border-[var(--sq-border-hairline)] px-6 py-4">
      <RunbookBackLink to={backTo}>{backLabel}</RunbookBackLink>
      <h2 className="mb-0 mt-1.5 text-[16px] font-semibold text-[var(--sq-text-primary)]">{title}</h2>
    </header>
  )
}

function canCancelRun(state: string) {
  return ['pending', 'executing'].includes(state.trim().toLowerCase())
}

class RunbookRunUnavailable extends Error {
  constructor() {
    super('This Runbook run is not available.')
  }
}

async function resolveRunId(taskId: number, runbookId: number, projectId: number, spaceId: number, signal: AbortSignal) {
  for (let page = 1; ; page += 1) {
    const { runs, count } = await getRunbookRuns(runbookId, projectId, spaceId, page, RUNBOOK_API_PAGE_SIZE, signal)
    const run = runs.find((item) => item.taskId === taskId && item.runbookId === runbookId
      && item.projectId === projectId && item.spaceId === spaceId)
    if (run) return run.id
    if (!runs.length || page * RUNBOOK_API_PAGE_SIZE >= count) throw new RunbookRunUnavailable()
  }
}

export function RunbookRunDetailPage() {
  const { runId, taskId } = useParams()
  const parsedRunId = parsePositiveId(runId)
  if (parsedRunId) return <RunbookTaskDetails key={`run-${parsedRunId}`} id={parsedRunId} kind="run" />

  const parsedTaskId = parsePositiveId(taskId)
  if (parsedTaskId) return <RunbookTaskDetails key={`task-${parsedTaskId}`} id={parsedTaskId} kind="task" />

  return (
    <>
      <HistoryHeader title="Run details" backTo="../runs" backLabel="Runs" />
      <div className="px-6 py-4">
        <Alert type="warning" showIcon message="This run is not available." />
      </div>
    </>
  )
}

function RunbookTaskDetails({ id, kind }: { id: number; kind: 'run' | 'task' }) {
  const { state } = useLocation()
  const { runbook, canRun, permissionsKnown, processState } = useOutletContext<RunbookDetailOutletContext>()
  const { id: runbookId, name: runbookName, projectId, spaceId } = runbook
  const navigation = state as { runId?: number; environmentId?: number; environmentName?: string } | null
  const [result, setResult] = useState<RunbookRunStatusDto | null>(null)
  const [logs, setLogs] = useState<ServerTaskLogElementDto[]>([])
  const cursor = useRef<number>()
  const resolvedRunId = useRef<number>()
  const [hasMoreLogs, setHasMoreLogs] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelDenied, setCancelDenied] = useState(false)
  const [tab, setTab] = useState<'summary' | 'log'>('summary')
  const mounted = useRef(false)
  const cancellationInFlight = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let refreshTimer: number | undefined
    let failures = 0
    const load = async () => {
      setLoading(true)
      let nextPoll: number | undefined
      try {
        const runId = kind === 'run' ? id : resolvedRunId.current ?? await resolveRunId(id, runbookId, projectId, spaceId, signal)
        if (signal.aborted) return
        const next = await getRunbookRun(runId, spaceId, signal)
        if (signal.aborted) return
        if (!next || next.id !== runId || next.projectId !== projectId || next.spaceId !== spaceId
          || next.runbookId !== runbookId || (kind === 'task' && next.taskId !== id)) throw new RunbookRunUnavailable()
        resolvedRunId.current = runId
        setResult(next)

        const after = cursor.current
        const page = await getRunbookRunLogs(runId, spaceId, { afterSequenceNumber: after }, signal)
        if (signal.aborted) return
        const items = page.items.filter((item) => after == null || item.sequenceNumber > after)
        const last = items[items.length - 1]?.sequenceNumber
        if (last != null) {
          cursor.current = Math.max(last, page.nextAfterSequenceNumber ?? last)
          setLogs((current) => [...current, ...items])
        }
        setHasMoreLogs(page.hasMore)
        setError(null)
        failures = 0
        if (isActiveRunbookRun(next.state)) nextPoll = page.hasMore && last != null ? 250 : 3000
      } catch (caught) {
        if (signal.aborted) return
        const details = getRunbookApiErrorDetails(caught)
        const status = details.status
        setError(details.message)
        if (caught instanceof RunbookRunUnavailable || status === 401 || status === 403 || status === 404) {
          setResult(null)
          setLogs([])
          cursor.current = undefined
          resolvedRunId.current = undefined
          setHasMoreLogs(false)
        } else if (status == null || status === 0 || status === 408 || status === 429 || status >= 500) {
          failures += 1
          nextPoll = Math.min(3000 * 2 ** (failures - 1), 30000)
        }
      } finally {
        if (!signal.aborted) {
          setLoading(false)
          if (nextPoll != null) refreshTimer = window.setTimeout(() => { void load() }, nextPoll)
        }
      }
    }

    void load()
    return () => {
      controller.abort()
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer)
    }
  }, [id, kind, projectId, spaceId, runbookId, reloadKey])

  const run = result
  const activeTask = result ? isActiveRunbookRun(result.state) : false
  const tone = taskTone(result?.state, false)
  const now = useNow(activeTask)
  const selectedEnvironmentName = run && navigation?.runId === run.id && navigation.environmentId === run.environmentId
    ? navigation.environmentName : undefined
  const environmentName = run?.environmentName || selectedEnvironmentName
    || (result?.environmentId ? `Environment #${result.environmentId}` : '—')

  const cancel = async () => {
    if (!canRun || cancelDenied || !run || !canCancelRun(run.state) || cancellationInFlight.current) return
    cancellationInFlight.current = true
    setCancelling(true)
    setCancelError(null)
    try {
      await cancelRunbookRun(run.id, run.spaceId)
      if (mounted.current) processState.reload()
    } catch (caught) {
      if (!mounted.current) return
      const details = getRunbookApiErrorDetails(caught)
      setCancelDenied(details.status === 403)
      setCancelError(details.message)
    } finally {
      cancellationInFlight.current = false
      if (mounted.current) {
        setCancelling(false)
        setReloadKey((key) => key + 1)
      }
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
          {(!permissionsKnown || canRun) && run && canCancelRun(run.state) && (
            <Popconfirm disabled={!canRun || cancelDenied} title="Cancel this Runbook run?" okText="Cancel run" cancelText="Keep running" onConfirm={cancel}>
              <Button className="ml-auto" danger disabled={!canRun || cancelDenied} loading={cancelling}>Cancel run</Button>
            </Popconfirm>
          )}
        </div>
      </header>
      {cancelError && <Alert className="mx-6 mt-4" type="error" showIcon message={cancelError} />}
      {error && <div className="px-6 py-4">
        <Alert type="error" showIcon message="Unable to refresh Runbook status or logs." description={error}
          action={<Button size="small" loading={loading} onClick={() => setReloadKey((value) => value + 1)}>Retry</Button>} />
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
            <p className="m-0 text-sm text-slate-500">Task #{result.taskId} · Run #{result.id}</p>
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
            {hasMoreLogs ? (
              <Button size="small" loading={loading} onClick={() => setReloadKey((value) => value + 1)}>Load more logs</Button>
            ) : null}
          </div>
        )}
      </>}
    </div>
  )
}

export function RunbookAuditPage() {
  const { runbook: { id, projectId, spaceId } } = useOutletContext<RunbookDetailOutletContext>()
  const loadPage = useCallback((beforeId?: number) => getEvents({
    spaceId, projectId, documentType: 'Runbook', documentId: id, beforeId,
  }), [id, projectId, spaceId])

  return (
    <>
      <HistoryHeader title="Audit Trail" backTo=".." backLabel="Overview" />
      <div className="px-6 py-4">
        <DocumentChangeHistory loadPage={loadPage} emptyText="No changes to this Runbook have been recorded yet." />
      </div>
    </>
  )
}
