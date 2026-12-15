import { Button, Tag } from 'antd'
import type { PlanApproval, PlanOperationSummary } from 'pages/apis/planApproval'
import { formatCountdown, requesterText, riskColor, riskLabel } from './approvalFormat'

function shown(value: unknown) {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function Changes({ operation }: { operation: PlanOperationSummary }) {
  const changes = operation.diff?.available ? operation.diff.changes ?? [] : []

  if (changes.length === 0) return null

  return (
    <ul className="m-0 mt-1 list-none p-0 text-xs text-slate-700">
      {changes.slice(0, 8).map((change) => (
        <li key={change.path} className="break-all font-mono">
          {change.path}: {change.isSecret ? 'secret value set' : `${shown(change.current ?? null)} -> ${shown(change.requested ?? null)}`}
        </li>
      ))}
    </ul>
  )
}

function Operation({ operation }: { operation: PlanOperationSummary }) {
  return (
    <li className="rounded-md bg-slate-50 px-2 py-1.5 text-sm">
      <div className="flex items-start justify-between gap-2">
        <span className="break-words text-slate-900">{operation.summary}</span>
        {operation.risk != null ? <Tag color={riskColor(operation.risk)} className="!mr-0">{riskLabel(operation.risk)}</Tag> : null}
      </div>
      {(operation.riskReasons ?? []).map((reason) => (
        <div key={`${reason.code}-${reason.environmentId}`} className="text-xs text-amber-700">
          {reason.code === 'ProtectedEnvironment' ? `Touches the protected environment ${reason.environmentName ?? ''}`.trim() : reason.code}
        </div>
      ))}
      {(operation.details ?? []).map((line) => <div key={line} className="text-xs text-slate-600">{line}</div>)}
      <Changes operation={operation} />
    </li>
  )
}

/** What a card needs: the server-built confirmation, and optionally who asked. */
export type ApprovalView = Pick<PlanApproval, 'confirmation' | 'expiresAt'> & Partial<Pick<PlanApproval, 'requester'>>

interface ApprovalCardProps {
  approval: ApprovalView
  now: number
  busy: boolean
  onApprove: () => void
  onReject: () => void
  onOpenConversation?: () => void
}

/** Shows what the server built for the person to confirm: nothing on this card is made up by the client. */
export default function ApprovalCard({ approval, now, busy, onApprove, onReject, onOpenConversation }: ApprovalCardProps) {
  const { confirmation } = approval
  const requester = requesterText(approval.requester)
  const countdown = formatCountdown(confirmation.expiresAt ?? approval.expiresAt, now)

  return (
    <li className="list-none rounded-lg border border-slate-200 bg-white p-3" data-testid="approval-card">
      <div className="mb-2 flex items-center justify-between gap-2">
        <Tag color={riskColor(confirmation.risk)} className="!mr-0">{riskLabel(confirmation.risk)} risk</Tag>
        <span className={`text-xs ${countdown === 'Expired' ? 'text-red-600' : 'text-slate-500'}`}>{countdown}</span>
      </div>
      {requester || onOpenConversation ? (
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span>{requester}</span>
          {onOpenConversation ? <Button type="link" size="small" className="!p-0" onClick={onOpenConversation}>Open conversation</Button> : null}
        </div>
      ) : null}
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {confirmation.operations.map((operation) => <Operation key={operation.ref} operation={operation} />)}
      </ul>
      <div className="mt-3 flex justify-end gap-2">
        <Button danger disabled={busy} onClick={onReject}>Reject</Button>
        <Button type="primary" disabled={busy} onClick={onApprove}>Approve</Button>
      </div>
    </li>
  )
}
