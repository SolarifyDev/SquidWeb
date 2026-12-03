import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Button, Descriptions, Spin, Tag } from 'antd'
import PageContainer from 'components/PageContainer'
import { useSpace } from 'contexts/SpaceContext'
import { getServerTaskDetails, type ServerTaskActivityNodeDto, type ServerTaskDetailsDto } from 'pages/apis/serverTask'
import { formatTriggerDate, triggerErrorMessage } from './projectTriggerUi'

function TaskActivity({ node }: { node: ServerTaskActivityNodeDto }) {
  return (
    <details className="rounded border border-slate-200 bg-white px-3 py-2" open={node.nodeType === 'Task' || node.parentId == null}>
      <summary className="cursor-pointer text-sm font-semibold text-slate-700">{node.name}</summary>
      <div className="mt-2 space-y-2">
        {node.logElements.map((entry) => (
          <div key={entry.id} className="whitespace-pre-wrap break-words font-mono text-sm text-slate-700">
            {entry.messageText}
            {entry.detail && <div className="text-slate-500">{entry.detail}</div>}
          </div>
        ))}
        {node.children.map((child) => <TaskActivity key={child.id} node={child} />)}
      </div>
    </details>
  )
}

function TaskDetail({ taskId, basePath, deploymentId }: { taskId: number; basePath: string; deploymentId: number }) {
  const [details, setDetails] = useState<ServerTaskDetailsDto | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    getServerTaskDetails(taskId, { tail: 500 }, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setDetails(data) })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(triggerErrorMessage(err, 'Failed to load task details.'))
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [taskId, reload])

  const task = details?.task
  const activityLogs = details?.activityLogs ?? []
  return (
    <PageContainer
      title={task?.description || task?.name || `Task #${taskId}`}
      actions={<Button onClick={() => setReload((value) => value + 1)} loading={loading}>Refresh task</Button>}
    >
      {error ? <Alert type="error" showIcon message={error} /> : !task ? <Spin /> : (
        <div className="space-y-5">
          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }}>
              <Descriptions.Item label="State"><Tag>{task.state}</Tag></Descriptions.Item>
              <Descriptions.Item label="Started">{formatTriggerDate(task.startTime)}</Descriptions.Item>
              <Descriptions.Item label="Completed">{formatTriggerDate(task.completedTime)}</Descriptions.Item>
            </Descriptions>
            {task.errorMessage && <Alert type="error" showIcon message={task.errorMessage} className="mt-4" />}
            {Number.isSafeInteger(deploymentId) && deploymentId > 0 && (
              <Link to={`${basePath}/deployments/${deploymentId}`} className="mt-3 inline-block text-squid-blue hover:underline">
                Open deployment and task controls
              </Link>
            )}
          </section>
          <section aria-labelledby="task-log-heading" className="space-y-2">
            <h2 id="task-log-heading" className="m-0 text-lg font-semibold text-slate-900">Task log</h2>
            {activityLogs.length
              ? activityLogs.map((node) => <TaskActivity key={node.id} node={node} />)
              : <p className="text-sm text-slate-600">No activity logged yet.</p>}
          </section>
        </div>
      )}
    </PageContainer>
  )
}

export default function ProjectTaskDetail() {
  const { projectName = '', taskId: taskIdParam } = useParams()
  const { space } = useSpace()
  const [searchParams] = useSearchParams()
  const taskId = Number(taskIdParam)
  if (!Number.isSafeInteger(taskId) || taskId < 1) {
    return <PageContainer title="Task"><Alert type="error" showIcon message="Invalid task ID." /></PageContainer>
  }
  const basePath = `/${space.slug}/projects/${encodeURIComponent(projectName)}`
  return <TaskDetail key={`${basePath}/${taskId}`} taskId={taskId} basePath={basePath} deploymentId={Number(searchParams.get('deploymentId'))} />
}
