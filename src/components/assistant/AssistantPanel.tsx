import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { useSpace } from 'contexts/SpaceContext'
import { getAssistantAvailability } from 'pages/apis/assistantConversation'
import AgentIcon from './AgentIcon'
import type { AssistantActivity } from './AssistantDrawer'
import { useHeaderApprovalCount } from './useHeaderApprovalCount'
import './assistantHeader.css'

const AssistantDrawer = lazy(() => import('./AssistantDrawer'))

const IDLE_ACTIVITY: AssistantActivity = { awaitingCount: 0, running: false }

/**
 * The header button that opens the Squid Agent drawer. The drawer (and the markdown it renders with) loads
 * the first time it is opened. The button shows only when the server says the assistant is available: any
 * failure (an older server without the route, the network) keeps it hidden without a word.
 */
export default function AssistantPanel() {
  const { space } = useSpace()
  const [available, setAvailable] = useState(false)
  const [open, setOpen] = useState(false)
  const [everOpened, setEverOpened] = useState(false)
  const [drawerActivity, setDrawerActivity] = useState<AssistantActivity>(IDLE_ACTIVITY)

  // Low-frequency background check while closed so the waiting dot works before first open and clears after external approvals.
  const backgroundAwaitingCount = useHeaderApprovalCount(space.id, available && !open)

  useEffect(() => {
    let current = true

    getAssistantAvailability().then((result) => current && setAvailable(result), () => {})

    return () => { current = false }
  }, [])

  const toggle = () => {
    setEverOpened(true)
    setOpen((current) => !current)
  }

  const handleActivityChange = useCallback((next: AssistantActivity) => {
    setDrawerActivity((prev) => (prev.awaitingCount === next.awaitingCount && prev.running === next.running ? prev : next))
  }, [])

  if (!available) return null

  const awaitingCount = open ? drawerActivity.awaitingCount : backgroundAwaitingCount
  const running = drawerActivity.running

  return (
    <>
      <button
        type="button"
        className="sq-asst-header-btn"
        aria-label="Squid Agent"
        aria-pressed={open}
        onClick={toggle}
      >
        <span className="sq-asst-header-icon">
          <AgentIcon className="h-[15px] w-[15px]" />
        </span>
        <span>Agent</span>
        {awaitingCount > 0 ? (
          <span className="sq-asst-header-dot" data-tone="waiting" data-testid="agent-header-dot" aria-hidden />
        ) : running ? (
          <span className="sq-asst-header-dot" data-tone="running" data-testid="agent-header-dot" aria-hidden />
        ) : null}
      </button>
      {everOpened ? (
        <Suspense fallback={null}>
          <AssistantDrawer open={open} onClose={() => setOpen(false)} onActivityChange={handleActivityChange} />
        </Suspense>
      ) : null}
    </>
  )
}
