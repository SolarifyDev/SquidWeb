import { useEffect, useRef, useState } from 'react'
import { Alert, Dropdown, Modal, message } from 'antd'
import { DeleteOutlined, MoreOutlined } from '@ant-design/icons'
import axios from 'axios'
import { usePermissions } from 'contexts/PermissionContext'
import { deleteRelease, getRelease, type ReleaseDto } from 'pages/apis/release'
import { apiErrorCode, apiErrorMessage, permissionDeniedMessage } from 'utils/apiErrors'
import { useProjectContext } from './ProjectContext'

interface DeleteReleaseButtonProps {
  release: ReleaseDto
  onDeleted: () => void
}

/** The HTTP status of an axios failure; null for the envelope errors canonical calls raise. */
function httpStatus(error: unknown): number | null {
  return axios.isAxiosError(error) && error.response ? error.response.status : null
}

function failureText(error: unknown): string {
  if (httpStatus(error) === 403 || apiErrorCode(error) === 403) return permissionDeniedMessage(error)

  return apiErrorMessage(error, 'Failed to delete release.')
}

function alreadyGone(error: unknown): boolean {
  return httpStatus(error) === 404 || apiErrorCode(error) === 404
}

function isConflict(error: unknown): boolean {
  return httpStatus(error) === 409 || apiErrorCode(error) === 409
}

export default function DeleteReleaseButton({ release, onDeleted }: DeleteReleaseButtonProps) {
  const { hasPermission } = usePermissions()
  const { mine } = useProjectContext()
  const [impact, setImpact] = useState<ReleaseDto | null>(null)
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef<number | null>(null)
  const mounted = useRef(true)
  const shownReleaseId = useRef(release.id)
  const cancelButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    mounted.current = true

    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!open) return
    let current = true
    setImpact(null)
    getRelease(release.id).then((detail) => {
      if (current) setImpact(detail)
    }).catch((err) => {
      if (current) setError(failureText(err))
    })
    return () => { current = false }
  }, [open, release.id])

  // Focus the safe action on mount, again once the open transition settles, and when Delete becomes unusable.
  useEffect(() => {
    if (open) cancelButtonRef.current?.focus()
  }, [open, blocked])

  // A different release is now shown: never leave the dialog, a stale error or a spinning button from the previous one.
  useEffect(() => {
    shownReleaseId.current = release.id
    setOpen(false)
    setBlocked(false)
    setError(null)
    setDeleting(false)
  }, [release.id])

  const canDelete = mine === null
    ? hasPermission('ReleaseDelete')
    : mine?.projectId === release.projectId && mine.permissions.some(({ permission }) => permission === 'ReleaseDelete')
  if (!canDelete) return null

  async function confirmDelete() {
    if (!impact || impact.id !== release.id || pending.current === release.id) return
    const releaseId = release.id
    pending.current = releaseId
    setDeleting(true)
    setError(null)

    try {
      await deleteRelease(impact.deploymentCount
        ? { releaseId, expectedDeploymentCount: impact.deploymentCount }
        : { releaseId })
    } catch (err) {
      // Another release is on screen now: its dialog must not inherit this failure or a redirect.
      if (!mounted.current || shownReleaseId.current !== releaseId) return
      if (alreadyGone(err)) {
        setOpen(false)
        message.info('That release was already deleted')
        onDeleted()
        return
      }
      setError(failureText(err))
      // Reopen to review the latest history before trying again.
      if (isConflict(err)) setBlocked(true)
      return
    } finally {
      if (pending.current === releaseId) pending.current = null
      if (mounted.current && shownReleaseId.current === releaseId) setDeleting(false)
    }

    // The user may have navigated away, or moved on to another release, while the request was in flight.
    if (!mounted.current || shownReleaseId.current !== releaseId) return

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
          onClick: ({ key }) => { if (key === 'delete') { setError(null); setBlocked(false); setImpact(null); setOpen(true) } },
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
        afterOpenChange={(visible) => { if (visible) cancelButtonRef.current?.focus() }}
        footer={[
          <button key="cancel" ref={cancelButtonRef} type="button" className="sq-btn sq-btn-neutral mr-2" disabled={deleting} onClick={() => { if (!deleting) setOpen(false) }}>Cancel</button>,
          <button key="delete" type="button" className="sq-btn sq-btn-destructive" disabled={deleting || blocked || !impact} aria-busy={deleting} onClick={() => void confirmDelete()}>
            {deleting ? <><span className="sq-btn-spinner" aria-hidden />Deleting…</> : 'Delete'}
          </button>,
        ]}
        closable={!deleting}
        maskClosable={!deleting}
        keyboard={!deleting}
        onCancel={() => { if (!deleting) setOpen(false) }}
      >
        <p className="mt-1 text-[13.5px] leading-6 text-[var(--sq-text-secondary)]">
          This will permanently delete release <strong className="text-[var(--sq-text-primary)]">{release.version}</strong>. This action cannot be undone.
        </p>
        {!impact && !error && <p>Checking deployment history…</p>}
        {impact?.deploymentCount != null && (
          <p>Deployments: {impact.deploymentCount}. {impact.deploymentCount > 0 && (
            <>Environments: {[...(impact.deploymentEnvironments ?? []), ...(impact.hasHiddenEnvironments ? ['restricted or unavailable environments'] : [])].join(', ')}.
              All associated deployment history, tasks and logs will be permanently deleted. Deployed applications will remain unchanged.</>
          )}</p>
        )}
        <p>Reimporting from Octopus may recreate an imported release.</p>
        {error ? <Alert type="error" showIcon message={error} /> : null}
      </Modal>
    </>
  )
}
