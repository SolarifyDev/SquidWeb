import { useEffect, useState } from 'react'
import { Alert } from 'antd'
import type { PlanApproval } from 'pages/apis/planApproval'
import type { ApprovalAction } from './approvalFormat'
import ApprovalCard from './ApprovalCard'
import { useApprovalDecision } from './useApprovalDecision'

interface ApprovalsTabProps {
  items: PlanApproval[]
  error: string | null
  onChanged: () => void
  /** Called when the server accepted a decision, so a card for the same plan in the thread settles too. */
  onDecided?: (planId: string, action: ApprovalAction) => void
  /** Switches to the conversation a plan came from, when it is known which. */
  onOpenConversation?: (conversationId: string) => void
  conversationOfRun?: (runId: string) => string | undefined
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)

    return () => clearInterval(timer)
  }, [active])

  return now
}

export default function ApprovalsTab({ items, error, onChanged, onDecided, onOpenConversation, conversationOfRun }: ApprovalsTabProps) {
  const now = useNow(items.length > 0)
  // Whatever the answer, the list is read again: a plan that was decided, expired or removed must not stay on screen.
  const decision = useApprovalDecision({ onSettled: onChanged, onDecided })

  const conversationOf = (approval: PlanApproval) => approval.conversationId ?? (approval.runId ? conversationOfRun?.(approval.runId) : undefined)

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto pr-0.5">
      {decision.holder}
      <div className="text-xs text-[var(--sq-text-tertiary)]">
        Pending plans across this space, including requests from MCP and API-key clients.
      </div>
      {decision.notice ? <Alert type={decision.notice.type} showIcon closable message={decision.notice.text} onClose={decision.clearNotice} /> : null}
      {error ? <Alert type="error" showIcon message={error} /> : null}
      {items.length === 0 && !error ? (
        <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-3.5 py-5 text-center text-sm text-[var(--sq-text-secondary)]">
          Nothing is waiting for your approval.
        </div>
      ) : null}
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {items.map((approval) => {
          const conversationId = conversationOf(approval)
          const firstSummary = approval.confirmation.operations[0]?.summary

          return (
            <ApprovalCard
              key={approval.planId}
              approval={approval}
              spaceId={approval.spaceId}
              now={now}
              busy={decision.busyId != null}
              onApprove={() => decision.approve(approval.planId, firstSummary)}
              onReject={() => decision.reject(approval.planId)}
              onOpenConversation={conversationId && onOpenConversation ? () => onOpenConversation(conversationId) : undefined}
            />
          )
        })}
      </ul>
    </div>
  )
}
