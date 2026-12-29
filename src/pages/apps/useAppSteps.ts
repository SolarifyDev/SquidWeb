import { useCallback, useEffect, useState } from 'react'
import { getAppSteps, type AppSteps } from 'pages/apis/apps'

/** The app's steps: undefined while they are read, null when that failed, as it does with a server that cannot tell. `at` is read anew with every value it gets. */
export function useAppSteps(projectId: number | null | undefined, at?: unknown): { steps: AppSteps | null | undefined; reload: () => void } {
  const key = `${projectId}/${at}`
  const [answer, setAnswer] = useState<{ key: string; steps: AppSteps | null } | null>(null)
  const [round, setRound] = useState(0)
  const reload = useCallback(() => setRound((value) => value + 1), [])

  useEffect(() => {
    if (!projectId) return
    let stopped = false
    const show = (steps: AppSteps | null) => { if (!stopped) setAnswer({ key, steps }) }
    getAppSteps(projectId).then(show, () => show(null))

    return () => { stopped = true }
  }, [projectId, key, round])

  return { steps: answer?.key === key ? answer.steps : undefined, reload }
}
