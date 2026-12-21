import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, ConfigProvider, Table, type TableColumnsType } from 'antd'
import { StatusChip, type StatusTone } from 'components/listPage/ListPage'
import { usePermissions } from 'contexts/PermissionContext'
import { useSpace } from 'contexts/SpaceContext'
import {
  getProjectTriggerHistory,
  type ProjectTriggerKey,
  type ProjectTriggerPage,
  type ProjectTriggerRun,
} from 'pages/apis/projectTrigger'
import { formatTriggerDate, triggerErrorMessage, TRIGGER_PAGE_SIZE } from './projectTriggerUi'
import { TriggerSection } from './TriggerSection'
import { useTriggerTargets } from './useTriggerTargets'

const runStates: Record<string, { label: string; tone: StatusTone }> = {
  Pending: { label: 'Pending', tone: 'neutral' },
  AwaitingDispatch: { label: 'Awaiting dispatch', tone: 'info' },
  Dispatched: { label: 'Dispatched', tone: 'info' },
  Skipped: { label: 'Skipped', tone: 'neutral' },
  Failed: { label: 'Failed', tone: 'danger' },
  ReleaseCreated: { label: 'Release created', tone: 'success' },
}

const runColumns: TableColumnsType<ProjectTriggerRun> = [
  { title: 'Observed', dataIndex: 'observedAt', render: formatTriggerDate },
  { title: 'Processing completed', dataIndex: 'completedAt', render: formatTriggerDate },
  {
    title: 'Status',
    render: (_, run) => (
      <>
        <StatusChip tone={runStates[run.status]?.tone ?? 'neutral'}>
          {runStates[run.status]?.label ?? run.status}
        </StatusChip>
        {run.reason && <div className="mt-1 text-sm text-[var(--sq-text-secondary)] break-words">{run.reason}</div>}
      </>
    ),
  },
  { title: 'Attempts', dataIndex: 'attempts' },
  { title: 'Revision', dataIndex: 'revision' },
]

interface LatestRuns {
  runs: ProjectTriggerRun[]
  loading: boolean
  error: string
}

