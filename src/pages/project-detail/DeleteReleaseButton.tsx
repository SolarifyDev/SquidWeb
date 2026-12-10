import { useEffect, useRef, useState } from 'react'
import { Alert, Dropdown, Modal, message } from 'antd'
import { DeleteOutlined, MoreOutlined } from '@ant-design/icons'
import { usePermissions } from 'contexts/PermissionContext'
import { deleteRelease, type ReleaseDto } from 'pages/apis/release'
import { apiErrorCode, apiErrorMessage, permissionDeniedMessage } from 'utils/apiErrors'

interface DeleteReleaseButtonProps {
  release: ReleaseDto
  onDeleted: () => void
}

function failureText(error: unknown): string {
  if (apiErrorCode(error) === 403) return permissionDeniedMessage(error)

  return apiErrorMessage(error, 'Failed to delete release.')
}

export default function DeleteReleaseButton({ release, onDeleted }: DeleteReleaseButtonProps) {
  const { hasPermission } = usePermissions()
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef(false)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (open) cancelButtonRef.current?.focus()
  }, [open])

  if (!hasPermission('ReleaseDelete')) return null

  async function confirmDelete() {
    if (pending.current) return
    pending.current = true
    setDeleting(true)
    setError(null)

    try {
      await deleteRelease({ releaseId: release.id, spaceId: release.spaceId })
    } catch (err) {
      setError(failureText(err))
      return
    } finally {
      pending.current = false
      setDeleting(false)
    }

    setOpen(false)
    message.success('Release deleted')
    onDeleted()
  }

  return (
    <>
      <Dropdown
        trigger={['click']}
        placement="bottomRight"
        menu={{
          items: [{ key: 'delete', label: 'Delete', icon: <DeleteOutlined />, danger: true }],
          onClick: ({ key }) => { if (key === 'delete') { setError(null); setOpen(true) } },
        }}
      >
        <button type="button" className="sq-btn sq-btn-icon" aria-label={`Actions for release ${release.version}`}>
          <MoreOutlined />
        </button>
      </Dropdown>
      <Modal
        title={`Delete release “${release.version}”?`}
        open={open}
        centered
        footer={[
          <button key="cancel" ref={cancelButtonRef} type="button" className="sq-btn sq-btn-neutral mr-2" disabled={deleting} onClick={() => { if (!pending.current) setOpen(false) }}>Cancel</button>,
          <button key="delete" type="button" className="sq-btn sq-btn-destructive" disabled={deleting} aria-busy={deleting} onClick={() => void confirmDelete()}>
            {deleting ? <><span className="sq-btn-spinner" aria-hidden />Deleting…</> : 'Delete'}
          </button>,
        ]}
        closable={!deleting}
        maskClosable={!deleting}
        keyboard={!deleting}
        onCancel={() => { if (!pending.current) setOpen(false) }}
      >
        <p className="mt-1 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">
          This will permanently delete release <strong className="text-[var(--sq-text-primary)]">{release.version}</strong>. This action cannot be undone.
        </p>
        {error ? <Alert type="error" showIcon message={error} /> : null}
      </Modal>
    </>
  )
}
