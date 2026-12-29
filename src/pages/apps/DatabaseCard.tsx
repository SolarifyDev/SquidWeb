import { useState } from 'react'
import { Input, message, Modal } from 'antd'
import { ListRows, ResourceRow, StatusChip } from 'components/listPage/ListPage'
import { backUpDatabase, deleteDatabase, dropDatabase, forgetDatabase, restoreDatabase, type AppDatabase, type DatabaseWork } from 'pages/apis/apps'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { timeAgo } from './appsModel'
import { isWorking } from './useDatabases'

interface DatabaseCardProps {
  title: string
  databases: AppDatabase[]
  serverNames: Array<{ id: number; name: string }>
  /** Of deleted apps: they are only kept, and nothing is done with them but deleting. */
  isLeft?: boolean
  canBackUp: boolean
  canRestore: boolean
  canDelete: boolean
  /** The app waits for somebody to say that its data is lost or not needed. */
  canForget: boolean
  onChanged: () => void
}

/** A little one is at least 1 KB: nothing is never what a backup holds. */
export function sizeText(bytes: number | null | undefined) {
  if (!bytes) return ''

  const [size, unit] = ([[1024 ** 3, 'GB'], [1024 ** 2, 'MB'], [1024, 'KB']] as const).find(([limit]) => bytes >= limit) ?? [1024, 'KB']

  return `${(Math.max(bytes, 1024) / size).toLocaleString('en', { maximumFractionDigits: 1 })} ${unit}`
}

const NAMES: Record<string, { working: string; done: string; failed: string }> = {
  backup: { working: 'Backing up', done: 'Backup', failed: 'Backup failed' },
  restore: { working: 'Restoring', done: 'Restored', failed: 'Restoring failed' },
  delete: { working: 'Deleting', done: 'Deleted', failed: 'Deleting failed' },
}

const TONES = { working: 'info', done: 'success', failed: 'danger' } as const

