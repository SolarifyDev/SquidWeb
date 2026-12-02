import { useCallback, useEffect, useState } from 'react'
import { getDeploymentSteps } from 'pages/apis/deploymentProcess'
import type { ServerTaskListItemDto } from 'pages/apis/serverTask'
import { getRunbookRuns, type RunbookDto, type RunbookRunStatusDto } from 'pages/apis/runbook'

const EMPTY_RUNS: RunbookRunStatusDto[] = []

export function taskBelongsToRunbook(
  task: Pick<ServerTaskListItemDto, 'name' | 'description'>,
  runbook: Pick<RunbookDto, 'id' | 'name'>,
) {
  const haystack = `${task.name} ${task.description}`.toLowerCase()
  const runbookName = runbook.name.trim().toLowerCase()
  const idMatch = [...haystack.matchAll(/\brunbook[: -](\d+)\b/g)].map((match) => Number(match[1]))
  return idMatch.length > 0
    ? idMatch.includes(runbook.id)
    : runbookName.length > 0 && haystack.includes(`${runbookName} snapshot`)
}

export type RunbookProcessState = {
  stepCount: number | null
  steps: string[]
  processId: number | null
  hasProcess: boolean
  runs: RunbookRunStatusDto[]
  runCount: number
  loading: boolean
  processLoading: boolean
  processUnavailable: boolean
  runsLoading: boolean
  runsUnavailable: boolean
  reload: () => void
}

export function useRunbookProcessState(
  projectId: number | null,
  runbook: RunbookDto | null,
  historyKey: string | null,
  pageIndex: number,
): RunbookProcessState {
  const [stepCount, setStepCount] = useState<number | null>(null)
  const [steps, setSteps] = useState<string[]>([])
  const [processLoading, setProcessLoading] = useState(true)
  const [processUnavailable, setProcessUnavailable] = useState(false)
  const [history, setHistory] = useState<{ runs: RunbookRunStatusDto[]; count: number } | null>(null)
  const [runsUnavailable, setRunsUnavailable] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const runbookId = runbook?.id ?? null
  const spaceId = runbook?.spaceId
  const processId = runbook?.processId ?? null

  useEffect(() => {
    if (!projectId || !runbookId || !processId) {
      setStepCount(0)
      setSteps([])
      setProcessLoading(false)
      setProcessUnavailable(false)
      return
    }

    let active = true
    setProcessLoading(true)
    setProcessUnavailable(false)
    setStepCount(null)
    setSteps([])
    void getDeploymentSteps({
      processId,
      projectId,
      runbookId,
      pageIndex: 1,
      pageSize: 500,
    }).then((response) => {
      if (!active) return
      setStepCount(response.count ?? response.steps?.length ?? 0)
      setSteps([...(response.steps ?? [])].sort((a, b) => a.stepOrder - b.stepOrder).map((step) => step.name))
    }).catch(() => {
      if (active) setProcessUnavailable(true)
    }).finally(() => {
      if (active) setProcessLoading(false)
    })

    return () => {
      active = false
    }
  }, [processId, projectId, reloadKey, runbookId])

  useEffect(() => {
    if (!projectId || !runbookId || !spaceId || !historyKey) return

    let active = true
    setRunsUnavailable(false)
    setHistory(null)
    void getRunbookRuns(runbookId, projectId, spaceId, pageIndex)
      .then((response) => {
        if (!active) return
        setHistory(response)
      })
      .catch(() => {
        if (!active) return
        setHistory({ runs: EMPTY_RUNS, count: 0 })
        setRunsUnavailable(true)
      })

    return () => {
      active = false
    }
  }, [projectId, reloadKey, runbookId, spaceId, historyKey, pageIndex])

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1)
  }, [])

  return {
    stepCount,
    steps,
    processId,
    hasProcess: stepCount != null && stepCount > 0,
    runs: history?.runs ?? EMPTY_RUNS,
    runCount: history?.count ?? 0,
    loading: processLoading || (historyKey != null && history == null),
    processLoading,
    processUnavailable,
    runsLoading: historyKey != null && history == null,
    runsUnavailable,
    reload,
  }
}
