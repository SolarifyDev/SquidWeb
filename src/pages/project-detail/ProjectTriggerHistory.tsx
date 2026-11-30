import { useEffect, useState } from 'react'
import { Alert, Button, Table, Tag, type TableColumnsType } from 'antd'
import {
  getProjectTriggerHistory,
  type ProjectTriggerKey,
  type ProjectTriggerPage,
  type ProjectTriggerRun,
} from 'pages/apis/projectTrigger'
import { formatTriggerDate, triggerErrorMessage, TRIGGER_PAGE_SIZE } from './projectTriggerUi'

const runStates: Record<string, { label: string; color?: string }> = {
  Pending: { label: 'Pending' },
  AwaitingDispatch: { label: 'Awaiting dispatch', color: 'blue' },
  Dispatched: { label: 'Dispatched', color: 'blue' },
  Skipped: { label: 'Skipped' },
  Failed: { label: 'Failed', color: 'red' },
  ReleaseCreated: { label: 'Release created', color: 'green' },
}

const columns: TableColumnsType<ProjectTriggerRun> = [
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
  const [pageIndex, setPageIndex] = useState(1)
  const [result, setResult] = useState<ProjectTriggerPage<ProjectTriggerRun>>({ totalCount: 0, items: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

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
