import React, { useEffect, useMemo, useState } from 'react'
import { CheckOutlined, ExclamationCircleFilled, FilterOutlined, LoadingOutlined, SearchOutlined } from '@ant-design/icons'
import { Input, Select } from 'antd'
import { getEnvironments } from 'pages/apis/environment'
import { type ProjectDto } from 'pages/apis/project'
import { getServerTaskList, type ServerTaskListItemDto, type ServerTaskStateValue } from 'pages/apis/serverTask'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { useParams } from 'react-router-dom'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import { ProjectPageHeader } from './ProjectPageHeader'

type TabKey = 'all' | 'running' | 'waiting' | 'needsApproval' | 'completed'

interface ProjectTaskRow extends ServerTaskListItemDto {
  environmentName: string
}

const PAGE_SIZE = 30
const RUNNING_STATES = new Set(['executing', 'cancelling'])
const WAITING_STATES = new Set(['pending'])
const TASK_STATE_OPTIONS: Array<'all' | ServerTaskStateValue> = [
  'all',
  'Pending',
  'Executing',
  'Paused',
  'Cancelling',
  'Success',
  'Failed',
  'Cancelled',
  'TimedOut',
]

function toOrdinal(day: number): string {
  const mod10 = day % 10
  const mod100 = day % 100
  if (mod10 === 1 && mod100 !== 11) return `${day}st`
  if (mod10 === 2 && mod100 !== 12) return `${day}nd`
  if (mod10 === 3 && mod100 !== 13) return `${day}rd`
  return `${day}th`
}

function formatTaskDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const month = date.toLocaleDateString('en-US', { month: 'long' })
  return `${month} ${toOrdinal(date.getDate())} ${date.getFullYear()}`
}

function formatLongDateTime(iso: string | null | undefined): string {
  if (!iso) return '-'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso

  try {
    return date.toLocaleString(undefined, {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZoneName: 'shortOffset',
    })
  } catch {
    return date.toLocaleString()
  }
}

function formatDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  if (safe < 60) return `${safe} seconds`
  const minutes = Math.round(safe / 60)
  return minutes === 1 ? '1 minute' : `${minutes} minutes`
}

function normalizeState(state: string) {
  return state.trim().toLowerCase()
}

function isNeedsApprovalState(state: string, hasPendingInterruptions: boolean) {
  const normalized = normalizeState(state)
  return hasPendingInterruptions || normalized.includes('approval') || normalized.includes('manual') || normalized === 'paused'
}

function matchesTab(row: ProjectTaskRow, tab: Exclude<TabKey, 'all'>) {
  const normalized = normalizeState(row.state)
  if (tab === 'running') return RUNNING_STATES.has(normalized)
  if (tab === 'waiting') return WAITING_STATES.has(normalized)
  if (tab === 'needsApproval') return isNeedsApprovalState(row.state, row.hasPendingInterruptions)
  return Boolean(row.isCompleted)
}

function getStatusStyles(state: string, hasWarningsOrErrors: boolean) {
  const normalized = normalizeState(state)

  if (normalized === 'success') {
    if (hasWarningsOrErrors) {
      return {
        text: 'Success',
        dotClass: 'bg-amber-500',
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      }
    }
    return {
      text: 'Success',
      dotClass: 'bg-emerald-500',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    }
  }

  if (RUNNING_STATES.has(normalized)) {
    return {
      text: 'Running',
      dotClass: 'bg-blue-500',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    }
  }

  if (WAITING_STATES.has(normalized) || normalized === 'paused') {
    return {
      text: state,
      dotClass: 'bg-slate-400',
      badgeClass: 'bg-slate-50 text-slate-700 border-slate-200',
    }
  }

  return {
    text: state,
    dotClass: 'bg-rose-500',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  }
}

