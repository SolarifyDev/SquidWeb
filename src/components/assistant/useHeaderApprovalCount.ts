import { useEffect, useRef, useState } from 'react'
import { listPendingPlanApprovals } from 'pages/apis/planApproval'

/** Low-frequency poll interval used while the Squid Agent drawer is closed. */
export const HEADER_APPROVALS_POLL_MS = 45000

/**
 * Lightweight pending-approvals count poller for the header Agent button while the drawer is closed.
 * Pauses automatically while the browser tab is hidden and never imports the drawer bundle.
 */
export function useHeaderApprovalCount(spaceId: number, active: boolean): number {
  const [count, setCount] = useState(0)
  const latest = useRef(0)

  useEffect(() => {
    latest.current += 1

    if (!active) return

    let disposed = false

    const poll = async () => {
      if (disposed || (typeof document !== 'undefined' && document.hidden)) return
      const ticket = ++latest.current

      try {
        const page = await listPendingPlanApprovals(spaceId)

        if (disposed || ticket !== latest.current) return
        setCount(Math.max(page.totalCount ?? 0, page.items?.length ?? 0))
      } catch {
        // Ignore background poll failures silently so the header stays calm.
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

  return count
}
