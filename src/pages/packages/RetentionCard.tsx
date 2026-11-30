import { useCallback, useEffect, useState } from 'react'
import { InputNumber, Modal, Radio, message } from 'antd'
import {
  getPackageRetention,
  MAX_RETENTION_DAYS,
  MIN_RETENTION_DAYS,
  previewPackageRetention,
  setPackageRetention,
  type PackageRetention,
  type RetentionPreview,
} from 'pages/apis/builtInPackages'
import { apiErrorMessage, isNotFound } from './packageUi'
import { describeLastRun, describePreview, describeRetention, isValidRetentionDays } from './retentionText'
import { RepositoryCard } from './RepositoryCard'

const DEFAULT_DAYS = 30
const PREVIEW_DELAY_MS = 300

function usable(retention: PackageRetention | null | undefined): retention is PackageRetention {
  return retention != null && typeof retention.keepForever === 'boolean'
}

function RetentionModal({ spaceId, retention, onClose, onSaved }: { spaceId: number; retention: PackageRetention; onClose: () => void; onSaved: (saved: PackageRetention) => void }) {
  const [keepForever, setKeepForever] = useState(retention.keepForever)
  const [days, setDays] = useState<number | null>(retention.days > 0 ? retention.days : DEFAULT_DAYS)
  const [preview, setPreview] = useState<RetentionPreview | null>(null)
  const [previewFailed, setPreviewFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const daysValid = isValidRetentionDays(days, MIN_RETENTION_DAYS, MAX_RETENTION_DAYS)
  const canSave = keepForever || daysValid

  useEffect(() => {
    setPreview(null)
    setPreviewFailed(false)
    if (keepForever || !isValidRetentionDays(days, MIN_RETENTION_DAYS, MAX_RETENTION_DAYS)) return

    let cancelled = false
    const timer = setTimeout(() => {
      previewPackageRetention(days)
        .then((data) => !cancelled && setPreview(data))
        .catch(() => !cancelled && setPreviewFailed(true))
    }, PREVIEW_DELAY_MS)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [keepForever, days])

  const save = () => {
    setSaving(true)
    setPackageRetention(spaceId, keepForever, daysValid ? days : retention.days || DEFAULT_DAYS)
      .then((saved) => {
        message.success('Saved')
        onSaved(saved)
      })
      .catch((error) => {
        message.error(apiErrorMessage(error, 'Failed to save retention'))
      })
      .finally(() => setSaving(false))
  }

  return (
    <Modal
      open
      title="Repository retention"
      okText="Save"
      okButtonProps={{ disabled: !canSave, loading: saving }}
      onOk={save}
      onCancel={onClose}
      maskClosable={false}
    >
      <Radio.Group value={keepForever} onChange={(event) => setKeepForever(event.target.value)} className="flex flex-col gap-3">
        <Radio value={true}>Keep forever</Radio>
        <Radio value={false}>
          Delete unused versions after{' '}
          <InputNumber
            aria-label="Retention days"
            size="small"
            value={days}
            disabled={keepForever}
            status={!keepForever && !daysValid ? 'error' : undefined}
            onChange={(value) => setDays(value)}
            onClick={(event) => event.stopPropagation()}
            className="mx-1 w-24"
          />{' '}
          days
        </Radio>
      </Radio.Group>
      {!keepForever && !daysValid && (
        <div role="alert" className="mt-2 text-xs text-red-600">
          Enter a whole number of days between {MIN_RETENTION_DAYS} and {MAX_RETENTION_DAYS}.
        </div>
      )}
      {!keepForever && daysValid && (
        <div data-testid="retention-preview" className="mt-3 text-sm font-medium text-slate-700">
          {preview ? describePreview(preview) : previewFailed ? 'The effect could not be estimated.' : 'Estimating...'}
        </div>
      )}
      <ul className="mt-4 list-disc pl-5 text-xs text-slate-500">
        <li>Only versions published more than the chosen number of days ago are deleted.</li>
        <li>A version that a release uses is always kept, for as long as the release exists.</li>
        <li>Every package always keeps its newest version, even when it is older than the limit.</li>
      </ul>
    </Modal>
  )
}

/** The retention setting of the built-in repository. Renders nothing on a server that has no retention endpoint. */
export function RetentionCard({ spaceId, canEdit, refreshKey }: { spaceId: number; canEdit: boolean; refreshKey: number }) {
  const [retention, setRetention] = useState<PackageRetention | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState(false)

  const load = useCallback(() => {
    getPackageRetention()
      .then((data) => {
        setRetention(usable(data) ? data : null)
        setFailed(false)
      })
      .catch((error) => {
        setRetention(null)
        setFailed(!isNotFound(error))
      })
  }, [])

  useEffect(load, [load, refreshKey])

  if (!usable(retention)) {
    return failed ? <RepositoryCard testId="retention-error" title="Repository retention"><p className="m-0 text-[13px] text-slate-500">Repository retention could not be loaded.</p></RepositoryCard> : null
  }

  const change = canEdit ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={() => setEditing(true)}>Change</button> : null

  return (
    <RepositoryCard testId="retention-card" title="Repository retention" action={change}>
      <p className="m-0 text-[13.5px] text-slate-800">{describeRetention(retention)}</p>
      <p className="mb-0 mt-2 text-[12.5px] leading-5 text-slate-500">
        Versions used by a release are kept for as long as the release exists, and every package keeps its newest version.
      </p>
      <p data-testid="retention-last-run" className="mb-0 mt-2 text-[12.5px] text-slate-500">{describeLastRun(retention)}</p>
      {editing && (
        <RetentionModal
          spaceId={spaceId}
          retention={retention}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setEditing(false)
            setRetention(usable(saved) ? saved : { ...retention })
            load()
          }}
        />
      )}
    </RepositoryCard>
  )
}
