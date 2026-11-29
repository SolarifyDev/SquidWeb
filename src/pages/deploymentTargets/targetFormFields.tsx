import React from 'react'
import { Button, Input, Select } from 'antd'
import { DownOutlined } from '@ant-design/icons'

// Form building blocks shared by the add-target dialog and the target detail page.

export function FieldError({ error }: { error?: string }) {
  return error ? <p className="text-sm text-red-600 mt-1.5 mb-0" role="alert">{error}</p> : null
}

export function InfoHint() {
  return (
    <span
      className="inline-flex items-center justify-center w-4 h-4 rounded-full border border-gray-300 text-[10px] font-semibold text-gray-500 align-middle"
      title="More information"
      aria-label="More information"
    >
      i
    </span>
  )
}

export function FormField({
  label,
  helper,
  placeholder,
  value,
  onChange,
  error,
  type,
}: {
  label: string
  helper?: React.ReactNode
  placeholder?: string
  value: string
  onChange: (v: string) => void
  error?: string
  type?: 'text' | 'password'
}) {
  return (
    <div className="mb-5">
      <label className="block text-sm font-medium text-gray-700 mb-1.5">{label}</label>
      <Input
        variant="borderless"
        aria-label={label}
        type={type}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="px-0 rounded-none text-base"
        style={{ borderBottom: `1px solid ${error ? '#dc2626' : '#9e9e9e'}`, borderRadius: 0, fontSize: 16 }}
      />
      <FieldError error={error} />
      {helper && <p className="text-sm leading-5 text-gray-500 mt-1.5">{helper}</p>}
    </div>
  )
}

export function MultiSelectField<T extends string | number = string>({
  label,
  helper,
  options,
  loading,
  value,
  onChange,
  searchValue,
  onSearch,
  onCreateFromSearch,
  createHintLabel = 'Press Enter to create',
}: {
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
}) {
  const trimmedSearch = (searchValue ?? '').trim()
  const hasMatchingOption = trimmedSearch.length === 0
    ? true
    : options.some((option) => option.label.toLowerCase().includes(trimmedSearch.toLowerCase()))
  const canCreateFromSearch = !!onCreateFromSearch && trimmedSearch.length > 0 && !hasMatchingOption

  return (
    <div className="mb-5">
      <label className="block text-sm font-medium text-gray-700 mb-1.5">{label}</label>
      <Select
        mode="multiple"
        className="w-full"
        variant="borderless"
        size="large"
        value={value}
        onChange={onChange}
        options={options}
        loading={loading}
        searchValue={searchValue}
        onSearch={onSearch}
        optionFilterProp="label"
        filterOption={(input, option) =>
          String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
        }
        notFoundContent={
          canCreateFromSearch ? (
            <div className="px-2 py-2 text-sm text-gray-600">
              {createHintLabel} <code>"{trimmedSearch}"</code>
            </div>
          ) : undefined
        }
        onInputKeyDown={(e) => {
          if (!canCreateFromSearch || e.key !== 'Enter') return
          e.preventDefault()
          onCreateFromSearch?.(trimmedSearch)
        }}
        style={{ borderBottom: '1px solid #9e9e9e', fontSize: 16 }}
      />
      {helper && <p className="text-sm leading-5 text-gray-500 mt-1.5">{helper}</p>}
    </div>
  )
}

export function SelectField({
  label,
  helper,
  options,
  value,
  onChange,
  placeholder,
  loading,
  error,
}: {
  label: string
  helper?: React.ReactNode
  options: { value: string; label: string }[]
  value?: string
  onChange: (v: string) => void
  placeholder?: string
  loading?: boolean
  error?: string
}) {
  return (
    <div className="mb-5">
      <label className="block text-sm font-medium text-gray-700 mb-1.5">{label}</label>
      <Select
        className="w-full"
        variant="borderless"
        size="large"
        value={value}
        onChange={onChange}
        options={options}
        placeholder={placeholder}
        loading={loading}
        aria-label={label}
        style={{ borderBottom: `1px solid ${error ? '#dc2626' : '#9e9e9e'}`, fontSize: 16 }}
      />
      <FieldError error={error} />
      {helper && <p className="text-sm leading-5 text-gray-500 mt-1.5">{helper}</p>}
    </div>
  )
}

export function SectionHeading({ children }: { children: React.ReactNode }) {
  return <div className="text-sm font-semibold uppercase tracking-wide text-gray-500 mt-2 mb-3">{children}</div>
}

export function NoteBlock({ children }: { children: React.ReactNode }) {
  return <div className="text-sm leading-5 text-gray-500 mt-1.5">{children}</div>
}

export function ExpandableFormCard({
  title,
  subtitle,
  expanded,
  onToggle,
  children,
}: {
  title: React.ReactNode
  subtitle?: React.ReactNode
  expanded: boolean
  onToggle: () => void
  children: React.ReactNode
}) {
  return (
    <div className="border border-gray-200 rounded-md bg-white overflow-hidden shadow-sm">
      <div className="flex items-start justify-between gap-4 px-5 py-4">
        <div className="min-w-0">
          <div className="text-base font-semibold text-gray-900">{title}</div>
          {subtitle && <div className="text-sm text-gray-500 mt-1">{subtitle}</div>}
        </div>
        <Button
          type="text"
          size="small"
          icon={<DownOutlined className={expanded ? '' : '-rotate-90'} />}
          onClick={onToggle}
          aria-label={expanded ? 'Collapse section' : 'Expand section'}
          className="text-gray-500"
        />
      </div>
      {expanded && <div className="px-5 pb-5 border-t border-gray-100 pt-4">{children}</div>}
    </div>
  )
}