export default function ProjectTriggerHistory({ projectId, spaceId, triggerId, renderSummary }: ProjectTriggerKey & {
  renderSummary?: (summary: LatestRuns) => ReactNode
}) {
  const { projectName = '' } = useParams()
  const { space } = useSpace()
  const { hasPermission } = usePermissions()
  const [pageIndex, setPageIndex] = useState(1)
  const [result, setResult] = useState<ProjectTriggerPage<ProjectTriggerRun>>({ totalCount: 0, items: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [latestRuns, setLatestRuns] = useState<LatestRuns>({ runs: [], loading: true, error: '' })
  const [reload, setReload] = useState(0)
  const showSummary = !!renderSummary
  // A CreateRelease summary (Git / external feed) never runs against an environment or machine, so skip both the
  // Target column and the environment/machine reads it would need.
  const showTargets = !showSummary
  const { environments, machines } = useTriggerTargets(spaceId, showTargets && hasPermission('MachineView'), showTargets)
  const projectPath = `/${space.slug}/projects/${encodeURIComponent(projectName)}`
  const environmentNames = useMemo(() => new Map(environments.map(({ id, name }) => [id, name])), [environments])
  const machineNames = useMemo(() => new Map(machines.map(({ id, name }) => [id, name])), [machines])
  // Only Git runs carry a branch and commit; an empty Commit column would otherwise appear on every summary trigger.
  const showCommit = result.items.some((run) => run.triggerType === 'GitRepository' || run.gitBranch || run.gitCommit)
  const columns: TableColumnsType<ProjectTriggerRun> = [
    ...(result.items.some((run) => run.triggerType === 'Scheduled' || run.scheduledAt)
      ? [{ title: 'Scheduled', dataIndex: 'scheduledAt', render: formatTriggerDate }] : []),
    ...runColumns,
    ...(showCommit ? [{
      title: 'Commit', render: (_: unknown, run: ProjectTriggerRun) => [run.gitBranch, run.gitCommit?.slice(0, 7)].filter(Boolean).join(' / ') || '—',
    }] : []),
    ...(showTargets ? [{
      title: 'Target',
      render: (_: unknown, run: ProjectTriggerRun) => run.environmentId == null && run.machineId == null ? '—' : (
        <>
          {run.environmentId != null && <div>{environmentNames.get(run.environmentId) ?? `Environment #${run.environmentId}`}</div>}
          {run.machineId != null && <div>{machineNames.get(run.machineId) ?? `Target #${run.machineId}`}</div>}
        </>
      ),
    }] : []),
    {
      title: 'Related records',
      render: (_, run) => (
        <div className="flex flex-col gap-1 text-[var(--sq-accent-text)]">
          {run.releaseId != null && (
            <Link to={`${projectPath}/releases/by-id/${run.releaseId}`} className="hover:underline">Release #{run.releaseId}</Link>
          )}
          {run.baselineDeploymentId != null && (
            <Link to={`${projectPath}/deployments/${run.baselineDeploymentId}`} className="hover:underline">Baseline deployment #{run.baselineDeploymentId}</Link>
          )}
          {run.deploymentId != null && (
            <Link to={`${projectPath}/deployments/${run.deploymentId}`} className="hover:underline">Deployment #{run.deploymentId}</Link>
          )}
          {run.taskId != null && (
            <Link
              to={`${projectPath}/tasks/${run.taskId}${run.deploymentId == null ? '' : `?deploymentId=${run.deploymentId}`}`}
              className="hover:underline"
            >
              Task #{run.taskId}
            </Link>
          )}
        </div>
      ),
    },
  ]

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    if (showSummary && pageIndex === 1) setLatestRuns((current) => ({ ...current, loading: true, error: '' }))
    getProjectTriggerHistory({ projectId, spaceId, triggerId, pageIndex, pageSize: TRIGGER_PAGE_SIZE }, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        setResult(data)
        if (showSummary && pageIndex === 1) setLatestRuns({ runs: data.items, loading: false, error: '' })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        const problem = triggerErrorMessage(err, 'Failed to load trigger history.')
        setError(problem)
        if (showSummary && pageIndex === 1) setLatestRuns((current) => ({ ...current, loading: false, error: problem }))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [projectId, spaceId, triggerId, pageIndex, reload, showSummary])

  return (
    <>
      {renderSummary?.(latestRuns)}
      <TriggerSection
        title="Run history" headingId="trigger-history-heading" delayMs={120}
        actions={
          <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={loading} aria-busy={loading} onClick={() => {
            if (showSummary) setPageIndex(1)
            setReload((value) => value + 1)
          }}>
            Refresh history
          </button>
        }
      >
        {error ? (
          <Alert className="mx-6 my-4" type="error" showIcon message={error} />
        ) : !loading && result.items.length === 0 && result.totalCount === 0 ? (
          <p className="m-0 px-6 py-5 text-sm text-[var(--sq-text-tertiary)]">No trigger runs yet.</p>
        ) : (
          <ConfigProvider theme={{ components: { Table: { headerBorderRadius: 0 } } }}>
            <Table<ProjectTriggerRun>
              className="[&_.ant-table-cell:first-child]:!ps-6"
              size="small"
              rowKey="id"
              columns={columns}
              dataSource={result.items}
              loading={loading}
              scroll={{ x: 'max-content' }}
              locale={{ emptyText: <div className="py-6">No trigger runs yet.</div> }}
              pagination={{
                current: pageIndex,
                pageSize: TRIGGER_PAGE_SIZE,
                total: result.totalCount,
                showSizeChanger: false,
                hideOnSinglePage: true,
                onChange: setPageIndex,
              }}
            />
          </ConfigProvider>
        )}
      </TriggerSection>
    </>
  )
}
