import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { PageErrorBoundary } from 'components/ui/PageErrorBoundary'
import { useSpace } from 'contexts/SpaceContext'
import { getAssistantAvailability, type AssistantAvailability } from 'pages/apis/assistantConversation'
import AgentIcon from './AgentIcon'
import type { AssistantActivity } from './AssistantDrawer'
import { useHeaderApprovalCount } from './useHeaderApprovalCount'
import './assistantHeader.css'

const AssistantDrawer = lazy(() => import('./AssistantDrawer'))

const IDLE_ACTIVITY: AssistantActivity = { awaitingCount: 0, running: false }

/**
 * The header button that opens the Squid Agent drawer. The drawer (and the markdown it renders with) loads
 * the first time it is opened. The button shows only when the server says the assistant is available (the built-in
 * one, a person's own computer, or either): any failure (an older server without the route, the network) keeps it
 * hidden without a word.
 */
export default function AssistantPanel() {
  const { space } = useSpace()
  const [availability, setAvailability] = useState<AssistantAvailability | null>(null)
  const [open, setOpen] = useState(false)
  const [everOpened, setEverOpened] = useState(false)
  const [drawerActivityState, setDrawerActivityState] = useState<{ spaceId: number; activity: AssistantActivity; reported: boolean }>({
    spaceId: space.id,
    activity: IDLE_ACTIVITY,
    reported: false,
  })

  const hasDrawerActivity = drawerActivityState.spaceId === space.id && drawerActivityState.reported
  const drawerActivity = hasDrawerActivity ? drawerActivityState.activity : IDLE_ACTIVITY

  const available = availability?.available === true

  // Low-frequency background check while closed so the waiting dot works before first open and clears after external approvals.
  const backgroundAwaitingCount = useHeaderApprovalCount(
    space.id,
    available && !open,
    open && hasDrawerActivity ? drawerActivity.awaitingCount : undefined,
  )

  useEffect(() => {
    let current = true

    getAssistantAvailability().then((result) => current && setAvailability(result), () => {})

    return () => { current = false }
  }, [])

  const toggle = () => {
    setEverOpened(true)
    setOpen((current) => !current)
  }

  const handleClose = useCallback(() => {
    setOpen(false)
  }, [])

  const handleActivityChange = useCallback((next: AssistantActivity) => {
    setDrawerActivityState((prev) => (
      prev.spaceId === space.id
      && prev.reported
      && prev.activity.awaitingCount === next.awaitingCount
      && prev.activity.running === next.running
        ? prev
        : { spaceId: space.id, activity: next, reported: true }
    ))
  }, [space.id])

  if (!available) return null

  const awaitingCount = open && hasDrawerActivity ? drawerActivity.awaitingCount : backgroundAwaitingCount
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
        <PageErrorBoundary part>
          <Suspense fallback={null}>
            <AssistantDrawer open={open} onClose={handleClose} onActivityChange={handleActivityChange} availability={availability ?? undefined} />
          </Suspense>
        </PageErrorBoundary>
      ) : null}
    </>
  )
}
