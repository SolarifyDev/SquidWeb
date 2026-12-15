import { useState } from 'react'
import { Popover } from 'antd'
import { CheckOutlined, CloudServerOutlined, DownOutlined, LaptopOutlined } from '@ant-design/icons'
import {
  formatEngineLabel,
  LOCAL_HARNESS_OPTIONS,
  type AssistantEngine,
} from './assistantEngine'
import { useBuiltinModelName } from './useBuiltinModelName'

interface EnginePickerProps {
  value: AssistantEngine
  onChange: (next: AssistantEngine) => void
  /** Fetches the admin-visible built-in model name only while the drawer is open. */
  active?: boolean
  disabled?: boolean
}

export default function EnginePicker({ value, onChange, active = true, disabled = false }: EnginePickerProps) {
  const [open, setOpen] = useState(false)
  const modelName = useBuiltinModelName(active)
  const label = formatEngineLabel(value, modelName)

  const selectBuiltin = () => {
    onChange({ kind: 'builtin' })
    setOpen(false)
  }

  const content = (
    <div className="sq-asst-engine-menu" role="menu" aria-label="Agent engine">
      <div className="sq-asst-engine-group-label">Squid Server</div>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={value.kind === 'builtin'}
        className="sq-asst-engine-item"
        data-active={value.kind === 'builtin' ? 'true' : undefined}
        onClick={selectBuiltin}
      >
        <span className="sq-asst-engine-item-icon">
          <CloudServerOutlined aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-[var(--sq-text-primary)]">Built-in</span>
          {modelName ? (
            <span className="block truncate text-[11px] text-[var(--sq-text-tertiary)]">{modelName}</span>
          ) : (
            <span className="block text-[11px] text-[var(--sq-text-tertiary)]">Squid server model</span>
          )}
        </span>
        {value.kind === 'builtin' ? (
          <CheckOutlined className="flex-shrink-0 text-[11px] text-[var(--sq-accent-text)]" aria-hidden />
        ) : null}
      </button>

      <div className="my-1.5 h-px bg-[var(--sq-border-hairline)]" />

      <div className="flex items-center justify-between gap-2 px-2 pb-0.5 pt-0.5">
        <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--sq-text-tertiary)]">
          My computer
        </span>
        <span className="rounded bg-[var(--sq-bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--sq-text-tertiary)]">
          Coming soon
        </span>
      </div>
      <p className="m-0 px-2 pb-1.5 text-[11px] leading-snug text-[var(--sq-text-tertiary)]">
        Coming soon: runs the agent on your own computer
      </p>

      {LOCAL_HARNESS_OPTIONS.map((option) => {
        const selected = value.kind === 'local' && value.harness === option.id

        return (
          <button
            key={option.id}
            type="button"
            role="menuitemradio"
            aria-checked={selected}
            aria-disabled={!option.available}
            disabled={!option.available}
            className="sq-asst-engine-item"
            onClick={() => {
              if (!option.available) return
              onChange({ kind: 'local', harness: option.id })
              setOpen(false)
            }}
          >
            <span className="sq-asst-engine-item-icon">
              <LaptopOutlined aria-hidden />
            </span>
            <span className="min-w-0 flex-1 truncate text-xs font-medium">{option.name}</span>
          </button>
        )
      })}
    </div>
  )

  return (
    <Popover
      open={open}
      onOpenChange={(next) => !disabled && setOpen(next)}
      trigger="click"
      placement="topLeft"
      arrow={false}
      overlayClassName="sq-asst-engine-popover"
      content={content}
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={`Engine: ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        className="sq-asst-engine-trigger"
        data-testid="engine-picker"
      >
        {value.kind === 'builtin' ? (
          <CloudServerOutlined className="flex-shrink-0 text-[11px] opacity-80" aria-hidden />
        ) : (
          <LaptopOutlined className="flex-shrink-0 text-[11px] opacity-80" aria-hidden />
        )}
        <span className="truncate">{label}</span>
        <DownOutlined className="flex-shrink-0 text-[9px] opacity-65" aria-hidden />
      </button>
    </Popover>
  )
}
