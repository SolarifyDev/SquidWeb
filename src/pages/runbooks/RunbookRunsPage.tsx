import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Input, Pagination, Spin } from 'antd'
import { CheckCircleFilled, DownOutlined, FilterOutlined } from '@ant-design/icons'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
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

  return (
    <div className="flex min-h-full flex-col">
      <div className="border-b border-slate-200 px-6 sm:px-8">
        <div className="flex min-w-0 overflow-x-auto">
          {tabs.map((tab) => {
            const active = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => { setActiveTab(tab.key); changePage(1) }}
                className={[
                  'relative flex h-12 min-w-[132px] flex-shrink-0 items-center justify-center px-4 text-sm font-medium transition-colors',
                  active ? 'text-squid-blue' : 'text-slate-600 hover:text-squid-blue',
                ].join(' ')}
              >
                {tab.label}
                {active ? <span className="absolute bottom-0 left-3 right-3 h-0.5 bg-squid-blue" /> : null}
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-4 border-b border-slate-200 px-6 py-4 sm:px-8">
        <label className="flex min-w-[220px] max-w-[300px] flex-1 flex-col gap-1 text-xs text-slate-500">
          <span>Filter by task state</span>
          <div className="relative">
            <select
              className="octo-native-select text-sm"
              value={taskState}
              onChange={(event) => { setTaskState(event.target.value); changePage(1) }}
              aria-label="Filter by task state"
            >
              <option value="all">All task states</option>
              <option value="success">Success</option>
              <option value="failed">Failed</option>
              <option value="cancelled">Cancelled</option>
              <option value="timed out">Timed out</option>
              <option value="running">Running</option>
              <option value="waiting">Waiting</option>
            </select>
            <DownOutlined className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-xs text-slate-500" />
          </div>
        </label>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-1.5 text-sm text-squid-blue hover:underline"
          aria-expanded={advancedFilters}
          onClick={() => setAdvancedFilters((open) => !open)}
        >
          <FilterOutlined aria-hidden="true" />
          {advancedFilters ? 'Hide advanced filters' : 'Show advanced filters'}
        </button>
        {searchAll ? <Button size="small" disabled={loading} onClick={processState.reload}>Refresh results</Button> : null}
      </div>

      {advancedFilters ? (
        <div className="flex flex-wrap items-end gap-4 border-b border-slate-200 px-6 py-4 sm:px-8">
          <label className="flex min-w-[200px] flex-col gap-1 text-xs text-slate-500">
            Environment
            <select className="octo-native-select text-sm" value={environment} onChange={(event) => { setEnvironment(event.target.value); changePage(1) }}>
              <option value="all">All environments</option>
              {environments.map((option) => <option key={option}>{option}</option>)}
            </select>
          </label>
          <label className="flex min-w-[200px] flex-col gap-1 text-xs text-slate-500">
            Task or snapshot
            <Input value={query} onChange={(event) => { setQuery(event.target.value); changePage(1) }} allowClear />
          </label>
          <button type="button" className="pb-1 text-sm text-squid-blue hover:underline" onClick={() => {
            setQuery('')
            setEnvironment('all')
            setTaskState('all')
            setActiveTab('all')
            changePage(1)
          }}>Clear filters</button>
        </div>
      ) : null}

      {!loading && (processState.runsUnavailable || processState.runsDenied) ? (
        <div className="border-b border-slate-200 px-6 py-3 sm:px-8">
          <Alert type="warning" showIcon message={processState.runsDenied ? 'RunbookView is required to view run history.' : 'Runbook task history is currently unavailable.'}
            action={<Button size="small" onClick={processState.reload}>Retry</Button>} />
        </div>
      ) : null}

      <div className="min-h-[320px] flex-1 overflow-x-auto">
        <table className="w-full min-w-[980px] table-fixed border-collapse text-left text-sm">
          <thead className="bg-white text-slate-700">
            <tr className="border-b border-slate-200">
              <th className="w-[136px] px-6 py-3 font-semibold sm:px-8">State</th>
              <th className="w-[30%] px-4 py-3 font-semibold">Task</th>
              <th className="px-4 py-3 font-semibold">Start Time</th>
              <th className="px-4 py-3 font-semibold">Completed Time</th>
              <th className="w-[130px] px-4 py-3 font-semibold">Duration</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} className="px-6 py-16 text-center"><Spin /></td></tr>
            ) : visibleTasks.length === 0 ? (
              <tr>
                <td className="px-6 py-16 text-center text-sm text-slate-500 sm:px-8" colSpan={5}>
                  {classifiedTasks.length === 0 ? (
                    processState.runsDenied ? 'Access to run history was denied.' : processState.runsUnavailable ? 'Run history is unavailable.' : (
                      <>There are no runs for this Runbook yet. {canRun && hasPublishedRunbookVersion(runbook) ? <Link to="../run" className="text-squid-blue hover:underline">Run now</Link> : null}</>
                    )
                  ) : 'No runs match these filters.'}
                </td>
              </tr>
            ) : visibleTasks.map((task) => {
              const duration = task.end || task.live ? elapsedSeconds(task.startedAt, task.end, now) : null
              return <tr key={task.id} className="border-b border-slate-200 last:border-0 hover:bg-slate-50/70">
                <td className="px-6 py-3 align-top sm:px-8">
                  <span className={[
                    'inline-flex items-center gap-1.5 text-xs font-medium',
                    task.status.tone === 'success' ? 'text-emerald-700' : task.status.tone === 'danger' ? 'text-rose-700' : task.status.tone === 'warning' ? 'text-amber-700' : 'text-slate-600',
                  ].join(' ')}>
                    {task.status.tone === 'success' ? <CheckCircleFilled className="text-emerald-600" /> : null}
                    {task.status.label}
                  </span>
                </td>
                <td className="px-4 py-3 align-top">
                  <Link to={task.path} className="font-semibold text-squid-blue hover:underline">{task.title}</Link>
                  {task.description ? <div className="mt-0.5 text-xs text-slate-500">{task.description}</div> : null}
                </td>
                <td className="px-4 py-3 align-top text-slate-600">{formatRunbookTaskDateTime(task.start)}</td>
                <td className="px-4 py-3 align-top text-slate-600">{formatRunbookTaskDateTime(task.end)}</td>
                <td className="px-4 py-3 align-top text-slate-600">
                  {duration == null ? '—' : formatRunbookTaskDuration(duration)}
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
      {!loading && total > RUNBOOK_RUN_PAGE_SIZE ? (
        <div className="flex justify-end border-t border-slate-200 px-6 py-3 sm:px-8">
          <Pagination current={page} total={total} pageSize={RUNBOOK_RUN_PAGE_SIZE} showSizeChanger={false}
            onChange={changePage} />
        </div>
      ) : null}
    </div>
  )
}
