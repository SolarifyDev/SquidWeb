import { useRef, useState, type ReactNode } from 'react'
import { Modal } from 'antd'
import { approvePlan, rejectPlan } from 'pages/apis/planApproval'
import { ApiError } from 'utils/request'
import { approvalFailureText, type ApprovalAction } from './approvalFormat'

export type DecisionNotice = { type: 'success' | 'error'; text: string }

interface Options {
  /** Called after every answer, success or refusal: whatever the answer, what is shown must be read again. */
  onSettled: () => void
  /** Called when the server accepted the decision. */
  onDecided?: (planId: string, action: ApprovalAction) => void
}

/** Approve (after a confirmation) and reject, one at a time, with the plain-language message for each refusal. Shared by the Approvals tab and the card in the thread. */
export function useApprovalDecision({ onSettled, onDecided }: Options) {
  const [notice, setNotice] = useState<DecisionNotice | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const inFlight = useRef(false)
  const confirming = useRef(false)
  // The hook form keeps the app's theme (the static Modal.confirm cannot read it, so its primary button came out default blue).
  const [modal, holder] = Modal.useModal()

  const decide = async (planId: string, action: ApprovalAction) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusyId(planId)

    try {
      await (action === 'approve' ? approvePlan : rejectPlan)(planId)
      setNotice({ type: 'success', text: action === 'approve' ? 'Approved. The agent that asked can now apply the plan.' : 'Rejected.' })
      onDecided?.(planId, action)
    } catch (failure) {
      const status = failure instanceof ApiError ? failure.status ?? failure.code : undefined
      setNotice({ type: 'error', text: approvalFailureText(status, action, status ? '' : (failure as Error)?.message) })
    } finally {
      inFlight.current = false
      setBusyId(null)
      onSettled()
    }
  }

  // A second click while the confirm dialog is up would open a second dialog.
  const approve = (planId: string, summary?: string) => {
    if (confirming.current) return
    confirming.current = true

    modal.confirm({
      title: 'Approve this plan?',
      content: (
        <div className="flex flex-col gap-2">
          {summary ? (
            <div className="rounded-md border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--sq-text-primary)]">
              {summary}
            </div>
          ) : null}
          <div>The agent that asked can now apply exactly the operations on this card. You are approving what Squid shows, not what the agent says.</div>
        </div>
      ),
      okText: 'Approve',
      onOk: () => decide(planId, 'approve'),
      afterClose: () => { confirming.current = false },
    })
  }

  return { notice, clearNotice: () => setNotice(null), busyId, approve, reject: (planId: string) => void decide(planId, 'reject'), holder: holder as ReactNode }
}
