import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CheckOutlined, CloudServerOutlined, DownOutlined, LaptopOutlined } from '@ant-design/icons'
import {
  formatEngineLabel,
  LOCAL_HARNESS_OPTIONS,
  type AssistantEngine,
  type LocalHarnessOption,
} from './assistantEngine'
import { useBuiltinModelName } from './useBuiltinModelName'

interface EnginePickerProps {
  value: AssistantEngine
  onChange: (next: AssistantEngine) => void
  /** Fetches the admin-visible built-in model name whenever the drawer opens. */
  active?: boolean
  disabled?: boolean
  /** Override local harness list (defaults to coming-soon options; useful for testing). */
  localOptions?: readonly LocalHarnessOption[]
  /** Registers a dismissal callback for layered Escape handling in the drawer. */
  registerDismiss?: (dismiss: (() => boolean) | null) => void
}

export default function EnginePicker({
  value,
  onChange,
  active = true,
  disabled = false,
  localOptions = LOCAL_HARNESS_OPTIONS,
  registerDismiss,
}: EnginePickerProps) {
  const [open, setOpen] = useState(false)
  const openRef = useRef(open)
  openRef.current = open
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const modelName = useBuiltinModelName(active)
  const label = formatEngineLabel(value, modelName)

  const closeAndFocusTrigger = useCallback(() => {
    setOpen(false)
    triggerRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!registerDismiss) return
    registerDismiss(() => {
      if (!openRef.current) return false
      closeAndFocusTrigger()
      return true
    })

    return () => registerDismiss(null)
  }, [closeAndFocusTrigger, registerDismiss])

  // Close when clicking outside the picker container.
  useEffect(() => {
    if (!open) return

    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [open])

  // Move focus into the menu when opened so arrow-key navigation works immediately.
  useEffect(() => {
    if (!open) return

    const container = menuRef.current
    if (!container) return
    const activeItem = container.querySelector<HTMLButtonElement>('[role="menuitemradio"][data-active="true"]:not([disabled])')
    const firstEnabled = container.querySelector<HTMLButtonElement>('[role="menuitemradio"]:not([disabled])')
    ;(activeItem ?? firstEnabled)?.focus()
  }, [open])

  const selectBuiltin = () => {
    onChange({ kind: 'builtin' })
    closeAndFocusTrigger()
  }

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
    }
  }

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const container = menuRef.current
    if (!container) return

    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeAndFocusTrigger()
      return
    }

    const items = [...container.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]:not([disabled])')]
    if (items.length === 0) return

    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      const nextIndex = currentIndex < 0 ? 0 : (currentIndex + 1) % items.length
      items[nextIndex].focus()
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      const nextIndex = currentIndex <= 0 ? items.length - 1 : currentIndex - 1
      items[nextIndex].focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      items[0].focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      items[items.length - 1].focus()
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div ref={rootRef} className="sq-asst-engine-root">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={`Engine: ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        className="sq-asst-engine-trigger"
        data-testid="engine-picker"
        onClick={() => !disabled && setOpen((current) => !current)}
        onKeyDown={handleTriggerKeyDown}
      >
        {value.kind === 'builtin' ? (
          <CloudServerOutlined className="flex-shrink-0 text-[11px] opacity-80" aria-hidden />
        ) : (
          <LaptopOutlined className="flex-shrink-0 text-[11px] opacity-80" aria-hidden />
        )}
        <span className="truncate">{label}</span>
        <DownOutlined className="flex-shrink-0 text-[9px] opacity-65" aria-hidden />
      </button>

      {open ? (
        <div
          ref={menuRef}
          className="sq-asst-engine-menu"
          role="menu"
          aria-label="Agent engine"
          onKeyDown={handleMenuKeyDown}
        >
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

          {localOptions.map((option) => {
            const selected = value.kind === 'local' && value.harness === option.id

            return (
              <button
                key={option.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                aria-disabled={!option.available}
                disabled={!option.available}
                data-active={selected ? 'true' : undefined}
                className="sq-asst-engine-item"
                onClick={() => {
                  if (!option.available) return
                  onChange({ kind: 'local', harness: option.id })
                  closeAndFocusTrigger()
                }}
              >
                <span className="sq-asst-engine-item-icon">
                  <LaptopOutlined aria-hidden />
                </span>
                <span className="min-w-0 flex-1 truncate text-xs font-medium">{option.name}</span>
                {selected ? (
                  <CheckOutlined className="flex-shrink-0 text-[11px] text-[var(--sq-accent-text)]" aria-hidden />
                ) : null}
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
