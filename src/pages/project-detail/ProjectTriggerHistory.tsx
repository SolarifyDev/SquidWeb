import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Button, Table, Tag, type TableColumnsType } from 'antd'
import { usePermissions } from 'contexts/PermissionContext'
import { useSpace } from 'contexts/SpaceContext'
import {
  getProjectTriggerHistory,
  type ProjectTriggerKey,
  type ProjectTriggerPage,
  type ProjectTriggerRun,
} from 'pages/apis/projectTrigger'
import { formatTriggerDate, triggerErrorMessage, TRIGGER_PAGE_SIZE } from './projectTriggerUi'
import { useTriggerTargets } from './useTriggerTargets'

const runStates: Record<string, { label: string; color?: string }> = {
  Pending: { label: 'Pending' },
  AwaitingDispatch: { label: 'Awaiting dispatch', color: 'blue' },
  Dispatched: { label: 'Dispatched', color: 'blue' },
  Skipped: { label: 'Skipped' },
  Failed: { label: 'Failed', color: 'red' },
  ReleaseCreated: { label: 'Release created', color: 'green' },
}

const runColumns: TableColumnsType<ProjectTriggerRun> = [
  { title: 'Observed', dataIndex: 'observedAt', render: formatTriggerDate },
  { title: 'Processing completed', dataIndex: 'completedAt', render: formatTriggerDate },
  {
    title: 'Status',
    render: (_, run) => (
      <>
        <Tag color={runStates[run.status]?.color}>{runStates[run.status]?.label ?? run.status}</Tag>
        {run.reason && <div className="mt-1 text-sm text-slate-600 break-words">{run.reason}</div>}
      </>
    ),
  },
  { title: 'Attempts', dataIndex: 'attempts' },
  { title: 'Revision', dataIndex: 'revision' },
]

export default function ProjectTriggerHistory({ projectId, spaceId, triggerId }: ProjectTriggerKey) {
  const { projectName = '' } = useParams()
  const { space } = useSpace()
  const { hasPermission } = usePermissions()
  const { environments, machines } = useTriggerTargets(spaceId, hasPermission('MachineView'))
  const [pageIndex, setPageIndex] = useState(1)
  const [result, setResult] = useState<ProjectTriggerPage<ProjectTriggerRun>>({ totalCount: 0, items: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const projectPath = `/${space.slug}/projects/${encodeURIComponent(projectName)}`
  const environmentNames = useMemo(() => new Map(environments.map(({ id, name }) => [id, name])), [environments])
  const machineNames = useMemo(() => new Map(machines.map(({ id, name }) => [id, name])), [machines])
  const columns: TableColumnsType<ProjectTriggerRun> = [
    ...runColumns,
    ...(result.items.some((run) => run.gitBranch || run.gitCommit || run.gitRepositoryKey) ? [{
      title: 'Git source',
      key: 'git-source',
      render: (_: unknown, run: ProjectTriggerRun) => (
        <div className="max-w-xs break-all text-sm">
          {run.gitBranch && <div>Branch: {run.gitBranch}</div>}
          {run.gitCommit && <div>Commit: <code>{run.gitCommit}</code></div>}
          {run.gitRepositoryKey && <div title="Stable repository and branch identifier">Repository key: <code>{run.gitRepositoryKey}</code></div>}
        </div>
      ),
    }] : []),
    {
      title: 'Target',
      render: (_, run) => run.environmentId == null && run.machineId == null ? '—' : (
        <>
          {run.environmentId != null && <div>{environmentNames.get(run.environmentId) ?? `Environment #${run.environmentId}`}</div>}
          {run.machineId != null && <div>{machineNames.get(run.machineId) ?? `Target #${run.machineId}`}</div>}
        </>
      ),
    },
    {
      title: 'Related records',
      render: (_, run) => (
        <div className="flex flex-col gap-1 text-squid-blue">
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
    getProjectTriggerHistory({ projectId, spaceId, triggerId, pageIndex, pageSize: TRIGGER_PAGE_SIZE }, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult(data)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load trigger history.'))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [projectId, spaceId, triggerId, pageIndex, reload])

  return (
    <section aria-labelledby="trigger-history-heading" className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <h2 id="trigger-history-heading" className="m-0 text-lg font-semibold text-slate-800">Run history</h2>
        <Button onClick={() => setReload((value) => value + 1)} loading={loading}>Refresh history</Button>
      </div>
      {error ? (
        <Alert className="m-4" type="error" showIcon message={error} />
      ) : (
        <Table<ProjectTriggerRun>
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
            className: 'px-4',
            onChange: setPageIndex,
          }}
        />
      )}
    </section>
  )
}
