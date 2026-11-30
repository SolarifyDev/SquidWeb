import React from 'react'
import { InputNumber, Radio, Select } from 'antd'
import { RetentionDraft, RetentionUnitName, retentionUnits } from './lifecycleModel'

interface RetentionEditorProps {
  label: string
  value: RetentionDraft
  includeReleases: boolean
  onChange: (value: RetentionDraft) => void
}

// "Keep all (default)" or "Keep a limited number" of N days / weeks / … / releases.
export function RetentionEditor({ label, value, includeReleases, onChange }: RetentionEditorProps) {
  const options = retentionUnits(includeReleases).map((unit) => ({ value: unit, label: unit }))

  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="mb-1.5 p-0 text-[13px] font-medium text-slate-700">{label}</legend>
      <Radio.Group className="flex flex-col gap-2" value={value.keepAll} onChange={(event) => onChange({ ...value, keepAll: Boolean(event.target.value) })}>
        <Radio value={true}>Keep all <span className="text-slate-400">(default)</span></Radio>
        <Radio value={false}>Keep a limited number</Radio>
      </Radio.Group>
      {value.keepAll ? null : (
        <div className="ml-6 mt-2 flex items-center gap-2">
          <InputNumber aria-label={`${label} to keep`} min={1} style={{ width: 80 }} value={value.quantity} onChange={(quantity) => onChange({ ...value, quantity: quantity ?? 1 })} />
          <Select<RetentionUnitName> aria-label={`${label} unit`} style={{ width: 120 }} value={value.unit} options={options} onChange={(unit) => onChange({ ...value, unit })} />
        </div>
      )}
    </fieldset>
  )
}
