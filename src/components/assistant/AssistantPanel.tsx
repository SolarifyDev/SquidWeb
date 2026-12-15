import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { Tooltip } from 'antd'
import { getAssistantAvailability } from 'pages/apis/assistantConversation'
import AgentIcon from './AgentIcon'
import type { AssistantActivity } from './AssistantDrawer'
import './assistantHeader.css'

const AssistantDrawer = lazy(() => import('./AssistantDrawer'))

const IDLE_ACTIVITY: AssistantActivity = { awaitingCount: 0, running: false }

/**
 * The header button that opens the Squid Agent drawer. The drawer (and the markdown it renders with) loads
 * the first time it is opened. The button shows only when the server says the assistant is available: any
 * failure (an older server without the route, the network) keeps it hidden without a word.
 */
export default function AssistantPanel() {
  const [available, setAvailable] = useState(false)
  const [open, setOpen] = useState(false)
  const [everOpened, setEverOpened] = useState(false)
  const [activity, setActivity] = useState<AssistantActivity>(IDLE_ACTIVITY)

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
    setActivity((prev) => (prev.awaitingCount === next.awaitingCount && prev.running === next.running ? prev : next))
  }, [])

  if (!available) return null

  const tooltipTitle = activity.awaitingCount > 0
    ? `Squid Agent · ${activity.awaitingCount} waiting for approval`
    : activity.running
      ? 'Squid Agent · Running'
      : 'Squid Agent'

  return (
    <>
      <Tooltip title={tooltipTitle} placement="bottomRight">
        <button
          type="button"
          className="sq-asst-header-btn"
          aria-label="Squid Agent"
          aria-pressed={open}
          title={tooltipTitle}
          onClick={toggle}
        >
          <span className="sq-asst-header-icon">
            <AgentIcon className="h-[15px] w-[15px]" />
          </span>
          <span>Agent</span>
          {activity.awaitingCount > 0 ? (
            <span className="sq-asst-header-dot" data-tone="waiting" data-testid="agent-header-dot" aria-hidden />
          ) : activity.running ? (
            <span className="sq-asst-header-dot" data-tone="running" data-testid="agent-header-dot" aria-hidden />
          ) : null}
        </button>
      </Tooltip>
      {everOpened ? (
        <Suspense fallback={null}>
          <AssistantDrawer open={open} onClose={() => setOpen(false)} onActivityChange={handleActivityChange} />
        </Suspense>
      ) : null}
    </>
  )
}
