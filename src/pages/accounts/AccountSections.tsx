import React from 'react'
import { Alert, Input, Radio, Select } from 'antd'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import type { EnvironmentDto } from 'pages/apis/environment'
import type { ApiFieldError } from 'utils/apiErrors'
import { authMethodsFor, environmentSummary, plainSummary } from './accountFormModel'

// The section rows shared by the create and detail pages. A section with an error opens (it remounts on the error key).

export function FieldError({ error }: { error?: string }) {
  return error ? <div className="mt-1 text-xs text-red-600" role="alert">{error}</div> : null
}

export function NameSection({ value, onChange, error, defaultOpen, slug }: { value: string; onChange: (value: string) => void; error?: string; defaultOpen: boolean; slug?: string }) {
  return (
    <CollapsibleSection key={error ? 'error' : 'ok'} title="Name" subtitle="A short, memorable, unique name for this account." summary={plainSummary(value)} defaultOpen={defaultOpen || !!error}>
      <Input aria-label="Name" placeholder="Account name" value={value} onChange={(event) => onChange(event.target.value)} status={error ? 'error' : undefined} />
      <FieldError error={error} />
      {slug ? <div className="mt-1 text-xs text-slate-400">Slug: {slug}</div> : null}
    </CollapsibleSection>
  )
}

export function DescriptionSection({ value, onChange, defaultOpen }: { value: string; onChange?: (value: string) => void; defaultOpen: boolean }) {
  const summary = value.trim() || 'No description'

  return (
    <CollapsibleSection title="Description" subtitle="Explain to other people what this account is for." summary={summary} defaultOpen={defaultOpen}>
      {onChange
        ? <Input.TextArea aria-label="Description" autoSize={{ minRows: 2, maxRows: 10 }} placeholder="Account description" value={value} onChange={(event) => onChange(event.target.value)} />
        : <ReadOnlyDescription value={value} />}
    </CollapsibleSection>
  )
}

function ReadOnlyDescription({ value }: { value: string }) {
  return (
    <div className="text-[13px] leading-5">
      <div className={value.trim() ? 'whitespace-pre-wrap text-slate-700' : 'text-slate-400'}>{value.trim() || 'No description'}</div>
      <div className="mt-1 text-xs text-slate-400">The description is set when the account is created.</div>
    </div>
  )
}

export function AuthMethodSection({ pageType, value, onChange }: { pageType: number; value: number; onChange: (accountType: number) => void }) {
  const methods = authMethodsFor(pageType)
  const selected = methods.find((method) => method.accountType === value)
  const summary = selected ? `${selected.label}${selected.accountType === pageType ? ' (default)' : ''}` : undefined

  if (methods.length === 0) return null

  return (
    <CollapsibleSection title="Authentication Method" subtitle="How Squid signs in. The fields below change to match." summary={summary} defaultOpen>
      <Radio.Group value={value} onChange={(event) => onChange(event.target.value)} className="flex flex-col gap-2">
        {methods.map((method) => (
          <Radio key={method.accountType} value={method.accountType}>
            {method.label}{method.accountType === pageType ? <span className="text-slate-400"> (default)</span> : null}
          </Radio>
        ))}
      </Radio.Group>
      {selected?.supported === false ? <div className="mt-2 text-[13px] text-amber-700">Accounts that use a management certificate cannot be created here yet.</div> : null}
    </CollapsibleSection>
  )
}

interface EnvironmentsSectionProps {
  value: number[]
  onChange: (ids: number[]) => void
  environments: EnvironmentDto[]
  loading?: boolean
  error?: string
  defaultOpen: boolean
}

export function EnvironmentsSection({ value, onChange, environments, loading, error, defaultOpen }: EnvironmentsSectionProps) {
  const names = new Map(environments.map((environment) => [environment.id, environment.name]))

  return (
    <CollapsibleSection key={error ? 'error' : 'ok'} title="Environments" subtitle="Limit which environments can use this account. Leave empty to allow any environment." summary={environmentSummary(value, names)} defaultOpen={defaultOpen || !!error}>
      <Select mode="multiple" aria-label="Environments" placeholder="Any environment" value={value} onChange={onChange} options={environments.map((environment) => ({ value: environment.id, label: environment.name }))} loading={loading} className="w-full" status={error ? 'error' : undefined} />
      <FieldError error={error} />
    </CollapsibleSection>
  )
}

export function UnmatchedErrors({ errors }: { errors: ApiFieldError[] }) {
  if (errors.length === 0) return null

  return <Alert type="error" showIcon message="The account was not saved" description={<ul className="m-0 pl-4">{errors.map((error) => <li key={error.field}>{error.message}</li>)}</ul>} />
}

export function WaitingButton({ waiting, label, waitingLabel, onClick, disabled, small }: { waiting: boolean; label: string; waitingLabel: string; onClick: () => void; disabled?: boolean; small?: boolean }) {
  return (
    <button type="button" className={`sq-btn sq-btn-secondary ${small ? 'sq-btn-sm' : ''} ${waiting ? 'is-loading' : ''}`} aria-busy={waiting} disabled={disabled || waiting} onClick={onClick}>
      {waiting ? <span className="sq-btn-spinner" aria-hidden /> : null}
      {waiting ? waitingLabel : label}
    </button>
  )
}
