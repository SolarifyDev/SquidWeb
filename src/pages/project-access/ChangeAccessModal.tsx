import { useState } from 'react'
import { Modal } from 'antd'
import { EmptyState, ListPagination, ListSkeleton, StatusChip, type StatusTone } from 'components/listPage/ListPage'
import { usePolling } from 'pages/apps/usePolling'
import { getProjectAccessChanges, setProjectAccess, type ProjectAccessSetting } from 'pages/apis/projectAccess'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { pageWindow } from 'utils/request'
import { describeChange, EFFECTS, effectOf, SETTINGS, type Effect } from './accessModel'

const PAGE_SIZE = 10
const TONES: Record<Effect, StatusTone> = { gains: 'info', loses: 'warning', changes: 'neutral' }

/** Names everybody another setting would change something for, before it is set. */
export function ChangeAccessModal({ projectId, next, onClose, onChanged }: { projectId: number; next: ProjectAccessSetting; onClose: () => void; onChanged: () => void }) {
  const [page, setPage] = useState(1)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const { data, error, reload } = usePolling(() => getProjectAccessChanges(projectId, next, pageWindow(page, PAGE_SIZE)), `${next}/${page}`, () => null)
  const setting = SETTINGS.find(({ value }) => value === next)!

  const save = async () => {
    setSaving(true)
    setFailure(null)

    try {
      await setProjectAccess(projectId, next)
      onChanged()
    } catch (refusal) {
      setFailure(apiErrorMessage(refusal, 'It could not be changed.'))
      setSaving(false)
    }
  }

  const affected = () => {
    if (error) return <EmptyState title="Who this affects could not be loaded" description={apiErrorMessage(error, 'Try again in a moment.')} action={<button type="button" className="sq-btn sq-btn-neutral" onClick={reload}>Try again</button>} />
    if (!data) return <ListSkeleton rows={3} />
    if (data.totalCount === 0) return <p className="access-muted">Nobody gains or loses anything today.</p>

    return (
      <>
        <p className="access-muted">{data.totalCount === 1 ? 'It changes something for 1 person:' : `It changes something for ${data.totalCount} people:`}</p>
        <ul className="access-changes">
          {data.items.map((change) => (
            <li key={change.userId}>
              <div className="flex flex-wrap items-center gap-2"><span className="access-strong">{change.name}</span><StatusChip tone={TONES[effectOf(change)]}>{EFFECTS[effectOf(change)]}</StatusChip></div>
              <div className="access-muted">{describeChange(change)}</div>
            </li>
          ))}
        </ul>
        <ListPagination page={page} pageSize={PAGE_SIZE} total={data.totalCount} onChange={setPage} />
      </>
    )
  }

  return (
    <Modal open centered title={`${setting.confirm}?`} okText={setting.confirm} okButtonProps={{ disabled: !data }} confirmLoading={saving} onOk={() => void save()} onCancel={onClose} maskClosable={!saving} cancelButtonProps={{ disabled: saving }}>
      <p className="access-muted mt-0">{setting.description}</p>
      {affected()}
      {failure ? <p className="access-error" role="alert">{failure}</p> : null}
    </Modal>
  )
}
