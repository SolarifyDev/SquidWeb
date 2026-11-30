import React from 'react'
import { InputNumber, Radio } from 'antd'
import type { MachinePolicyDto } from 'pages/apis/machinePolicy'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { Default, Val } from 'pages/project-detail/step-editors/shared/Summary'
import { clampNonNegativeInt, composeDuration, splitDuration, type DurationField, type Option, type PolicyErrors, type SectionPatcher } from '../machinePolicyModel'

// Building blocks every machine policy section shares.

export interface PolicySectionProps {
  draft: MachinePolicyDto
  setDraft: (update: (policy: MachinePolicyDto) => MachinePolicyDto) => void
  patch: SectionPatcher
  errors: PolicyErrors
}

// Opens by default; the page sets CollapseByDefaultContext for saved policies so they start collapsed with summaries.
export function PolicySection(props: { title: string; subtitle?: React.ReactNode; summary?: React.ReactNode; children: React.ReactNode }) {
  return <CollapsibleSection defaultOpen {...props} />
}

// Collapsed summary: the value in bold, "(default)" when it matches a new policy's default.
export function SummaryValue({ text, isDefault }: { text: React.ReactNode; isDefault: boolean }) {
  return <><Val>{text}</Val>{isDefault ? <Default /> : null}</>
}

export function RadioOptions<T extends string>({ value, options, onChange }: { value: T; options: Option<T>[]; onChange: (value: T) => void }) {
  return (
    <Radio.Group value={value} onChange={(event) => onChange(event.target.value as T)}>
      <div className="flex flex-col gap-2">
        {options.map((option) => (
          <Radio key={option.value} value={option.value}>
            <span>{option.label}</span>
            {option.help ? <span className="block text-[12.5px] text-slate-500">{option.help}</span> : null}
          </Radio>
        ))}
      </div>
    </Radio.Group>
  )
}

export function FieldError({ message }: { message?: string }) {
  if (!message) return null

  return <div role="alert" className="mt-1 text-[12.5px] text-red-600">{message}</div>
}

const FIELD_LABEL: Record<DurationField, string> = { days: 'Days', hours: 'Hours', minutes: 'Minutes', seconds: 'Seconds' }
const FIELD_MAX: Record<DurationField, number> = { days: 3650, hours: 23, minutes: 59, seconds: 59 }

// One number box per unit; the first (largest) box takes any size, the rest roll over like a clock.
export function DurationEditor({ valueSeconds, fields, onChange }: { valueSeconds?: number | null; fields: DurationField[]; onChange: (value: number) => void }) {
  const parts = splitDuration(valueSeconds, fields)

  const update = (field: DurationField, value: number | null) => onChange(composeDuration({ ...parts, [field]: clampNonNegativeInt(value) }, fields))

  return (
    <div className="flex flex-wrap gap-3">
      {fields.map((field, index) => (
        <label key={field} className="w-[92px]">
          <span className="mb-1 block text-[12.5px] text-slate-500">{FIELD_LABEL[field]}</span>
          <InputNumber className="w-full" min={0} max={index === 0 ? undefined : FIELD_MAX[field]} precision={0} value={parts[field]} onChange={(value) => update(field, value)} />
        </label>
      ))}
    </div>
  )
}
