import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useSpace } from 'contexts/SpaceContext'
import type { ProjectDto } from 'pages/apis/project'
import { resolveProjectByRouteName } from './shared'

export function useProjectRunbookContext() {
  const { spaceId = 'Spaces-1', projectName } = useParams<{ spaceId: string; projectName: string }>()
  const { space } = useSpace()
  const scope = `${space.id}:${projectName ?? ''}`
  const [result, setResult] = useState<{ scope: string; project: ProjectDto | null; error: string | null }>()

  useEffect(() => {
    if (!projectName) return

    let active = true

    void resolveProjectByRouteName(projectName, space.id)
      .then((resolved) => {
        if (!active) return
        setResult({ scope, project: resolved, error: resolved ? null : 'Project not found.' })
      })
      .catch(() => {
        if (!active) return
        setResult({ scope, project: null, error: 'Failed to load project.' })
      })

    return () => {
      active = false
    }
  }, [projectName, scope, space.id])

  const current = result?.scope === scope ? result : undefined
  return {
    spaceId,
    projectName,
    project: current?.project ?? null,
    loading: Boolean(projectName && !current),
    error: current?.error ?? null,
  }
}
