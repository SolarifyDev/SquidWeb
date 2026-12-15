import { useState } from 'react'
import { Button, Tag } from 'antd'
import { DownOutlined, LockOutlined, RightOutlined } from '@ant-design/icons'
import type { PlanApproval, PlanOperationSummary } from 'pages/apis/planApproval'
import { formatCountdown, requesterText, riskColor, riskLabel } from './approvalFormat'
import { formatOperationDisplay, operationHeading, useResolvedApprovalTargets, type ResolvedTargetLookups } from './approvalTargets'

function shown(value: unknown) {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function Changes({ operation }: { operation: PlanOperationSummary }) {
  const changes = operation.diff?.available ? operation.diff.changes ?? [] : []

  if (changes.length === 0) return null

  return (
    <ul className="m-0 mt-1.5 list-none p-0 text-xs text-[var(--sq-text-secondary)]">
      {changes.slice(0, 8).map((change) => (
        <li key={change.path} className="break-all font-mono">
          {change.path}: {change.isSecret ? 'secret value set' : `${shown(change.current ?? null)} -> ${shown(change.requested ?? null)}`}
        </li>
      ))}
    </ul>
  )
}

function Operation({ operation, lookups }: { operation: PlanOperationSummary; lookups: ResolvedTargetLookups }) {
  const display = formatOperationDisplay(operation, lookups)

  return (
    <li className="sq-asst-approval-op text-sm">
      <div className="flex items-start justify-between gap-2">
        <span className="break-words font-medium text-[var(--sq-text-primary)]">{display.headline}</span>
        {operation.risk != null ? <Tag color={riskColor(operation.risk)} className="!mr-0 flex-shrink-0">{riskLabel(operation.risk)}</Tag> : null}
      </div>
      {display.targetBadges.length > 0 ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5" data-testid="approval-targets">
          {display.targetBadges.map((badge) => (
            <span key={`${badge.kind}-${badge.value}`} className="sq-asst-target-chip">
              <span className="text-[var(--sq-text-tertiary)]">{badge.kind}:</span>
              <span className="font-medium">{badge.value}</span>
            </span>
          ))}
        </div>
      ) : null}
      {(operation.riskReasons ?? []).map((reason) => (
        <div key={`${reason.code}-${reason.environmentId}`} className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--sq-warning)]">
          <LockOutlined aria-hidden />
          <span>{reason.code === 'ProtectedEnvironment' ? `Touches the protected environment ${reason.environmentName ?? ''}`.trim() : reason.code}</span>
        </div>
      ))}
      {display.detailLines.map((line) => (
        <div key={line} className="mt-1 text-xs text-[var(--sq-text-secondary)]">{line}</div>
      ))}
      <Changes operation={operation} />
    </li>
  )
}

/** What a card needs: the server-built confirmation, and optionally who asked. */
export type ApprovalView = Pick<PlanApproval, 'confirmation' | 'expiresAt'> & Partial<Pick<PlanApproval, 'requester'>>

interface ApprovalCardProps {
  approval: ApprovalView
  spaceId?: number
  now: number
  busy: boolean
  onApprove: (heading?: string) => void
  onReject: () => void
  onOpenConversation?: () => void
}

/** Shows what the server built for the person to confirm: nothing on this card is made up by the client. */
export default function ApprovalCard({ approval, spaceId, now, busy, onApprove, onReject, onOpenConversation }: ApprovalCardProps) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const { confirmation } = approval
  const lookups = useResolvedApprovalTargets(spaceId, confirmation)
  const primaryHeading = operationHeading(confirmation.operations[0], lookups)
  const requester = requesterText(approval.requester)
  const expiresAt = confirmation.expiresAt ?? approval.expiresAt
  const countdown = formatCountdown(expiresAt, now)
  const secondsLeft = Math.floor((Date.parse(expiresAt) - now) / 1000)
  const urgent = countdown === 'Expired' || (Number.isFinite(secondsLeft) && secondsLeft <= 60)

  return (
    <li className="sq-asst-approval-card" data-testid="approval-card">
      <div className="mb-2 flex items-center justify-between gap-2">
        <Tag color={riskColor(confirmation.risk)} className="!mr-0">{riskLabel(confirmation.risk)} risk</Tag>
        <span className={`text-xs font-medium tabular-nums ${urgent ? 'text-[var(--sq-danger)]' : 'text-[var(--sq-text-tertiary)]'}`}>{countdown}</span>
      </div>
      {requester || onOpenConversation ? (
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--sq-text-tertiary)]">
          <span>{requester}</span>
          {onOpenConversation ? <Button type="link" size="small" className="!h-auto !p-0" onClick={onOpenConversation}>Open conversation</Button> : null}
        </div>
      ) : null}
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {confirmation.operations.map((operation) => <Operation key={operation.ref} operation={operation} lookups={lookups} />)}
      </ul>

      {detailsOpen ? (
        <div className="mt-2 rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-canvas)] p-2.5 text-xs text-[var(--sq-text-secondary)]" data-testid="approval-plan-details">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <span className="text-[var(--sq-text-tertiary)]">Plan ID</span>
            <code className="font-mono text-[11px] text-[var(--sq-text-primary)]">{confirmation.planId}</code>
          </div>
          {expiresAt ? (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-1">
              <span className="text-[var(--sq-text-tertiary)]">Expires</span>
              <span>{new Date(expiresAt).toLocaleString()}</span>
            </div>
          ) : null}
          {confirmation.operations.map((op) => (
            <div key={op.ref} className="mt-2 border-t border-[var(--sq-border-hairline)] pt-1.5">
              <div className="font-mono text-[11px] text-[var(--sq-text-primary)]">{op.operationId} <span className="text-[var(--sq-text-tertiary)]">({op.ref})</span></div>
              {op.diff && !op.diff.available && op.diff.unavailableReason ? (
                <div className="mt-0.5 text-[11px] text-[var(--sq-text-tertiary)]">{op.diff.unavailableReason}</div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Button
          size="small"
          type="text"
          icon={detailsOpen ? <DownOutlined aria-hidden /> : <RightOutlined aria-hidden />}
          aria-expanded={detailsOpen}
          className="!px-1.5 text-xs text-[var(--sq-text-secondary)]"
          onClick={() => setDetailsOpen((open) => !open)}
        >
          {detailsOpen ? 'Hide plan details' : 'Show plan details'}
        </Button>
        <div className="flex items-center gap-2">
          <Button size="small" danger disabled={busy} onClick={onReject}>Reject</Button>
          <Button size="small" type="primary" disabled={busy} onClick={() => onApprove(primaryHeading)}>Approve</Button>
        </div>
      </div>
    </li>
  )
}
