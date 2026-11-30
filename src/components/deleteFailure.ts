import { Modal, message } from 'antd'
import { apiErrorCode, apiErrorMessage } from 'utils/apiErrors'

/**
 * Reports a failed delete. A 409 means the item is still used somewhere, and the server's message names every user, so it
 * stays on screen in a dialog instead of a toast that disappears before it can be read.
 */
export function showDeleteFailure(error: unknown, fallback: string) {
  const text = apiErrorMessage(error, fallback)

  if (apiErrorCode(error) === 409) {
    Modal.error({ title: 'Still in use — not deleted', content: text, centered: true })
    return
  }

  message.error(text)
}
