import { useEffect, useRef, useState } from 'react'
import { listPendingPlanApprovals } from 'pages/apis/planApproval'

/** Low-frequency poll interval used while the Squid Agent drawer is closed. */
export const HEADER_APPROVALS_POLL_MS = 45000

/**
 * Lightweight pending-approvals count poller for the header Agent button while the drawer is closed.
 * Pauses automatically while the browser tab is hidden, resets cleanly on space changes while preserving
 * the last known count across transient errors, mirrors the drawer's live count while open to prevent
 * stale flashes on close, and never imports the drawer bundle.
 */
export function useHeaderApprovalCount(spaceId: number, active: boolean, liveCount?: number): number {
  const [state, setState] = useState<{ spaceId: number; count: number }>({ spaceId, count: 0 })
  const latest = useRef(0)

  useEffect(() => {
    if (liveCount !== undefined) {
      setState({ spaceId, count: liveCount })
    }
  }, [liveCount, spaceId])

  useEffect(() => {
    latest.current += 1
    setState((prev) => (prev.spaceId === spaceId ? prev : { spaceId, count: 0 }))

    if (!active) return

    let disposed = false

    const poll = async () => {
      if (disposed || (typeof document !== 'undefined' && document.hidden)) return
      const ticket = ++latest.current

      try {
        const page = await listPendingPlanApprovals(spaceId, 50, { silentLoading: true })

        if (disposed || ticket !== latest.current) return
        setState({ spaceId, count: Math.max(page.totalCount ?? 0, page.items?.length ?? 0) })
      } catch {
        // Keep the last known good count for the same space across transient poll errors;
        // space changes already reset state synchronously to 0.
      }
    }

    const onVisibilityChange = () => {
      if (!document.hidden) void poll()
    }

    void poll()
    const timer = setInterval(() => void poll(), HEADER_APPROVALS_POLL_MS)

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange)
    }

    return () => {
      disposed = true
      clearInterval(timer)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange)
      }
    }
  }, [active, spaceId])

  return state.spaceId === spaceId ? state.count : 0
}
