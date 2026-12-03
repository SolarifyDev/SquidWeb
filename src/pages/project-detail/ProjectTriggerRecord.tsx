import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Alert, Spin } from 'antd'
import PageContainer from 'components/PageContainer'
import { getDeployment } from 'pages/apis/deployment'
import { getRelease } from 'pages/apis/release'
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
    setError('')

    const openRecord = async () => {
      const relatedReleaseId = isDeployment ? (await getDeployment(id, { tail: 1 })).deployment.releaseId : id
      if (cancelled) return
      const { version } = await getRelease(relatedReleaseId)
      if (cancelled) return

      const releasePath = `${projectPath}/releases/${encodeURIComponent(version)}`
      navigate(isDeployment ? `${releasePath}/deployments/${id}` : `${releasePath}?releaseId=${id}`, { replace: true })
    }

    openRecord().catch((err: unknown) => {
      if (!cancelled) setError(triggerErrorMessage(err, `Failed to load the ${title.toLowerCase()}.`))
    })
    return () => { cancelled = true }
  }, [id, invalidId, isDeployment, navigate, projectPath, title])

  const problem = invalidId ? `Invalid ${title.toLowerCase()} ID.` : error
  return <PageContainer title={title}>{problem ? <Alert type="error" showIcon message={problem} /> : <Spin />}</PageContainer>
}
