import { useRef, useState } from 'react'
import { Alert, Modal } from 'antd'
import {
  getRunbookApiErrorDetails,
  publishRunbook,
  type RunbookApiErrorDetails,
  type RunbookDto,
  type RunbookPublishedSnapshotDto,
} from 'pages/apis/runbook'
import { OUTLINE_BLUE_CLASS } from './RunbookPageShell'

interface RunbookPublishActionProps {
  runbook: RunbookDto
  disabled: boolean
  onPublished: (snapshot: RunbookPublishedSnapshotDto) => void
}

export default function RunbookPublishAction({ runbook, disabled, onPublished }: RunbookPublishActionProps) {
  const [open, setOpen] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [error, setError] = useState<RunbookApiErrorDetails | null>(null)
  const [denied, setDenied] = useState(false)
  const inFlight = useRef(false)

  const confirmPublish = async () => {
    if (disabled || denied || inFlight.current) return

    inFlight.current = true
    setPublishing(true)
    setError(null)
    try {
      const snapshot = await publishRunbook({
        id: runbook.id,
        projectId: runbook.projectId,
        spaceId: runbook.spaceId,
      })
      onPublished(snapshot)
      setOpen(false)
    } catch (caught) {
      const details = getRunbookApiErrorDetails(caught)
      setDenied(details.status === 403)
      setError(details)
    } finally {
      inFlight.current = false
      setPublishing(false)
    }
  }

  return (
    <>
      <button type="button" className={OUTLINE_BLUE_CLASS} disabled={disabled || denied} onClick={() => {
        setError(null)
        setOpen(true)
      }}>
        Publish draft…
      </button>
      <Modal
        open={open}
        title="Publish Runbook draft?"
        okText="Publish"
        confirmLoading={publishing}
        okButtonProps={{ 'aria-label': 'Publish', disabled: disabled || denied || publishing }}
        cancelButtonProps={{ disabled: publishing }}
        onOk={() => void confirmPublish()}
        onCancel={() => {
          if (!inFlight.current) setOpen(false)
        }}
        centered
      >
        <p>Create a new version from the saved draft of {runbook.name}.</p>
        {error ? <Alert type="error" showIcon message={error.message}
          description={error.fieldErrors.length > 0 ? (
            <ul className="mb-0">
              {error.fieldErrors.map(({ field, message }, index) => <li key={`${field}:${index}`}>{message}</li>)}
            </ul>
          ) : undefined} /> : null}
      </Modal>
    </>
  )
}
