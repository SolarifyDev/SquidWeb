import { useEffect, useRef, useState } from 'react'
import { Alert, Modal } from 'antd'
import { approvePlan, rejectPlan, type PlanApproval } from 'pages/apis/planApproval'
import { ApiError } from 'utils/request'
import ApprovalCard from './ApprovalCard'
import { approvalFailureText, type ApprovalAction } from './approvalFormat'

interface ApprovalsTabProps {
  items: PlanApproval[]
  error: string | null
  onChanged: () => void
}

type Notice = { type: 'success' | 'error'; text: string }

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

export default function ApprovalsTab({ items, error, onChanged }: ApprovalsTabProps) {
  const [notice, setNotice] = useState<Notice | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const inFlight = useRef(false)
  const now = useNow(items.length > 0)
  // The hook form keeps the app's theme (the static Modal.confirm cannot read it, so its primary button came out default blue).
  const [modal, modalHolder] = Modal.useModal()

  const decide = async (approval: PlanApproval, action: ApprovalAction) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusyId(approval.planId)

    try {
      await (action === 'approve' ? approvePlan : rejectPlan)(approval.planId)
      setNotice({ type: 'success', text: action === 'approve' ? 'Approved. The agent that asked can now apply the plan.' : 'Rejected.' })
    } catch (failure) {
      const status = failure instanceof ApiError ? failure.status ?? failure.code : undefined
      setNotice({ type: 'error', text: approvalFailureText(status, action, status ? '' : (failure as Error)?.message) })
    } finally {
      inFlight.current = false
      setBusyId(null)
      // Whatever the answer, the list is read again: a plan that was decided, expired or removed must not stay on screen.
      onChanged()
    }
  }

  const confirmApprove = (approval: PlanApproval) =>
    modal.confirm({
      title: 'Approve this plan?',
      content: 'The agent that asked can now apply exactly the operations on this card. You are approving what Squid shows, not what the agent says.',
      okText: 'Approve',
      onOk: () => decide(approval, 'approve'),
    })

  return (
    <div className="flex flex-col gap-2">
      {modalHolder}
      {notice ? <Alert type={notice.type} showIcon closable message={notice.text} onClose={() => setNotice(null)} /> : null}
      {error ? <Alert type="error" showIcon message={error} /> : null}
      {items.length === 0 && !error ? <div className="text-sm text-slate-500">Nothing is waiting for your approval.</div> : null}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {items.map((approval) => (
          <ApprovalCard key={approval.planId} approval={approval} now={now} busy={busyId != null} onApprove={() => confirmApprove(approval)} onReject={() => void decide(approval, 'reject')} />
        ))}
      </ul>
    </div>
  )
}
