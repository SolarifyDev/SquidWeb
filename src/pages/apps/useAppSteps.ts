import { useCallback, useEffect, useState } from 'react'
import { getAppSteps, type AppSteps } from 'pages/apis/apps'

/** The app's steps: undefined while they are read, null when that failed, as it does with a server that cannot tell. `at` is read anew with every value it gets. While they are read again they are not known: what somebody agreed to would be about those before. */
export function useAppSteps(projectId: number | null | undefined, at?: unknown): { steps: AppSteps | null | undefined; reload: () => void } {
  const [answer, setAnswer] = useState<{ key: string; steps: AppSteps | null } | null>(null)
  const [round, setRound] = useState(0)
  const key = `${projectId}/${at}/${round}`
  const reload = useCallback(() => setRound((value) => value + 1), [])

  useEffect(() => {
    if (!projectId) return
    let stopped = false
    const show = (steps: AppSteps | null) => { if (!stopped) setAnswer({ key, steps }) }
    getAppSteps(projectId).then(show, () => show(null))

    return () => { stopped = true }
  }, [projectId, key])

  return { steps: answer?.key === key ? answer.steps : undefined, reload }
}