/** The time in the reader's own zone; the server says the hour in UTC. */
function hourText(hour: number) {
  const at = new Date()
  at.setUTCHours(hour, 0, 0, 0)

  return at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

const momentText = (date: string) => new Date(date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

/** The databases Squid made, with their backups. */
export function DatabaseCard({ title, databases, serverNames, isLeft, canBackUp, canRestore, canDelete, canForget, onChanged }: DatabaseCardProps) {
  const [deleting, setDeleting] = useState<AppDatabase | null>(null)
  const [busy, setBusy] = useState(false)
  const serverOf = ({ machineId, machineName }: AppDatabase) => serverNames.find(({ id }) => id === machineId)?.name ?? (machineName || `server ${machineId}`)

  const begin = async (action: () => Promise<unknown>, refused: string) => {
    setBusy(true)

    try {
      await action()
      onChanged()
    } catch (failure) {
      message.error(apiErrorMessage(failure, refused))
    } finally {
      setBusy(false)
    }
  }

  const restore = (database: AppDatabase, work: DatabaseWork) => {
    Modal.confirm({
      title: `Restore the ${database.environmentName} database to ${momentText(work.createdDate)}?`,
      content: `Everything ${database.appName} wrote since then goes out of use. Squid first backs up what is there now, so you can come back to it. The app loses its database for a moment, and what it writes while this runs is only in the data of now.`,
      okText: 'Restore',
      okButtonProps: { danger: true },
      centered: true,
      onOk: () => begin(() => restoreDatabase(database, work), 'Restoring could not be started.'),
    })
  }

  const forget = (database: AppDatabase) => {
    Modal.confirm({
      title: `Go on without the data on ${serverOf(database)}?`,
      content: `The next version of ${database.appName} then starts with an empty database. Nothing on the server is deleted.`,
      okText: 'Go on without it',
      okButtonProps: { danger: true },
      centered: true,
      onOk: () => begin(async () => {
        await forgetDatabase(database)
        message.success('Publish again to start with an empty database.')
      }, 'This could not be saved.'),
    })
  }

  return (
    <section className="sq-list-card mt-4" aria-label={title}>
      <h2 className="apps-heading border-b border-[var(--sq-border-hairline)] px-5 py-3.5">{title}</h2>
      {databases.map((database) => {
        const waits = busy || isWorking(database)

        return (
          <div key={database.id} role="group" aria-label={`Database of ${database.appName} in ${database.environmentName}`}>
            <ListRows>
              <ResourceRow
                title={isLeft ? `${database.appName}, PostgreSQL ${database.version ?? ''}` : `PostgreSQL ${database.version ?? ''}`}
                description={`On ${serverOf(database)}, ${database.environmentName}, in the Docker volume ${database.volume}`}
                actions={(
                  <>
                    {canForget ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={waits} onClick={() => forget(database)}>Go on without its data</button> : null}
                    {canBackUp ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={waits} onClick={() => void begin(() => backUpDatabase(database), 'The backup could not be started.')}>Back up now</button> : null}
                    {canDelete ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={waits} aria-label={`Delete the database of ${database.appName} in ${database.environmentName}`} onClick={() => setDeleting(database)}>Delete</button> : null}
                  </>
                )}
              />
            </ListRows>
            <p className="apps-muted m-0 px-5 pb-3" role="status">
              {database.lastGoodBackup ? `Last good backup ${timeAgo(database.lastGoodBackup)}.` : <span className="apps-strong">There is no good backup yet.</span>}
              {isLeft ? ' Its app is deleted, so no more are made.' : ` Squid makes one every day after ${hourText(database.backupHour)}.`} They are on the same server as the database: they help against a mistake, not when the server is lost.
            </p>
            {database.work.length > 0 ? (
              <ListRows>
                {database.work.map((work) => {
                  const names = NAMES[work.kind] ?? { working: work.kind, done: work.kind, failed: work.kind }
                  const from = work.fromId ? database.work.find(({ id }) => id === work.fromId) : undefined
                  const facts = [timeAgo(work.createdDate), work.askedBy ? `asked for by ${work.askedBy}` : 'made by Squid', from ? `to ${momentText(from.createdDate)}` : '', sizeText(work.sizeBytes)]

                  return (
                    <ResourceRow
                      key={work.id}
                      title={names[work.state]}
                      badges={work.isMuchSmaller ? <StatusChip tone="warning">Much smaller than the one before</StatusChip> : work.state === 'done' ? null : <StatusChip tone={TONES[work.state]}>{work.state === 'working' ? 'Working' : 'Failed'}</StatusChip>}
                      description={<>{facts.filter(Boolean).join(', ')}{work.message ? <span className="block whitespace-normal">{work.message}</span> : null}{work.kind === 'restore' && work.canBeRestored ? <span className="block whitespace-normal">What was there before is kept as a backup.</span> : null}</>}
                      actions={canRestore && work.canBeRestored ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={waits} aria-label={work.kind === 'restore' ? `Undo the restore of ${momentText(work.createdDate)}` : `Restore the backup of ${momentText(work.createdDate)}`} onClick={() => restore(database, work)}>{work.kind === 'restore' ? 'Undo' : 'Restore'}</button> : undefined}
                    />
                  )
                })}
              </ListRows>
            ) : null}
          </div>
        )
      })}
      {deleting ? <DeleteDialog key={deleting.id} database={deleting} server={serverOf(deleting)} onClose={() => setDeleting(null)} onStarted={() => { setDeleting(null); onChanged() }} /> : null}
    </section>
  )
}

function DeleteDialog({ database, server, onClose, onStarted }: { database: AppDatabase; server: string; onClose: () => void; onStarted: () => void }) {
  const isServerThere = !database.serverIsGone
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const remove = async () => {
    setBusy(true)
    setFailure(null)

    try {
      await (isServerThere ? deleteDatabase : dropDatabase)(database, typed.trim())
      onStarted()
    } catch (error) {
      setFailure(apiErrorMessage(error, 'The database could not be deleted.'))
      setBusy(false)
    }
  }

  return (
    <Modal open centered title={isServerThere ? `Delete the database of ${database.appName}?` : `Take the database of ${database.appName} off the list?`} okText={isServerThere ? 'Delete for good' : 'Take off the list'} okButtonProps={{ danger: true, disabled: typed.trim() !== database.appName, loading: busy }} cancelButtonProps={{ disabled: busy }} closable={!busy} maskClosable={!busy} keyboard={!busy} onCancel={onClose} onOk={() => void remove()}>
      <p className="m-0">{isServerThere ? `All its data in ${database.environmentName} on ${server}, and every backup of it. Nobody can bring them back.` : `Squid no longer has ${server}, so it cannot delete the database. If that server still exists, it stays there in the Docker volume ${database.volume}.`}</p>
      {isServerThere ? <p className="mb-0 mt-2">Squid deletes nothing while the app still uses it.</p> : null}
      <div className="mt-3">
        <label htmlFor="database-app-name">Type {database.appName} to confirm</label>
        <Input id="database-app-name" className="mt-1" value={typed} autoComplete="off" disabled={busy} onChange={(event) => setTyped(event.target.value)} />
      </div>
      {failure ? <p className="apps-error" role="alert">{failure}</p> : null}
    </Modal>
  )
}
