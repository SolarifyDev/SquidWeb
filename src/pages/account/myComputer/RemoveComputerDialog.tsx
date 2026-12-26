import { useState } from 'react'
import { Alert, Modal } from 'antd'
import { removeComputerFailureText } from 'components/assistant/assistantErrors'
import { deleteAssistantRunner, type AssistantRunner } from 'pages/apis/assistantRunner'
import { isNotFound } from 'utils/request'

interface RemoveComputerDialogProps {
  runner: AssistantRunner | null
  onCancel: () => void
  /** The computer is gone: removed now, or already gone (404). */
  onRemoved: (runner: AssistantRunner) => void
}

export function RemoveComputerDialog({ runner, onCancel, onRemoved }: RemoveComputerDialogProps) {
  const [removing, setRemoving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const close = () => {
    if (removing) return
    setFailure(null)
    onCancel()
  }

  const confirm = async () => {
    if (!runner) return

    setRemoving(true)
    setFailure(null)
    try {
      await deleteAssistantRunner(runner.id)
      onRemoved(runner)
    } catch (error) {
      if (isNotFound(error)) onRemoved(runner)
      else setFailure(removeComputerFailureText(error))
    } finally {
      setRemoving(false)
    }
  }

  return (
    <Modal
      open={runner != null}
      title="Remove computer"
      onCancel={close}
      destroyOnHidden
      footer={[
        <button key="cancel" type="button" className="sq-btn sq-btn-neutral" onClick={close} disabled={removing}>Cancel</button>,
        <button key="remove" type="button" className="sq-btn sq-btn-destructive" disabled={removing} aria-busy={removing} onClick={() => void confirm()}>
          {removing ? <span className="sq-btn-spinner" aria-hidden="true" /> : null}
          Remove
        </button>,
      ]}
    >
      <div className="space-y-3 pt-1 text-[13.5px] text-[var(--sq-text-secondary)]">
        <p className="m-0">Remove <strong className="text-[var(--sq-text-primary)]">{runner?.name}</strong>? It stops answering at once, and any answer it is working on now stops. You can connect it again later.</p>
        {failure ? <Alert type="error" showIcon message={failure} /> : null}
      </div>
    </Modal>
  )
}
