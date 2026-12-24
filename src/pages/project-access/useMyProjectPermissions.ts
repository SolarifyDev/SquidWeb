import { useEffect, useState } from 'react'
import { getMyProjectPermissions, type MyProjectPermissions } from 'pages/apis/projectAccess'

/** What the caller may do with the project: undefined until it is read, null when it cannot be read (a server older than the question). */
export function useMyProjectPermissions(projectId: number | null | undefined): MyProjectPermissions | null | undefined {
  const [answer, setAnswer] = useState<{ projectId: number; mine: MyProjectPermissions | null } | null>(null)

  useEffect(() => {
    if (!projectId) return

    let stopped = false
    const show = (mine: MyProjectPermissions | null) => { if (!stopped) setAnswer({ projectId, mine }) }

    getMyProjectPermissions(projectId).then(show, () => show(null))

    return () => { stopped = true }
  }, [projectId])

  return answer?.projectId === projectId ? answer?.mine : undefined
}
