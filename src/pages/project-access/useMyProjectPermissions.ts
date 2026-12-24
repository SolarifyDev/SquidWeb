import { useCallback, useEffect, useState } from 'react'
import { useSpace } from 'contexts/SpaceContext'
import { getMyProjectPermissions, type MyProjectPermissions } from 'pages/apis/projectAccess'
import { ApiError } from 'utils/request'

interface MyPermissions {
  /** Undefined until it is read, null when it cannot be read: the project is not theirs to see, or the server is older than the question. */
  mine: MyProjectPermissions | null | undefined
  /** Reads it again; what is shown stays until the answer is there. */
  reload: () => void
}

const isRefused = (error: unknown) => error instanceof ApiError && (error.status === 403 || error.status === 404)

/** What the caller may do with the project in the current space. */
export function useMyProjectPermissions(projectId: number | null | undefined): MyPermissions {
  const { space } = useSpace()
  const key = `${space.id}/${projectId}`
  const [answer, setAnswer] = useState<{ key: string; mine: MyProjectPermissions | null } | null>(null)
  const [round, setRound] = useState(0)
  const reload = useCallback(() => setRound((value) => value + 1), [])

  useEffect(() => {
    if (!projectId) return

    let stopped = false

    getMyProjectPermissions(projectId).then(
      (mine) => { if (!stopped) setAnswer({ key, mine }) },
      (error) => { if (!stopped) setAnswer((shown) => (shown?.key === key && !isRefused(error) ? shown : { key, mine: null })) },
    )

    return () => { stopped = true }
  }, [projectId, key, round])

  return { mine: answer?.key === key ? answer.mine : undefined, reload }
}