const ProjectTasks: React.FC = () => {
  const { projectName } = useParams<{ projectName: string }>()

  const [project, setProject] = useState<ProjectDto | null>(null)
  const [environmentNameById, setEnvironmentNameById] = useState<Map<number, string> | null>(null)
  const [loading, setLoading] = useState(false)
  const [tasks, setTasks] = useState<ServerTaskListItemDto[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const { project: contextProject } = useProjectContext()
  const [activeTab, setActiveTab] = useState<TabKey>('all')
  const [selectedState, setSelectedState] = useState<'all' | ServerTaskStateValue>('all')
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)
  const [selectedEnvironment, setSelectedEnvironment] = useState<'all' | number>('all')
  const [warningsOnly, setWarningsOnly] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    if (!projectName) {
      setProject(null)
      setTasks([])
      setTotalCount(0)
      setEnvironmentNameById(new Map())
      return
    }

    let cancelled = false
    setLoading(true)

    ;(async () => {
      try {
        const foundProject = await resolveActiveProject(projectName, contextProject)
        if (cancelled) return

        setProject(foundProject)
        setTasks([])
        setTotalCount(0)
        setPage(1)

        if (!foundProject) {
          setEnvironmentNameById(new Map())
          setLoading(false)
          return
        }

        const environmentsRes = await getEnvironments({ pageSize: 1000, spaceId: foundProject.spaceId }).catch(() => ({ environments: [] }))
        if (cancelled) return

        const nextEnvironmentNameById = new Map(
          (environmentsRes.environments ?? []).map((environment) => [environment.id, environment.name]),
        )
        setEnvironmentNameById(nextEnvironmentNameById)
      } catch {
        if (cancelled) return
        setEnvironmentNameById(new Map())
        setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [projectName])

  useEffect(() => {
    if (!project) return

    let cancelled = false
    setLoading(true)

    ;(async () => {
      try {
        const response = await getServerTaskList({
          projectId: project.id,
          state: selectedState === 'all' ? undefined : selectedState,
          pageIndex: page,
          pageSize: PAGE_SIZE,
        })
        if (cancelled) return

        const nextTasks = (response.items ?? []).slice().sort((left, right) => Date.parse(right.queueTime) - Date.parse(left.queueTime))

        setTasks(nextTasks)
        setTotalCount(Number.isFinite(response.totalCount) ? response.totalCount : nextTasks.length)
      } catch {
        if (!cancelled) {
          setTasks([])
          setTotalCount(0)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [project, selectedState, page])

  const rows = useMemo<ProjectTaskRow[]>(
    () => (environmentNameById ? tasks.map((task) => ({ ...task, environmentName: environmentNameById.get(task.environmentId) ?? `Environment ${task.environmentId}` })) : []),
    [tasks, environmentNameById],
  )

  const environmentOptions = useMemo(
    () => [{
      label: 'All environments',
      value: 'all' as const,
    }, ...Array.from(environmentNameById ?? [])
      .sort((left, right) => left[1].localeCompare(right[1]))
      .map(([id, name]) => ({ label: name, value: id }))],
    [environmentNameById],
  )

  const rowsAfterLocalFilters = useMemo(() => {
    const keyword = searchText.trim().toLowerCase()
    return rows.filter((row) => {
      if (selectedEnvironment !== 'all' && row.environmentId !== selectedEnvironment) return false
      if (warningsOnly && !row.hasWarningsOrErrors) return false
      if (keyword && !row.description.toLowerCase().includes(keyword) && !row.name.toLowerCase().includes(keyword)) return false
      return true
    })
  }, [rows, searchText, selectedEnvironment, warningsOnly])

  const tabCounts = useMemo(() => ({
    all: rowsAfterLocalFilters.length,
    running: rowsAfterLocalFilters.filter((row) => matchesTab(row, 'running')).length,
    waiting: rowsAfterLocalFilters.filter((row) => matchesTab(row, 'waiting')).length,
    needsApproval: rowsAfterLocalFilters.filter((row) => matchesTab(row, 'needsApproval')).length,
    completed: rowsAfterLocalFilters.filter((row) => matchesTab(row, 'completed')).length,
  }), [rowsAfterLocalFilters])

  const filteredRows = useMemo(() => {
    if (activeTab === 'all') return rowsAfterLocalFilters
    return rowsAfterLocalFilters.filter((row) => matchesTab(row, activeTab))
  }, [activeTab, rowsAfterLocalFilters])

  useEffect(() => {
    setPage(1)
  }, [selectedState])

  const hasLocalFilter = activeTab !== 'all' || selectedEnvironment !== 'all' || warningsOnly || searchText.trim().length > 0
  const totalPages = hasLocalFilter ? 1 : Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const pagedRows = filteredRows

  const pageNumbers = useMemo(() => {
    if (totalPages <= 8) return Array.from({ length: totalPages }, (_, index) => index + 1)
    if (currentPage <= 5) return [1, 2, 3, 4, 5, 6, 7, 8]
    if (currentPage >= totalPages - 4) return Array.from({ length: 8 }, (_, index) => totalPages - 7 + index)
    return Array.from({ length: 8 }, (_, index) => currentPage - 3 + index)
  }, [currentPage, totalPages])

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'running', label: `Running (${tabCounts.running})` },
    { key: 'waiting', label: `Waiting (${tabCounts.waiting})` },
    { key: 'needsApproval', label: `Needs Approval (${tabCounts.needsApproval})` },
    { key: 'completed', label: 'Completed' },
  ]

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <ProjectPageHeader title="Tasks" />

      <div className="flex-1 overflow-hidden">
        <div className="flex items-center overflow-x-auto border-b border-[var(--sq-border-hairline)] px-4">
          {tabs.map((tab) => {
            const active = activeTab === tab.key
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={[
                  'relative px-3.5 py-3 text-[13.5px] whitespace-nowrap border-0 bg-transparent transition-colors cursor-pointer',
                  active ? 'font-semibold text-squid-blue' : 'font-medium text-[#71717a] hover:text-[#18181b]',
                ].join(' ')}
              >
                {tab.label}
                {active ? <span className="absolute left-3 right-3 bottom-0 h-0.5 rounded-full bg-squid-blue" /> : null}
              </button>
            )
          })}
        </div>

        <div className="border-b border-black/[0.06] bg-[#fafaf9] px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <Select
              aria-label="Filter by task state"
              className="w-full sm:w-[220px]"
              value={selectedState}
              onChange={(value) => setSelectedState(value as 'all' | ServerTaskStateValue)}
              options={TASK_STATE_OPTIONS.map((state) => ({
                value: state,
                label: state === 'all' ? 'All task states' : state,
              }))}
            />

            <button
              type="button"
              className="sq-btn sq-btn-quiet sq-btn-sm"
              onClick={() => setShowAdvancedFilters((open) => !open)}
            >
              <FilterOutlined />
              <span>{showAdvancedFilters ? 'Hide filters' : 'More filters'}</span>
            </button>
          </div>

          {showAdvancedFilters ? (
            <div className="mt-3 grid gap-3 md:grid-cols-3 items-center">
              <Select
                aria-label="By environment"
                value={selectedEnvironment === 'all' ? 'all' : String(selectedEnvironment)}
                onChange={(val) => setSelectedEnvironment(val === 'all' ? 'all' : Number(val))}
                options={environmentOptions.map((option) => ({
                  value: String(option.value),
                  label: option.label,
                }))}
              />

              <Input
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Search by task name or description…"
                prefix={<SearchOutlined className="text-[#a1a1aa]" />}
                allowClear
              />

              <label className="inline-flex items-center gap-2 text-[13px] text-[#3f3f46] cursor-pointer">
                <input type="checkbox" checked={warningsOnly} onChange={(event) => setWarningsOnly(event.target.checked)} />
                Has warnings or errors
              </label>
            </div>
          ) : null}
        </div>

        {(loading || !environmentNameById) && rows.length === 0 ? (
          <CalmLoadingPlaceholder rows={3} minHeight={180} label="Loading tasks" variant="grid" />
        ) : (
          <div className="sq-data-enter flex flex-col">
            <div className="overflow-x-auto">
              <table aria-label="Tasks" className="w-full min-w-[820px] text-[13px] border-collapse">
                <thead className="bg-[#fafaf9] text-left text-[#71717a]">
                  <tr className="border-b border-black/[0.06]">
                    <th className="px-4 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em]">State</th>
                    <th className="px-4 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em]">Task</th>
                    <th className="px-4 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em]">Start Time</th>
                    <th className="px-4 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em]">Completed</th>
                    <th className="px-4 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em]">Duration</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRows.length === 0 ? (
                    <tr>
                      <td className="px-4 py-14 text-center text-[#71717a]" colSpan={5}>
                        No tasks found.
                      </td>
                    </tr>
                  ) : (
                    pagedRows.map((row) => {
                      const stateStyles = getStatusStyles(row.state, row.hasWarningsOrErrors)
                      return (
                        <tr key={row.id} className="border-b border-black/[0.05] last:border-b-0 hover:bg-[#fafaf9] transition-colors">
                          <td className="px-4 py-3 align-middle">
                            <span className={['inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium', stateStyles.badgeClass].join(' ')}>
                              <span className={['inline-block h-1.5 w-1.5 rounded-full', stateStyles.dotClass].join(' ')} />
                              <span>{stateStyles.text}</span>
                              {row.hasWarningsOrErrors ? (
                                <span className="inline-flex items-center text-amber-600" aria-label="Has warnings">
                                  <ExclamationCircleFilled />
                                </span>
                              ) : row.state.toLowerCase() === 'success' ? (
                                <span className="inline-flex items-center text-emerald-600" aria-label="Success">
                                  <CheckOutlined />
                                </span>
                              ) : RUNNING_STATES.has(normalizeState(row.state)) ? (
                                <span className="inline-flex items-center text-blue-600" aria-label="Running">
                                  <LoadingOutlined />
                                </span>
                              ) : null}
                            </span>
                          </td>
                          <td className="px-4 py-3 align-top">
                            <div className="flex flex-col gap-0.5">
                              <span className="text-[13.5px] font-medium text-[#18181b] leading-snug">{row.description}</span>
                              <span className="text-[12px] text-[#71717a]">{formatTaskDate(row.queueTime)}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 align-top text-[#52525b]">{formatLongDateTime(row.startTime ?? row.queueTime)}</td>
                          <td className="px-4 py-3 align-top text-[#52525b]">{formatLongDateTime(row.completedTime)}</td>
                          <td className="px-4 py-3 align-top text-[#52525b] tabular-nums">{formatDuration(row.durationSeconds)}</td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 ? (
              <div className="border-t border-black/[0.06] px-4 py-3">
                <div className="flex items-center justify-center gap-1">
                  <button
                    type="button"
                    className="h-7 min-w-7 px-2 rounded-lg border border-black/[0.1] bg-white text-xs text-[#3f3f46] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    onClick={() => setPage(1)}
                    disabled={currentPage === 1 || hasLocalFilter}
                    title="First page"
                  >
                    {'<<'}
                  </button>

                  {pageNumbers.map((pageNumber) => (
                    <button
                      key={pageNumber}
                      type="button"
                      className={[
                        'h-7 min-w-7 px-2 rounded-lg border text-xs cursor-pointer transition-colors',
                        pageNumber === currentPage
                          ? 'border-squid-blue bg-squid-blue text-white font-medium'
                          : 'border-black/[0.1] bg-white text-[#3f3f46] hover:bg-[#fafaf9]',
                      ].join(' ')}
                      onClick={() => setPage(pageNumber)}
                      title={String(pageNumber)}
                      disabled={hasLocalFilter}
                    >
                      {pageNumber}
                    </button>
                  ))}

                  <button
                    type="button"
                    className="h-7 min-w-7 px-2 rounded-lg border border-black/[0.1] bg-white text-xs text-[#3f3f46] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    onClick={() => setPage(totalPages)}
                    disabled={currentPage === totalPages || hasLocalFilter}
                    title="Last page"
                  >
                    {'>>'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}

export default ProjectTasks
