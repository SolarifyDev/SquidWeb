import { useEffect, useState } from 'react'
import { Input, message, Modal } from 'antd'
import { ListRows, ResourceRow } from 'components/listPage/ListPage'
import { deleteKeptFiles, dropKeptFiles, forgetKeptFiles, getKeptFilesState, type KeptFiles, type KeptFilesState } from 'pages/apis/apps'
import { apiErrorMessage, isNotFound } from 'pages/packages/packageUi'
import { timeAgo } from './appsModel'

interface KeptFilesCardProps {
  title: string
  files: KeptFiles[]
  serverNames: Array<{ id: number; name: string }>
  /** The rows are of several apps. */
  namesApp?: boolean
  canDelete: boolean
  /** The app waits for somebody to say that they are lost. */
  canForget: boolean
  onChanged: () => void
}

/** Files Squid kept on the servers. Deleting them asks the server first what is there. */
export function KeptFilesCard({ title, files, serverNames, namesApp, canDelete, canForget, onChanged }: KeptFilesCardProps) {
  const [deleting, setDeleting] = useState<KeptFiles | null>(null)
  const serverOf = ({ machineId, machineName }: KeptFiles) => serverNames.find(({ id }) => id === machineId)?.name ?? (machineName || `server ${machineId}`)

  const forget = (kept: KeptFiles) => {
    Modal.confirm({
      title: `Are the files of ${kept.folder} lost?`,
      content: `The next version of ${kept.appName} then starts with an empty folder on ${serverOf(kept)}. Nothing on the server is deleted.`,
      okText: 'They are lost',
      okButtonProps: { danger: true },
      centered: true,
      onOk: async () => {
        try {
          await forgetKeptFiles(kept)
          message.success('Publish again to start without them.')
          onChanged()
        } catch (failure) {
          message.error(apiErrorMessage(failure, 'This could not be saved.'))
        }
      },
    })
  }

  return (
    <section className="sq-list-card mt-4" aria-label={title}>
      <h2 className="apps-heading border-b border-[var(--sq-border-hairline)] px-5 py-3.5">{title}</h2>
      <ListRows>
        {files.map((kept) => (
          <ResourceRow
            key={kept.id}
            title={namesApp ? `${kept.appName}, ${kept.folder}` : kept.folder}
            description={`On ${serverOf(kept)}, ${kept.environmentName}, kept ${timeAgo(kept.createdDate)}, in the Docker volume ${kept.volume}`}
            actions={canForget || canDelete ? (
              <>
                {canForget ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" onClick={() => forget(kept)}>They are lost</button> : null}
                {canDelete ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" aria-label={`Delete the files of ${kept.appName} in ${kept.folder} on ${serverOf(kept)}`} onClick={() => setDeleting(kept)}>Delete</button> : null}
              </>
            ) : undefined}
          />
        ))}
      </ListRows>
      {deleting ? <DeleteDialog key={deleting.id} kept={deleting} server={serverOf(deleting)} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); onChanged() }} /> : null}
    </section>
  )
}

function whatIsThere(state: KeptFilesState, server: string) {
  if (!state.exists) return `They are not on ${server} any more. Deleting takes them off this list.`
  if (state.usedBy.length > 0) return `They are in use by ${state.usedBy.join(', ')}, so they cannot be deleted now. Publish a version that keeps no folder first.`

  return `${state.size ? `${state.size} on ${server}` : `They are on ${server}`}. Once deleted, nobody can bring them back.`
}

function DeleteDialog({ kept, server, onClose, onDeleted }: { kept: KeptFiles; server: string; onClose: () => void; onDeleted: () => void }) {
  const [state, setState] = useState<KeptFilesState | null>(null)
  // Squid no longer has the server, so nobody can ask it.
  const [isGone, setIsGone] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    let stopped = false

    getKeptFilesState(kept).then((found) => { if (!stopped) setState(found) }, (error) => {
      if (stopped) return
      if (isNotFound(error)) setIsGone(true)
      else setFailure(apiErrorMessage(error, `${server} did not say what is there.`))
    })

    return () => { stopped = true }
  }, [kept, server])

  const canBeDeleted = isGone || (state !== null && state.usedBy.length === 0)

  const remove = async () => {
    setBusy(true)
    setFailure(null)

    try {
      await (isGone ? dropKeptFiles : deleteKeptFiles)(kept, typed.trim())
      message.success(isGone ? 'They are off the list.' : 'The files are deleted.')
      onDeleted()
    } catch (error) {
      setFailure(apiErrorMessage(error, 'The files could not be deleted.'))
      setBusy(false)
    }
  }

  return (
    <Modal open centered title={isGone ? `Take the files of ${kept.appName} off the list?` : `Delete the files of ${kept.appName}?`} okText={isGone ? 'Take off the list' : 'Delete for good'} okButtonProps={{ danger: true, disabled: !canBeDeleted || typed.trim() !== kept.appName, loading: busy }} cancelButtonProps={{ disabled: busy }} closable={!busy} maskClosable={!busy} keyboard={!busy} onCancel={onClose} onOk={() => void remove()}>
      <p className="m-0">Everything the app wrote to {kept.folder}.</p>
      {isGone ? <p className="mb-0 mt-2">Squid no longer has {server}, so it cannot delete them. If that server still exists, they stay on it in the Docker volume {kept.volume}.</p> : null}
      {state ? <p className="mb-0 mt-2">{whatIsThere(state, server)}</p> : failure || isGone ? null : <p className="apps-muted mb-0 mt-2" role="status">Asking {server} what is there…</p>}
      {canBeDeleted ? (
        <div className="mt-3">
          <label htmlFor="kept-files-name">Type {kept.appName} to confirm</label>
          <Input id="kept-files-name" className="mt-1" value={typed} autoComplete="off" disabled={busy} onChange={(event) => setTyped(event.target.value)} />
        </div>
      ) : null}
      {failure ? <p className="apps-error" role="alert">{failure}</p> : null}
    </Modal>
  )
}
