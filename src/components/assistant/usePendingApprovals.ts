import { useCallback, useEffect, useRef, useState } from 'react'
import { listPendingPlanApprovals, type PlanApproval } from 'pages/apis/planApproval'

export const APPROVALS_POLL_MS = 15000

/** The plans waiting for the person's approval in a space; read when `active` turns on and again every 15 seconds while it stays on. */
export function usePendingApprovals(spaceId: number, active: boolean) {
  const [items, setItems] = useState<PlanApproval[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loadedSpaceId, setLoadedSpaceId] = useState<number | null>(null)
  const latest = useRef(0)

  const reload = useCallback(async () => {
    const ticket = ++latest.current

    try {
      const page = await listPendingPlanApprovals(spaceId, 50, { silentLoading: true })

      if (ticket !== latest.current) return
      setItems(page.items)
      setError(null)
      setLoadedSpaceId(spaceId)
    } catch (failure) {
      if (ticket === latest.current) {
        setError((failure as Error)?.message || 'Failed to load pending approvals.')
        setLoadedSpaceId(spaceId)
      }
    }
  }, [spaceId])

  useEffect(() => {
    latest.current += 1
    setItems([])
    setLoadedSpaceId(null)
    if (!active) return

    void reload()
    const timer = setInterval(() => void reload(), APPROVALS_POLL_MS)

    return () => clearInterval(timer)
  }, [active, reload])

  return { items, error, loadedSpaceId, reload }
}
