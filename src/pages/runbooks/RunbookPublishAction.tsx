import { useRef, useState } from 'react'
import { Alert, Modal } from 'antd'
import {
  getRunbookApiErrorDetails,
  publishRunbook,
  type RunbookApiErrorDetails,
  type RunbookDto,
  type RunbookPublishedSnapshotDto,
} from 'pages/apis/runbook'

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
      <button type="button" className="sq-btn sq-btn-secondary" disabled={disabled || denied} onClick={() => {
        setError(null)
        setOpen(true)
      }}>
        Publish draft…
      </button>
      <Modal
        open={open}
        title="Publish Runbook draft?"
        footer={null}
        width={480}
        centered
        destroyOnHidden
        maskClosable={!publishing}
        onCancel={() => {
          if (!inFlight.current) setOpen(false)
        }}
      >
        <p className="mb-4 mt-0 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">
          Create a new immutable version from the saved draft of <strong className="font-semibold text-[var(--sq-text-primary)]">{runbook.name}</strong>.
        </p>
        {error ? <Alert className="mb-4" type="error" showIcon message={error.message}
          description={error.fieldErrors.length > 0 ? (
            <ul className="mb-0">
              {error.fieldErrors.map(({ field, message }, index) => <li key={`${field}:${index}`}>{message}</li>)}
            </ul>
          ) : undefined} /> : null}
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            className="sq-btn sq-btn-neutral"
            disabled={publishing}
            onClick={() => { if (!inFlight.current) setOpen(false) }}
          >
            Cancel
          </button>
          <button
            type="button"
            aria-label="Publish"
            className={`sq-btn sq-btn-primary ${publishing ? 'is-loading' : ''}`}
            aria-busy={publishing}
            disabled={disabled || denied || publishing}
            onClick={() => void confirmPublish()}
          >
            {publishing ? <span className="sq-btn-spinner" aria-hidden="true" /> : null}
            {publishing ? 'Publishing…' : 'Publish'}
          </button>
        </div>
      </Modal>
    </>
  )
}
