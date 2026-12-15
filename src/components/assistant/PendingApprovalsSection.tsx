import { useEffect, useState } from 'react'
import { Alert } from 'antd'
import { ClockCircleOutlined, DownOutlined, RightOutlined } from '@ant-design/icons'
import type { PlanApproval } from 'pages/apis/planApproval'
import ApprovalCard from './ApprovalCard'
import { formatCountdown, requesterText } from './approvalFormat'
import { operationHeading } from './approvalTargets'
import { useApprovalDecision } from './useApprovalDecision'

/**
 * Returns true for approvals originating outside the built-in Squid Agent conversation
 * (e.g. MCP / API-key clients such as Claude Code, or approvals not bound to a conversation run).
 */
export function isExternalApproval(approval: PlanApproval): boolean {
  const origin = String(approval.requester?.origin ?? '').toLowerCase()
  const isAssistant = origin === '3' || origin === 'assistant' || Boolean(approval.runId) || Boolean(approval.conversationId)

  return !isAssistant
}

interface PendingApprovalsSectionProps {
  items: PlanApproval[]
  error: string | null
  onChanged: () => void
  onDecided?: (planId: string, action: 'approve' | 'reject') => void
  onOpenConversation?: (conversationId: string) => void
  conversationOfRun?: (runId: string) => string | undefined
}

/**
 * Compact "Waiting for you (n)" section shown at the top of the conversation sidebar for
 * external approvals (MCP / API-key clients). Clicking any entry expands the full ApprovalCard.
 */
export default function PendingApprovalsSection({
  items,
  error,
  onChanged,
  onDecided,
  onOpenConversation,
  conversationOfRun,
}: PendingApprovalsSectionProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const decision = useApprovalDecision({ onSettled: onChanged, onDecided })

  useEffect(() => {
    if (items.length === 0) return
    const timer = setInterval(() => setNow(Date.now()), 1000)

    return () => clearInterval(timer)
  }, [items.length])

  useEffect(() => {
    if (expandedId && !items.some((item) => item.planId === expandedId)) {
      setExpandedId(null)
    }
  }, [expandedId, items])

  if (items.length === 0 && !error && !decision.notice) return null

  return (
    <section className="sq-asst-waiting-section" aria-label="Waiting for your approval" data-testid="waiting-approvals-section">
      {items.length > 0 ? (
        <div className="sq-asst-waiting-header">
          <span className="sq-asst-waiting-dot" aria-hidden />
          <span>Waiting for you ({items.length})</span>
        </div>
      ) : null}

      {decision.holder}
      {decision.notice ? (
        <Alert
          className="mb-1.5"
          type={decision.notice.type}
          showIcon
          closable
          message={decision.notice.text}
          onClose={decision.clearNotice}
        />
      ) : null}
      {error ? <Alert className="mb-1.5" type="error" showIcon message={error} /> : null}

      {items.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {items.map((item) => {
            const expanded = expandedId === item.planId
            const firstOp = item.confirmation?.operations?.[0]
            const heading = operationHeading(firstOp) || firstOp?.summary?.trim() || firstOp?.operationId || 'Pending approval'
            const requesterLabel = requesterText(item.requester)
            const timeLeft = formatCountdown(item.expiresAt, now)
            const conversationId = item.conversationId ?? (item.runId ? conversationOfRun?.(item.runId) : undefined)

            return (
              <li key={item.planId} className="list-none">
                <button
                  type="button"
                  aria-expanded={expanded}
                  className="sq-asst-waiting-row"
                  data-expanded={expanded ? 'true' : undefined}
                  onClick={() => setExpandedId(expanded ? null : item.planId)}
                >
                  <span className="mt-0.5 flex-shrink-0 text-[10px] text-[var(--sq-text-tertiary)]" aria-hidden>
                    {expanded ? <DownOutlined /> : <RightOutlined />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-[var(--sq-text-primary)]">{heading}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--sq-text-tertiary)]">
                      {requesterLabel ? <span className="truncate">{requesterLabel}</span> : null}
                      {requesterLabel && timeLeft ? <span aria-hidden>·</span> : null}
                      {timeLeft ? (
                        <span className="inline-flex flex-shrink-0 items-center gap-0.5 tabular-nums">
                          <ClockCircleOutlined className="text-[10px]" aria-hidden />
                          <span>{timeLeft}</span>
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>

                {expanded ? (
                  <div className="mt-1.5">
                    <ul className="m-0 list-none p-0">
                      <ApprovalCard
                        approval={item}
                        spaceId={item.spaceId}
                        now={now}
                        busy={decision.busyId != null}
                        onApprove={(resolvedHeading) => decision.approve(item.planId, resolvedHeading ?? heading)}
                        onReject={() => decision.reject(item.planId)}
                        onOpenConversation={conversationId && onOpenConversation ? () => onOpenConversation(conversationId) : undefined}
                      />
                    </ul>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
    </section>
  )
}
