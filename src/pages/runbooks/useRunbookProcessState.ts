import { useCallback, useEffect, useRef, useState } from 'react'
import { getDeploymentSteps } from 'pages/apis/deploymentProcess'
import { getAllRunbookRuns, getRunbookApiErrorDetails, getRunbookRuns, RUNBOOK_RUN_PAGE_SIZE, type RunbookDto, type RunbookRunStatusDto } from 'pages/apis/runbook'
import { getAuthUser } from 'utils/auth'
import { isActiveRunbookRun, isRunbookPermissionError } from './shared'

const EMPTY_RUNS: RunbookRunStatusDto[] = []
type HistoryMode = 'overview' | 'runs'
type History = { runs: RunbookRunStatusDto[]; count: number }
type HistoryResult = { key: string; data?: History; error?: 'denied' | 'unavailable' }
const HISTORY_CACHE_MS = 15_000

export type RunbookProcessState = {
  hasProcess: boolean
  runs: RunbookRunStatusDto[]
  loading: boolean
  processLoading: boolean
  processUnavailable: boolean
  runsLoading: boolean
  runsUnavailable: boolean
  runsDenied: boolean
  runCount: number
  searchingHistory: boolean
  setSearchHistory: (search: boolean) => void
  reload: () => void
}

export function useRunbookProcessState(
  projectId: number | null,
  runbook: RunbookDto | null,
  historyMode: HistoryMode | null,
  page: number,
): RunbookProcessState {
  const [stepCount, setStepCount] = useState<number | null>(null)
  const [processLoading, setProcessLoading] = useState(true)
  const [processUnavailable, setProcessUnavailable] = useState(false)
  const [history, setHistory] = useState<HistoryResult>()
  const [searchHistory, setSearchHistory] = useState(false)
  const historyCache = useRef(new Map<string, { data: History; expires: number }>())
  const [reloadKey, setReloadKey] = useState(0)
  const runbookId = runbook?.id ?? null
  const spaceId = runbook?.spaceId
  const processId = runbook?.processId ?? null
  const userId = getAuthUser()?.id
  const historyScope = `${userId ?? ''}:${spaceId}:${projectId}:${runbookId}`
  const scanHistory = historyMode === 'runs' && searchHistory
  const requestPage = historyMode === 'runs' && !scanHistory ? page : 1
  const historyKey = historyMode == null ? null : `${historyScope}:${historyMode}:${scanHistory ? 'all' : requestPage}`

  useEffect(() => {
    if (!projectId || !runbookId || !processId) {
      setStepCount(0)
      setProcessLoading(false)
      setProcessUnavailable(false)
      return
    }

    const controller = new AbortController()
    setProcessLoading(true)
    setProcessUnavailable(false)
    setStepCount(null)
    void getDeploymentSteps({
      processId,
      projectId,
      runbookId,
      spaceId,
      pageIndex: 1,
      pageSize: 1,
    }, controller.signal).then((response) => {
      if (controller.signal.aborted) return
      setStepCount(response.count ?? response.steps?.length ?? 0)
    }).catch(() => {
      if (!controller.signal.aborted) setProcessUnavailable(true)
    }).finally(() => {
      if (!controller.signal.aborted) setProcessLoading(false)
    })

    return () => controller.abort()
  }, [processId, projectId, reloadKey, runbookId, spaceId])

  useEffect(() => {
    if (!projectId || !runbookId || !spaceId || !historyMode || !historyKey) return
    const controller = new AbortController()
    let timer: number | undefined
    const isCurrent = () => !controller.signal.aborted && getAuthUser()?.id === userId
    const scheduleRefresh = (data: History) => {
      if (historyMode === 'runs' && !scanHistory && data.runs.some((run) => isActiveRunbookRun(run.state))) {
        timer = window.setTimeout(() => { void load(data) }, HISTORY_CACHE_MS)
      }
    }
    const load = async (previous?: History) => {
      if (!isCurrent()) return
      try {
        const data = scanHistory
          ? await getAllRunbookRuns(runbookId, projectId, spaceId, controller.signal).then((runs) => ({ runs, count: runs.length }))
          : await getRunbookRuns(runbookId, projectId, spaceId, requestPage,
            historyMode === 'overview' ? 1 : RUNBOOK_RUN_PAGE_SIZE, controller.signal)
        if (!isCurrent()) return
        for (const [key, entry] of historyCache.current) {
          if (entry.expires <= Date.now() || !key.startsWith(`${historyScope}:`)) historyCache.current.delete(key)
        }
        if (userId != null) historyCache.current.set(historyKey, { data, expires: Date.now() + HISTORY_CACHE_MS })
        setHistory({ key: historyKey, data })
        scheduleRefresh(data)
      } catch (caught) {
        if (!isCurrent()) return
        const details = getRunbookApiErrorDetails(caught)
        const denied = details.status === 401 || isRunbookPermissionError(details)
        if (denied) historyCache.current.clear()
        const keepPrevious = !denied && details.status !== 404
        setHistory({ key: historyKey, data: keepPrevious ? previous : undefined, error: denied ? 'denied' : 'unavailable' })
        if (keepPrevious && previous) scheduleRefresh(previous)
      }
    }

    const cached = historyCache.current.get(historyKey)
    if (cached && cached.expires > Date.now()) {
      setHistory({ key: historyKey, data: cached.data })
      scheduleRefresh(cached.data)
    } else {
      setHistory(undefined)
      void load()
    }
    return () => {
      controller.abort()
      if (timer != null) window.clearTimeout(timer)
    }
  }, [historyKey, historyMode, historyScope, projectId, reloadKey, requestPage, runbookId, scanHistory, spaceId, userId])

  const reload = useCallback(() => {
    historyCache.current.clear()
    setReloadKey((value) => value + 1)
  }, [])

  const currentHistory = history?.key === historyKey ? history : undefined
  const runsLoading = historyMode != null && currentHistory == null

  return {
    hasProcess: stepCount != null && stepCount > 0,
    runs: currentHistory?.data?.runs ?? EMPTY_RUNS,
    runCount: currentHistory?.data?.count ?? 0,
    loading: processLoading || runsLoading,
    processLoading,
    processUnavailable,
    runsLoading,
    runsUnavailable: currentHistory?.error === 'unavailable',
    runsDenied: currentHistory?.error === 'denied',
    searchingHistory: searchHistory,
    setSearchHistory,
    reload,
  }
}
