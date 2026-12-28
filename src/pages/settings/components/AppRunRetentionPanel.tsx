import { useEffect, useState } from 'react'
import { InputNumber, Radio, message } from 'antd'
import { getAppRunRetention, setAppRunRetention, type AppRunRetentionPolicy } from 'pages/apis/space'
import { apiErrorMessage, isNotFound } from 'pages/packages/packageUi'
import { APP_RUN_RETENTION_INTRO, APP_RUN_RETENTION_WARNING, chooseMode, describePolicy, isSamePolicy, isValidPolicy, mayDeleteMore, takesQuantity } from '../appRunRetention'
import { SettingsDetailPanel } from './DetailFormTemplate'

interface PolicyFormProps {
  spaceId: number
  saved: AppRunRetentionPolicy
  canEdit: boolean
  onSaved: (policy: AppRunRetentionPolicy) => void
}

function PolicyForm({ spaceId, saved, canEdit, onSaved }: PolicyFormProps) {
  const [value, setValue] = useState(saved)
  const [saving, setSaving] = useState(false)
  const valid = isValidPolicy(value)
  const changed = !isSamePolicy(value, saved)
  const disabled = !canEdit || saving
  const quantityLabel = value.mode === 'Runs' ? 'Number of publishes of each app' : 'Number of days'

  const save = async () => {
    setSaving(true)
    try {
      onSaved(await setAppRunRetention(spaceId, value))
      message.success('Saved')
    } catch (error) {
      message.error(apiErrorMessage(error, 'How long publishing progress is kept could not be saved.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="max-w-[720px]">
      <p className="mb-3 mt-0 text-[13px] leading-5 text-[var(--sq-text-secondary)]">{APP_RUN_RETENTION_INTRO}</p>
      <Radio.Group aria-label="How long to keep publishing progress" className="flex flex-col gap-2" value={value.mode} disabled={disabled} onChange={(event) => setValue(chooseMode(event.target.value, saved))}>
        <Radio value="Default">30 days (default)</Radio>
        <Radio value="Days">A number of days</Radio>
        <Radio value="Runs">The last publishes of each app</Radio>
        <Radio value="Forever">Forever</Radio>
      </Radio.Group>

      {takesQuantity(value) && (
        <label className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-[var(--sq-text-secondary)]">
          {quantityLabel}
          <InputNumber aria-label={quantityLabel} aria-invalid={!valid} min={1} precision={0} disabled={disabled} status={valid ? undefined : 'error'} value={value.quantity} onChange={(quantity) => setValue({ ...value, quantity })} />
        </label>
      )}

      {!valid && <p role="alert" className="mb-0 mt-2 text-[12.5px] text-[var(--sq-danger)]">Enter a whole number of 1 or more.</p>}
      {valid && changed && mayDeleteMore(saved, value) && <p role="status" className="mb-0 mt-3 text-[13px] leading-5 text-[var(--sq-text-primary)]">{APP_RUN_RETENTION_WARNING}</p>}

      {canEdit && changed && (
        <button type="button" className="sq-btn sq-btn-primary sq-btn-sm mt-3" disabled={!valid || saving} aria-busy={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save this choice'}</button>
      )}
    </div>
  )
}

/** How long a space keeps the progress pages of finished app publishes. Draws nothing on a server that has no such setting. */
export function AppRunRetentionPanel({ spaceId, canEdit }: { spaceId: number; canEdit: boolean }) {
  const [saved, setSaved] = useState<AppRunRetentionPolicy | null>(null)
  const [failed, setFailed] = useState(false)
  const [isOpen, setIsOpen] = useState(false)

  useEffect(() => {
    let stopped = false

    getAppRunRetention(spaceId)
      .then((policy) => !stopped && setSaved(policy))
      .catch((error) => !stopped && setFailed(!isNotFound(error)))

    return () => { stopped = true }
  }, [spaceId])

  if (!saved && !failed) return null

  return (
    <div className="border-t border-[var(--sq-border-hairline)]">
      <SettingsDetailPanel title="App Publishing Progress" subtitle={saved ? describePolicy(saved) : 'This could not be loaded.'} isOpen={isOpen} onToggle={() => setIsOpen(!isOpen)} hasBorder={false}>
        {saved && <PolicyForm key={describePolicy(saved)} spaceId={spaceId} saved={saved} canEdit={canEdit} onSaved={setSaved} />}
      </SettingsDetailPanel>
    </div>
  )
}
