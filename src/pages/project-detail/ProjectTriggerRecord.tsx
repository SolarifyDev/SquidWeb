import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Alert } from 'antd'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { getDeployment } from 'pages/apis/deployment'
import { getRelease } from 'pages/apis/release'
import { ProjectPageHeader } from './ProjectPageHeader'
import { triggerErrorMessage } from './projectTriggerUi'

export default function ProjectTriggerRecord() {
  const { spaceId, projectName = '', deploymentId, releaseId } = useParams()
  const navigate = useNavigate()
  const isDeployment = deploymentId != null
  const id = Number(deploymentId ?? releaseId)
  const invalidId = !Number.isSafeInteger(id) || id < 1
  const title = isDeployment ? 'Deployment' : 'Release'
  const projectPath = `/${spaceId}/projects/${encodeURIComponent(projectName)}`
  const [error, setError] = useState('')

  useEffect(() => {
    if (invalidId) return
    let cancelled = false
    const controller = new AbortController()
    setError('')

    const openRecord = async () => {
      const relatedReleaseId = isDeployment
        ? (await getDeployment(id, { tail: 1 }, { signal: controller.signal })).deployment.releaseId
        : id
      if (cancelled) return
      const { version } = await getRelease(relatedReleaseId, { signal: controller.signal })
      if (cancelled) return

      const releasePath = `${projectPath}/releases/${encodeURIComponent(version)}`
      navigate(isDeployment ? `${releasePath}/deployments/${id}` : `${releasePath}?releaseId=${id}`, { replace: true })
    }

    openRecord().catch((err: unknown) => {
      if (!cancelled) setError(triggerErrorMessage(err, `Failed to load the ${title.toLowerCase()}.`))
    })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [id, invalidId, isDeployment, navigate, projectPath, title])

  const problem = invalidId ? `Invalid ${title.toLowerCase()} ID.` : error
  return (
    <div className="flex min-h-full min-w-0 flex-col sq-page-enter">
      <ProjectPageHeader title={title} />
      <div className="px-6 py-5">
        {problem
          ? <Alert type="error" showIcon message={problem} />
          : <CalmLoadingPlaceholder label={`Loading ${title.toLowerCase()}`} variant="detail" />}
      </div>
    </div>
  )
}
