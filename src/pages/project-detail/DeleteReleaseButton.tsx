import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Dropdown, Modal, message, type GetRef } from 'antd'
import { DeleteOutlined, MoreOutlined } from '@ant-design/icons'
import { usePermissions } from 'contexts/PermissionContext'
import { deleteRelease, type ReleaseDto } from 'pages/apis/release'
import { ApiError } from 'utils/request'

interface DeleteReleaseButtonProps {
  release: ReleaseDto
  onDeleted: () => void
}

export default function DeleteReleaseButton({ release, onDeleted }: DeleteReleaseButtonProps) {
  const { hasPermission } = usePermissions()
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef(false)
  const cancelButtonRef = useRef<GetRef<typeof Button> | null>(null)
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
      setError(
        err instanceof ApiError && (err.code === 403 || err.status === 403)
          ? 'You do not have permission to delete this release.'
          : err instanceof Error ? err.message : 'Failed to delete release. Please try again.',
      )
      return
    } finally {
      pending.current = false
      setDeleting(false)
    }

    setOpen(false)
    message.success('Release deleted successfully')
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
        <button type="button" className="sq-btn sq-btn-secondary" aria-label={`Actions for release ${release.version}`}>
          <MoreOutlined />
        </button>
      </Dropdown>
      <Modal
        title={`Delete release ${release.version}?`}
        open={open}
        centered
        afterOpenChange={(visible) => { if (visible) cancelButtonRef.current?.focus() }}
        okText="Delete"
        okButtonProps={{ danger: true }}
        confirmLoading={deleting}
        footer={(_, { OkBtn }) => (
          <>
            <Button ref={cancelButtonRef} disabled={deleting} onClick={() => { if (!pending.current) setOpen(false) }}>Cancel</Button>
            <OkBtn />
          </>
        )}
        closable={!deleting}
        maskClosable={!deleting}
        keyboard={!deleting}
        onOk={confirmDelete}
        onCancel={() => { if (!pending.current) setOpen(false) }}
      >
        <p>This will permanently delete release {release.version}. This action cannot be undone.</p>
        {error && <Alert type="error" showIcon message={error} />}
      </Modal>
    </>
  )
}
