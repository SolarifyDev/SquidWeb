import { useState, type ReactNode } from 'react'
import { message } from 'antd'
import type { ApiKeyItem, ApiKeySource } from 'pages/apis/apiKey'
import { CreateApiKeyDialog } from './CreateApiKeyDialog'
import { DeleteApiKeyDialog } from './DeleteApiKeyDialog'
import { RevealApiKeyDialog } from './RevealApiKeyDialog'

interface ApiKeyFlow {
  /** Opens "Generate New API Key"; a no-op for the all-keys source, which has no single owner. */
  startCreate: () => void
  startDelete: (key: ApiKeyItem) => void
  /** The create, one-time reveal and delete dialogs; render once wherever the flow is used. */
  dialogs: ReactNode
}

/**
 * The create → reveal → delete flow shared by every API-key list. The raw key of a new key lives only in this hook's
 * state while the reveal dialog is open, and is dropped the moment it closes.
 */
export function useApiKeyFlow(source: ApiKeySource, onChanged: () => void): ApiKeyFlow {
  const [creating, setCreating] = useState(false)
  const [revealedKey, setRevealedKey] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<ApiKeyItem | null>(null)

  const handleCreated = (rawKey: string) => {
    setCreating(false)
    setRevealedKey(rawKey)
    onChanged()
  }

  const handleDeleted = () => {
    setDeleting(null)
    message.success('API key deleted.')
    onChanged()
  }

  const handleGone = () => {
    setDeleting(null)
    message.warning('That API key no longer exists. The list has been refreshed.')
    onChanged()
  }

  const dialogs = (
    <>
      {source.scope !== 'all' ? <CreateApiKeyDialog open={creating} source={source} onCancel={() => setCreating(false)} onCreated={handleCreated} /> : null}
      <RevealApiKeyDialog apiKey={revealedKey} onClose={() => setRevealedKey(null)} />
      <DeleteApiKeyDialog apiKey={deleting} source={source} onCancel={() => setDeleting(null)} onDeleted={handleDeleted} onGone={handleGone} />
    </>
  )

  return {
    startCreate: () => setCreating(source.scope !== 'all'),
    startDelete: setDeleting,
    dialogs,
  }
}
