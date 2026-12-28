import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Popconfirm } from 'antd'
import { useLocation, useOutletContext, useParams } from 'react-router-dom'
import { cancelRunbookRun, getRunbookApiErrorDetails, getRunbookRun, getRunbookRunLogs, getRunbookRuns, RUNBOOK_API_PAGE_SIZE, type RunbookRunStatusDto } from 'pages/apis/runbook'
import type { ServerTaskLogElementDto } from 'pages/apis/serverTask'
import { getEvents } from 'pages/apis/events'
import DocumentChangeHistory from 'components/changeHistory/DocumentChangeHistory'
import { TaskActivityBar, TaskDetailTabs, TaskFacts, TaskHeaderMeta, TaskSkeleton, TaskStatusTile, useNow, type TaskDetailTab } from 'pages/project-detail/deploymentTaskView'
import { isLogIssue, normalizeLogCategory, taskTone } from 'pages/project-detail/deploymentTaskModel'
import { TaskLogLine, TaskLogPanel, useTaskLogPanel } from 'pages/project-detail/TaskLogPanel'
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

function formatRunbookLogs(items: ServerTaskLogElementDto[]) {
  return items.map((log) => {
    const category = normalizeLogCategory(log.category)
    return `${log.sequenceNumber}:${log.occurredAt ? ` ${log.occurredAt}` : ''} [${category}] ${log.messageText}${log.detail ? `\n${log.detail}` : ''}`
  }).join('\n')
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
  const logsRef = useRef<ServerTaskLogElementDto[]>([])
  const cursor = useRef<number>()
  const resolvedRunId = useRef<number>()
  const [hasMoreLogs, setHasMoreLogs] = useState(false)
  const hasMoreLogsRef = useRef(false)
  const logDrainPromise = useRef<Promise<void> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelDenied, setCancelDenied] = useState(false)
  const [tab, setTab] = useState<TaskDetailTab>('taskSummary')
  const mounted = useRef(false)
  const cancellationInFlight = useRef(false)
  const unmountControllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    mounted.current = true
    const controller = new AbortController()
    unmountControllerRef.current = controller
    return () => {
      mounted.current = false
      controller.abort()
    }
  }, [])

  const drainLogs = useCallback(async (runId: number, signal?: AbortSignal) => {
    const fetchAllPages = async () => {
      while (!signal?.aborted) {
        const after = cursor.current
        const page = await getRunbookRunLogs(runId, spaceId, { afterSequenceNumber: after }, signal)
        if (signal?.aborted) return
        const items = page.items.filter((item) => after == null || item.sequenceNumber > after)
        const last = items[items.length - 1]?.sequenceNumber
        const nextCursor = last != null
          ? Math.max(last, page.nextAfterSequenceNumber ?? last)
          : page.nextAfterSequenceNumber != null && (after == null || page.nextAfterSequenceNumber > after)
            ? page.nextAfterSequenceNumber
            : undefined
        if (items.length > 0) {
          const nextLogs = [...logsRef.current, ...items]
          logsRef.current = nextLogs
          setLogs(nextLogs)
        }
        if (nextCursor != null) {
          cursor.current = nextCursor
        }
        const advanced = nextCursor != null && (after == null || nextCursor > after)
        const more = Boolean(page.hasMore && advanced)
        hasMoreLogsRef.current = more
        setHasMoreLogs(more)
        if (!more) break
      }
    }

    const previous = logDrainPromise.current
    const current = (previous ? previous.catch(() => undefined) : Promise.resolve()).then(fetchAllPages)
    logDrainPromise.current = current
    try {
      await current
    } finally {
      if (logDrainPromise.current === current) logDrainPromise.current = null
    }
  }, [spaceId])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let refreshTimer: number | undefined
    let failures = 0
    const load = async () => {
      setLoading(true)
      let nextPoll: number | undefined
      let loadedRun = false
      try {
        const runId = kind === 'run' ? id : resolvedRunId.current ?? await resolveRunId(id, runbookId, projectId, spaceId, signal)
        if (signal.aborted) return
        const next = await getRunbookRun(runId, spaceId, signal)
        if (signal.aborted) return
        if (!next || next.id !== runId || next.projectId !== projectId || next.spaceId !== spaceId
          || next.runbookId !== runbookId || (kind === 'task' && next.taskId !== id)) throw new RunbookRunUnavailable()
        resolvedRunId.current = runId
        setResult(next)
        loadedRun = true

        await drainLogs(runId, signal)
        if (signal.aborted) return
        setError(null)
        failures = 0
        if (isActiveRunbookRun(next.state)) nextPoll = 3000
      } catch (caught) {
        if (signal.aborted) return
        const details = getRunbookApiErrorDetails(caught)
        const status = details.status
        setError(details.message)
        if (caught instanceof RunbookRunUnavailable || status === 401 || (!loadedRun && (status === 403 || status === 404))) {
          setResult(null)
          logsRef.current = []
          setLogs([])
          cursor.current = undefined
          resolvedRunId.current = undefined
          hasMoreLogsRef.current = false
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
  }, [drainLogs, id, kind, projectId, spaceId, runbookId, reloadKey])

  const run = result
  const activeTask = result ? isActiveRunbookRun(result.state) : false
  const tone = taskTone(result?.state, false)
  const now = useNow(activeTask)
  const [verbose, setVerbose] = useState(true)
  const viewer = useTaskLogPanel(activeTask && tab === 'taskLog', verbose, setVerbose)
  const logEntries = useMemo(() => logs.map((log) => ({ ...log, category: normalizeLogCategory(log.category) })), [logs])
  const issueCount = useMemo(() => logEntries.filter((log) => isLogIssue(log.category)).length, [logEntries])
  const visibleLogs = tab === 'taskLog' ? logEntries.filter((log) => (
    viewer.matches(log.category, log.messageText, viewer.verbose ? log.detail : null)
  )) : []
  const emptyLogMessage = logEntries.length > 0 && visibleLogs.length === 0 ? 'No logs match these filters.'
    : error || (loading && !activeTask) ? null : undefined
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
    <div className="min-h-full bg-[var(--sq-bg-surface)]">
      <TaskActivityBar tone={tone} active={activeTask} />
      <header className="border-b border-[var(--sq-border-hairline)] px-6 py-4">
        <nav aria-label="Breadcrumb" className="mb-2.5 text-sm">
          <RunbookBackLink to="../runs">Runs</RunbookBackLink>
        </nav>
        <div className="flex items-start gap-3">
          {result && <TaskStatusTile tone={tone} celebrate={false} />}
          <div className="min-w-0">
            <h1 className="m-0 truncate text-[22px] font-semibold leading-8 tracking-[-0.02em] text-[var(--sq-text-primary)]">Run {runbookName}</h1>
            {result && <TaskHeaderMeta tone={tone} state={result.state} startedAt={result.startTime}
              completedAt={result.completedTime} active={activeTask} isImported={false} now={now} />}
          </div>
          {(!permissionsKnown || canRun) && run && canCancelRun(run.state) && (
            <Popconfirm disabled={!canRun || cancelDenied} title="Cancel this Runbook run?" okText="Cancel run" cancelText="Keep running" onConfirm={cancel}>
              <button
                type="button"
                className={`sq-btn sq-btn-destructive ml-auto ${cancelling ? 'is-loading' : ''}`}
                disabled={!canRun || cancelDenied || cancelling}
                aria-busy={cancelling}
              >
                {cancelling ? <span className="sq-btn-spinner" aria-hidden="true" /> : null}
                Cancel run
              </button>
            </Popconfirm>
          )}
        </div>
      </header>
      {cancelError && <div className="px-6 pt-4"><Alert type="error" showIcon message={cancelError} /></div>}
      {error && <div className="px-6 py-4">
        <Alert type="error" showIcon message="Unable to refresh Runbook status or logs." description={error}
          action={<Button size="small" loading={loading} onClick={() => setReloadKey((value) => value + 1)}>Retry</Button>} />
      </div>}
      {result && <>
        <TaskDetailTabs selected={tab} onSelect={setTab} active={activeTask} />
        {tab === 'taskSummary' ? (
          <div role="tabpanel" className="animate-step-enter space-y-5 px-6 py-5">
            <TaskFacts environmentName={environmentName} releaseVersion={run ? String(run.snapshotVersion) : '—'}
              versionLabel="Runbook version" startedAt={result.startTime} completedAt={result.completedTime} active={activeTask} now={now} />
            <p className="m-0 text-sm text-[var(--sq-text-tertiary)]">Task #{result.taskId} · Run #{result.id}</p>
            {result.errorMessage && <Alert type="error" showIcon message={result.errorMessage} />}
          </div>
        ) : (
          <TaskLogPanel viewer={viewer} active={activeTask} hasLogs={logEntries.length > 0} issueCount={issueCount}
            taskId={result.taskId} emptyMessage={emptyLogMessage}
            getLogText={async () => {
              const exportSignal = unmountControllerRef.current?.signal
              if (logDrainPromise.current) {
                await logDrainPromise.current
              }
              if (exportSignal?.aborted || !mounted.current) {
                throw new DOMException('Aborted', 'AbortError')
              }
              const runId = resolvedRunId.current ?? result.id
              if (hasMoreLogsRef.current && runId != null) {
                await drainLogs(runId, exportSignal)
              }
              if (exportSignal?.aborted || !mounted.current) {
                throw new DOMException('Aborted', 'AbortError')
              }
              if (hasMoreLogsRef.current) {
                throw new Error('Unable to load all logs before exporting.')
              }
              setError(null)
              return formatRunbookLogs(logsRef.current)
            }}
            pageActions={hasMoreLogs && (
              <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={loading} aria-busy={loading}
                onClick={() => setReloadKey((value) => value + 1)}>Load more logs</button>
            )}
          >
            {visibleLogs.map((log) => <TaskLogLine key={log.id} number={log.sequenceNumber} occurredAt={log.occurredAt}
              category={log.category} text={log.messageText} detail={viewer.verbose ? log.detail : null} />)}
          </TaskLogPanel>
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
