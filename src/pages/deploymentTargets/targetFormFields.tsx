import React from 'react'
import { Input, Select } from 'antd'
import 'pages/project-detail/step-editors/shared/step-form.css'

// Form building blocks shared by the add-target forms and the target detail page.

export function FieldError({ error }: { error?: string }) {
  return error ? <p className="text-[13px] text-red-600 mt-1.5 mb-0" role="alert">{error}</p> : null
}

export function InfoHint() {
  return (
    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-slate-300 text-[10px] font-semibold text-slate-500 align-middle" title="More information" aria-label="More information">
      i
    </span>
  )
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="block text-[13px] font-medium text-slate-700 mb-1.5">{children}</label>
}

function FieldHelp({ children }: { children?: React.ReactNode }) {
  return children ? <p className="text-[13px] leading-5 text-slate-500 mt-1.5 mb-0">{children}</p> : null
}

interface FormFieldProps {
  label: string
  helper?: React.ReactNode
  placeholder?: string
  value: string
  onChange: (v: string) => void
  error?: string
  type?: 'text' | 'password'
}

export function FormField({ label, helper, placeholder, value, onChange, error, type }: FormFieldProps) {
  return (
    <div className="mb-5">
      <FieldLabel>{label}</FieldLabel>
      <Input aria-label={label} type={type} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} status={error ? 'error' : undefined} />
      <FieldError error={error} />
      <FieldHelp>{helper}</FieldHelp>
    </div>
  )
}

interface MultiSelectFieldProps<T> {
  label: string
  helper?: React.ReactNode
  options: { value: T; label: string }[]
  loading?: boolean
  value: T[]
  onChange: (v: T[]) => void
  searchValue?: string
  onSearch?: (v: string) => void
  onCreateFromSearch?: (v: string) => void
  createHintLabel?: string
}

function hasOptionMatching(options: { label: string }[], search: string): boolean {
  return search.length === 0 || options.some((option) => option.label.toLowerCase().includes(search.toLowerCase()))
}

export function MultiSelectField<T extends string | number = string>({ label, helper, options, loading, value, onChange, searchValue, onSearch, onCreateFromSearch, createHintLabel = 'Press Enter to create' }: MultiSelectFieldProps<T>) {
  const trimmedSearch = (searchValue ?? '').trim()
  const canCreateFromSearch = !!onCreateFromSearch && trimmedSearch.length > 0 && !hasOptionMatching(options, trimmedSearch)

  const onInputKeyDown = (e: React.KeyboardEvent) => {
    if (!canCreateFromSearch || e.key !== 'Enter') return

    e.preventDefault()
    onCreateFromSearch?.(trimmedSearch)
  }

  return (
    <div className="mb-5">
      <FieldLabel>{label}</FieldLabel>
      <Select
        mode="multiple"
        className="w-full"
        value={value}
        onChange={onChange}
        options={options}
        loading={loading}
        searchValue={searchValue}
        onSearch={onSearch}
        optionFilterProp="label"
        filterOption={(input, option) => String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())}
        notFoundContent={canCreateFromSearch ? <div className="px-2 py-2 text-sm text-slate-600">{createHintLabel} <code>"{trimmedSearch}"</code></div> : undefined}
        onInputKeyDown={onInputKeyDown}
      />
      <FieldHelp>{helper}</FieldHelp>
    </div>
  )
}

interface SelectFieldProps {
  label: string
  helper?: React.ReactNode
  options: { value: string; label: string }[]
  value?: string
  onChange: (v: string) => void
  placeholder?: string
  loading?: boolean
  error?: string
}

export function SelectField({ label, helper, options, value, onChange, placeholder, loading, error }: SelectFieldProps) {
  return (
    <div className="mb-5">
      <FieldLabel>{label}</FieldLabel>
      <Select className="w-full" value={value} onChange={onChange} options={options} placeholder={placeholder} loading={loading} aria-label={label} status={error ? 'error' : undefined} />
      <FieldError error={error} />
      <FieldHelp>{helper}</FieldHelp>
    </div>
  )
}

export function SectionHeading({ children }: { children: React.ReactNode }) {
  return <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-400 mt-3 mb-1 px-1">{children}</div>
}

export function NoteBlock({ children }: { children: React.ReactNode }) {
  return <div className="text-[13px] leading-5 text-slate-500 mt-1.5">{children}</div>
}

// ── Expander card (Octopus expander row, same look as CollapsibleSection, but controlled) ──

interface ExpandableFormCardProps {
  title: React.ReactNode
  subtitle?: React.ReactNode
  summary?: React.ReactNode
  expanded: boolean
  onToggle: () => void
  children: React.ReactNode
}

function Chevron() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" className="sq-chevron mt-[1px] ml-auto flex-shrink-0 text-slate-400" aria-hidden>
      <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
    </svg>
  )
}

// Collapsed → the current value (summary) when given; open → the help text.
function HeaderText({ expanded, subtitle, summary }: { expanded: boolean; subtitle?: React.ReactNode; summary?: React.ReactNode }) {
  const showSummary = !expanded && summary != null
  const text = showSummary ? summary : subtitle
  if (!text) return null

  return <span key={showSummary ? 'summary' : 'subtitle'} className={`sq-swap min-w-0 flex-1 text-[13px] leading-5 ${showSummary ? 'text-slate-600' : 'text-slate-500'}`}>{text}</span>
}

export function ExpandableFormCard({ title, subtitle, summary, expanded, onToggle, children }: ExpandableFormCardProps) {
  return (
    <section className={`sq-card ${expanded ? 'sq-open sq-settled' : ''}`}>
      <button type="button" aria-expanded={expanded} onClick={onToggle} className="sq-header flex w-full items-start gap-4 px-5 py-3.5 text-left">
        <span className="flex-shrink-0 text-sm font-semibold leading-5 text-slate-800" style={{ width: 200 }}>{title}</span>
        <HeaderText expanded={expanded} subtitle={subtitle} summary={summary} />
        <Chevron />
      </button>
      {expanded ? <div className="px-5 pt-4 pb-1">{children}</div> : null}
    </section>
  )
}

// ── Buttons ──────────────────────────────────────────────────────────────────

interface ActionButtonProps {
  children: React.ReactNode
  onClick?: () => void
  busy?: boolean
  busyLabel?: string
  disabled?: boolean
  variant?: 'primary' | 'loud' | 'secondary' | 'neutral' | 'quiet'
  icon?: React.ReactNode
}

// sq-btn with the shared waiting state ("Saving…" + spinner, aria-busy).
export function ActionButton({ children, onClick, busy = false, busyLabel, disabled = false, variant = 'neutral', icon }: ActionButtonProps) {
  return (
    <button type="button" className={`sq-btn sq-btn-${variant} ${busy ? 'is-loading' : ''}`} aria-busy={busy} disabled={disabled || busy} onClick={onClick}>
      {busy ? <span className="sq-btn-spinner" aria-hidden /> : icon}
      {busy && busyLabel ? busyLabel : children}
    </button>
  )
}

export function CopyButton({ onClick, disabled, label = 'Copy' }: { onClick: () => void; disabled?: boolean; label?: string }) {
  return <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onClick} disabled={disabled}>{label}</button>
}
