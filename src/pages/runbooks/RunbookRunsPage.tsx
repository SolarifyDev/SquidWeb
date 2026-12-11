import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Input, Pagination, Select } from 'antd'
import { ClockCircleOutlined, FilterOutlined, SearchOutlined } from '@ant-design/icons'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { DeploymentStatusIcon } from 'components/deployments/DeploymentStatusIcon'
import { EmptyState, ListSkeleton, StatusChip } from 'components/listPage/ListPage'
import { clampPage, pageSlice } from 'components/listPage/listModel'
import { RUNBOOK_RUN_PAGE_SIZE } from 'pages/apis/runbook'
import { elapsedSeconds } from 'pages/project-detail/deploymentTaskModel'
import { useNow } from 'pages/project-detail/deploymentTaskView'
import type { RunbookDetailOutletContext } from './RunbookDetailLayout'
import {
  classifyRunbookRun,
  formatRunbookTaskDateTime,
  formatRunbookTaskDuration,
  hasPublishedRunbookVersion,
  isActiveRunbookRun,
  parsePositiveId,
} from './shared'

type RunTab = 'all' | 'running' | 'waiting' | 'completed'

export default function RunbookRunsPage() {
  const { runbook, canRun, processState } = useOutletContext<RunbookDetailOutletContext>()
  const [activeTab, setActiveTab] = useState<RunTab>('all')
  const [taskState, setTaskState] = useState('all')
  const [advancedFilters, setAdvancedFilters] = useState(false)
  const [query, setQuery] = useState('')
  const [environment, setEnvironment] = useState('all')
  const [params, setParams] = useSearchParams()
  const requestedPage = parsePositiveId(params.get('page') ?? undefined) ?? 1
  const searchAll = advancedFilters || activeTab !== 'all' || taskState !== 'all' || query.trim() !== '' || environment !== 'all'
  const { setSearchHistory } = processState
  useEffect(() => { setSearchHistory(searchAll) }, [searchAll, setSearchHistory])
  useEffect(() => () => setSearchHistory(false), [setSearchHistory])
  const loading = processState.runsLoading || searchAll !== processState.searchingHistory
  const changePage = (next: number) => {
    const updated = new URLSearchParams(params)
    if (next === 1) updated.delete('page')
    else updated.set('page', String(next))
    if (updated.toString() !== params.toString()) setParams(updated)
  }

  const classifiedTasks = useMemo(() => processState.runs.map((run) => {
    const environmentName = run.environmentName || `Environment #${run.environmentId}`
    return {
      id: String(run.id), path: `by-id/${run.id}`, title: `Run ${runbook.name} · Version ${run.snapshotVersion}`,
      description: `${environmentName} · Task #${run.taskId}`, environment: environmentName,
      start: run.startTime ?? run.createdDate, end: run.completedTime,
      startedAt: run.startTime,
      live: isActiveRunbookRun(run.state) && !run.completedTime && Boolean(run.startTime),
      status: classifyRunbookRun(run),
    }
  }), [processState.runs, runbook.name])
  const environments = [...new Set(classifiedTasks.map((task) => task.environment).filter(Boolean))].sort()

  const tabCounts = useMemo(() => ({
    running: classifiedTasks.filter((item) => item.status.category === 'running').length,
    waiting: classifiedTasks.filter((item) => item.status.category === 'waiting').length,
  }), [classifiedTasks])

  const filteredTasks = useMemo(() => {
    let list = classifiedTasks
    if (activeTab === 'running') list = list.filter((item) => item.status.category === 'running')
    if (activeTab === 'waiting') list = list.filter((item) => item.status.category === 'waiting')
    if (activeTab === 'completed') list = list.filter((item) => item.status.category === 'completed' || item.status.category === 'failed')
    if (taskState !== 'all') list = list.filter((item) => item.status.label.toLowerCase() === taskState.toLowerCase())
    if (environment !== 'all') list = list.filter((item) => item.environment === environment)
    const text = query.trim().toLowerCase()
    if (text) list = list.filter((item) => `${item.title} ${item.description}`.toLowerCase().includes(text))
    return list
  }, [activeTab, classifiedTasks, environment, query, taskState])
  const total = searchAll ? filteredTasks.length : processState.runCount
  const page = clampPage(requestedPage, total, RUNBOOK_RUN_PAGE_SIZE)
  const visibleTasks = searchAll ? pageSlice(filteredTasks, page, RUNBOOK_RUN_PAGE_SIZE) : classifiedTasks
  const now = useNow(visibleTasks.some((task) => task.live))
  const historyUnavailable = processState.runsUnavailable || processState.runsDenied

  useEffect(() => {
    if (loading || searchAll || processState.runsUnavailable || processState.runsDenied || page === requestedPage) return
    const updated = new URLSearchParams(params)
    if (page === 1) updated.delete('page')
    else updated.set('page', String(page))
    setParams(updated, { replace: true })
  }, [loading, page, params, processState.runsDenied, processState.runsUnavailable, requestedPage, searchAll, setParams])

  const tabs: Array<{ key: RunTab; label: string }> = [
    { key: 'all', label: `All` },
    { key: 'running', label: searchAll && !loading ? `Running (${tabCounts.running})` : 'Running' },
    { key: 'waiting', label: searchAll && !loading ? `Waiting (${tabCounts.waiting})` : 'Waiting' },
    { key: 'completed', label: 'Completed' },
  ]

  const taskStateOptions = [
    { value: 'all', label: 'All task states' },
    { value: 'success', label: 'Success' },
    { value: 'failed', label: 'Failed' },
    { value: 'cancelled', label: 'Cancelled' },
    { value: 'timed out', label: 'Timed out' },
    { value: 'running', label: 'Running' },
    { value: 'waiting', label: 'Waiting' },
  ]

  return (
    <div className="sq-data-enter">
      <div role="group" aria-label="Run status" className="flex items-center overflow-x-auto border-b border-[var(--sq-border-hairline)] px-4">
        {tabs.map((tab) => {
          const active = activeTab === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => { setActiveTab(tab.key); changePage(1) }}
              aria-pressed={active}
              className={`relative whitespace-nowrap border-0 bg-transparent px-3.5 py-3 text-[13.5px] transition-colors cursor-pointer ${
                active ? 'font-semibold text-[var(--sq-accent-text)]' : 'font-medium text-[var(--sq-text-tertiary)] hover:text-[var(--sq-text-primary)]'
              }`}
            >
              {tab.label}
              {active ? <span aria-hidden="true" className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[var(--sq-accent)]" /> : null}
            </button>
          )
        })}
      </div>

      <div className="space-y-3 border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 px-6 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <Select
            aria-label="Filter by task state"
            className="w-full sm:w-[220px]"
            value={taskState}
            onChange={(value) => { setTaskState(value); changePage(1) }}
            options={taskStateOptions}
          />
          <button
            type="button"
            className="sq-btn sq-btn-quiet sq-btn-sm"
            aria-expanded={advancedFilters}
            onClick={() => setAdvancedFilters((open) => !open)}
          >
            <FilterOutlined aria-hidden="true" />
            {advancedFilters ? 'Hide advanced filters' : 'Show advanced filters'}
          </button>
          {searchAll ? (
            <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm sm:ml-auto" disabled={loading} onClick={processState.reload}>
              Refresh results
            </button>
          ) : null}
        </div>

        {advancedFilters ? (
          <div className="flex flex-wrap items-center gap-3">
            <Select
              aria-label="Environment"
              className="w-full sm:w-[220px]"
              value={environment}
              onChange={(value) => { setEnvironment(value); changePage(1) }}
              options={[
                { value: 'all', label: 'All environments' },
                ...environments.map((option) => ({ value: option, label: option })),
              ]}
            />
            <Input
              aria-label="Task or snapshot"
              className="w-full sm:w-[260px]"
              value={query}
              onChange={(event) => { setQuery(event.target.value); changePage(1) }}
              placeholder="Search by task or snapshot…"
              prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
              allowClear
            />
            <button
              type="button"
              className="sq-btn sq-btn-quiet sq-btn-sm"
              onClick={() => {
                setQuery('')
                setEnvironment('all')
                setTaskState('all')
                setActiveTab('all')
                changePage(1)
              }}
            >
              Clear filters
            </button>
          </div>
        ) : null}
      </div>

      {!loading && historyUnavailable ? (
        <div className="border-b border-[var(--sq-border-hairline)] px-6 py-3">
          <Alert type="warning" showIcon message={processState.runsDenied ? 'RunbookView is required to view run history.' : 'Runbook task history is currently unavailable.'}
            action={<Button size="small" onClick={processState.reload}>Retry</Button>} />
        </div>
      ) : null}

      {loading ? <div className="px-6 py-4"><ListSkeleton rows={3} /></div> : null}
      {!loading && !visibleTasks.length && !historyUnavailable ? (
        classifiedTasks.length ? <EmptyState icon={<SearchOutlined />} title="No runs match these filters." /> : (
          <EmptyState icon={<ClockCircleOutlined />} title="There are no runs for this Runbook yet."
            action={canRun && hasPublishedRunbookVersion(runbook) ? <Link to="../run" className="sq-btn sq-btn-secondary">Run now</Link> : undefined} />
        )
      ) : null}

      {!loading && visibleTasks.length > 0 ? <div className="overflow-x-auto">
        <table aria-label="Run history" className="w-full min-w-[720px] border-collapse text-left text-[13px]">
          <thead className="whitespace-nowrap bg-[var(--sq-bg-hover)] text-[11px] uppercase tracking-[0.06em] text-[var(--sq-text-tertiary)]">
            <tr className="border-b border-[var(--sq-border-hairline)]">
              <th scope="col" className="w-[136px] py-2.5 pl-6 pr-3 font-semibold">State</th>
              <th scope="col" className="w-[34%] px-3 py-2.5 font-semibold">Task</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Start Time</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">Completed Time</th>
              <th scope="col" className="py-2.5 pl-3 pr-6 font-semibold">Duration</th>
            </tr>
          </thead>
          <tbody>
            {visibleTasks.map((task) => {
              const duration = task.end || task.live ? elapsedSeconds(task.startedAt, task.end, now) : null
              return <tr key={task.id} className="border-b border-[var(--sq-border-hairline)] transition-colors last:border-b-0 hover:bg-[var(--sq-bg-hover)]">
                <td className="py-3 pl-6 pr-3 align-top">
                  <div className="inline-flex items-center gap-2">
                    <DeploymentStatusIcon tone={task.status.statusTone} size={18} shape="dot" title={task.status.label} />
                    <StatusChip tone={task.status.tone} dot={false}>{task.status.label}</StatusChip>
                  </div>
                </td>
                <td className="px-3 py-3 align-top [overflow-wrap:anywhere]">
                  <Link to={task.path} className="font-medium text-[var(--sq-text-primary)] hover:text-[var(--sq-accent-text)] hover:underline">{task.title}</Link>
                  <div className="mt-0.5 text-xs text-[var(--sq-text-tertiary)]">{task.description}</div>
                </td>
                <td className="whitespace-nowrap px-3 py-3 align-top tabular-nums text-[var(--sq-text-secondary)]">{formatRunbookTaskDateTime(task.start)}</td>
                <td className="whitespace-nowrap px-3 py-3 align-top tabular-nums text-[var(--sq-text-secondary)]">{formatRunbookTaskDateTime(task.end)}</td>
                <td className="whitespace-nowrap py-3 pl-3 pr-6 align-top tabular-nums text-[var(--sq-text-secondary)]">
                  {duration == null ? '—' : formatRunbookTaskDuration(duration)}
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div> : null}
      {!loading && total > RUNBOOK_RUN_PAGE_SIZE ? (
        <div className="flex justify-end border-t border-[var(--sq-border-hairline)] px-6 py-3">
          <Pagination current={page} total={total} pageSize={RUNBOOK_RUN_PAGE_SIZE} showSizeChanger={false}
            onChange={changePage} />
        </div>
      ) : null}
    </div>
  )
}
