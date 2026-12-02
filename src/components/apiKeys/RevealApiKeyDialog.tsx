import { useEffect, useState } from 'react'
import { Alert, Button, Input, Modal, message } from 'antd'
import { CheckOutlined, CopyOutlined } from '@ant-design/icons'

const COPIED_FEEDBACK_MS = 2000

interface RevealApiKeyDialogProps {
  /** The raw key, held only by the caller's component state while this dialog is open. */
  apiKey: string | null
  onClose: () => void
}

export function RevealApiKeyDialog({ apiKey, onClose }: RevealApiKeyDialogProps) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS)
    return () => window.clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    if (apiKey == null) setCopied(false)
  }, [apiKey])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(apiKey ?? '')
      setCopied(true)
    } catch {
      message.error('Could not copy. Select the key and copy it manually.')
    }
  }

  return (
    <Modal
      open={apiKey != null}
      title="API Key Generated"
      onCancel={onClose}
      maskClosable={false}
      // No closing animation: antd freezes a closing modal's content until its animation ends, which would keep the
      // key in the DOM after Close. Without one, the content is destroyed the moment the dialog closes.
      transitionName=""
      maskTransitionName=""
      destroyOnHidden
      footer={[<Button key="close" type="primary" onClick={onClose}>Close</Button>]}
    >
      <div className="space-y-3 pt-1">
        <div className="text-sm text-slate-700">Your new API key is:</div>
        <div className="flex items-center gap-2">
          <Input
            aria-label="New API key"
            readOnly
            value={apiKey ?? ''}
            className="font-mono"
            onFocus={(event) => event.target.select()}
          />
          <Button icon={copied ? <CheckOutlined /> : <CopyOutlined />} onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <Alert
          type="warning"
          showIcon
          message="API keys cannot be retrieved once they are created. Make sure you save this key in a safe place like a password management tool."
        />
      </div>
    </Modal>
  )
}
