import { useState } from 'react'
import { Alert, Modal } from 'antd'
import { deleteApiKey, type ApiKeyItem, type ApiKeySource } from 'pages/apis/apiKey'
import { apiErrorCode, apiErrorMessage, permissionDeniedMessage } from 'utils/apiErrors'
import { keyTitle } from './apiKeyModel'

interface DeleteApiKeyDialogProps {
  apiKey: ApiKeyItem | null
  source: ApiKeySource
  onCancel: () => void
  onDeleted: () => void
  /** The key was already gone (404): the caller refreshes and says so. */
  onGone: () => void
}

function failureText(error: unknown): string {
  if (apiErrorCode(error) === 403) return permissionDeniedMessage(error)

  return apiErrorMessage(error, 'Failed to delete the API key.')
}

export function DeleteApiKeyDialog({ apiKey, source, onCancel, onDeleted, onGone }: DeleteApiKeyDialogProps) {
  const [deleting, setDeleting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const close = () => {
    if (deleting) return
    setFailure(null)
    onCancel()
  }

  const confirm = async () => {
    if (!apiKey) return

    try {
      setDeleting(true)
      setFailure(null)
      await deleteApiKey(source, apiKey)
      onDeleted()
    } catch (error) {
      if (apiErrorCode(error) === 404) onGone()
      else setFailure(failureText(error))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Modal
      open={apiKey != null}
      title="Delete API Key"
      onCancel={close}
      destroyOnHidden
      footer={[
        <button key="cancel" type="button" className="sq-btn sq-btn-neutral" onClick={close} disabled={deleting}>Cancel</button>,
        <button key="delete" type="button" className="sq-btn sq-btn-destructive" disabled={deleting} aria-busy={deleting} onClick={() => void confirm()}>
          {deleting ? <span className="sq-btn-spinner" aria-hidden="true" /> : null}
          Delete
        </button>,
      ]}
    >
      <p className="mt-1 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">
        Are you sure you want to delete the API Key <strong className="text-[var(--sq-text-primary)]">{apiKey ? keyTitle(apiKey) : ''}</strong>?
      </p>
      {failure ? <Alert type="error" showIcon message={failure} /> : null}
    </Modal>
  )
}
