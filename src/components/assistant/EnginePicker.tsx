import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CheckOutlined, CloudServerOutlined, DownOutlined, LaptopOutlined, UpOutlined } from '@ant-design/icons'
import type { AssistantAvailability } from 'pages/apis/assistantConversation'
import {
  formatEngineLabel,
  sameEngine,
  type AssistantEngine,
  type LocalEngineOption,
} from './assistantEngine'
import ToolMark from './ToolMark'
import { useBuiltinModelName } from './useBuiltinModelName'

/** What a server that cannot pair computers yet showed: nothing to choose, only a promise. */
const COMING_SOON_TOOLS = ['Claude Code', 'Codex', 'Gemini CLI'] as const

const MENU_ITEMS = '[role="menuitemradio"]:not([disabled]), [role="menuitem"]:not([disabled])'

/** The person's own computers, for a server that has them. Left out for an older server. */
export interface EngineComputers {
  availability: Pick<AssistantAvailability, 'builtin' | 'localEngines'>
  options: readonly LocalEngineOption[]
  /** The list of computers was read at least once. */
  loaded: boolean
  /** The menu was opened: the list is read again so what it says is current. */
  onOpen: () => void
  onOpenMyComputer: () => void
}

interface EnginePickerProps {
  /** The engine in use; null when nothing can answer yet. */
  value: AssistantEngine | null
  onChange: (next: AssistantEngine) => void
  /** Fetches the admin-visible built-in model name whenever the drawer opens. */
  active?: boolean
  disabled?: boolean
  computers?: EngineComputers
  /** Open the menu now (changing the engine of a conversation starts a new one and asks for the choice); `onOpenHandled` follows. */
  openRequested?: boolean
  onOpenHandled?: () => void
  /** Registers a dismissal callback for layered Escape handling in the drawer. */
  registerDismiss?: (dismiss: (() => boolean) | null) => void
}

export default function EnginePicker({
  value,
  onChange,
  active = true,
  disabled = false,
  computers,
  openRequested = false,
  onOpenHandled,
  registerDismiss,
}: EnginePickerProps) {
  const [open, setOpen] = useState(false)
  const openRef = useRef(open)
  openRef.current = open
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const modelName = useBuiltinModelName(active)
  const label = formatEngineLabel(value, modelName, computers?.options)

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
    const firstEnabled = container.querySelector<HTMLButtonElement>(MENU_ITEMS)
    ;(activeItem ?? firstEnabled)?.focus()
  }, [open])

  const choose = (next: AssistantEngine) => {
    onChange(next)
    closeAndFocusTrigger()
  }

  const openMyComputer = () => {
    setOpen(false)
    computers?.onOpenMyComputer()
  }

  const openMenu = useCallback(() => {
    setOpen(true)
    computers?.onOpen()
  }, [computers])

  const openMenuRef = useRef(openMenu)
  openMenuRef.current = openMenu

  // Asked for from outside (a new conversation was started to change the engine): opens once, then says it did.
  useEffect(() => {
    if (!openRequested) return
    openMenuRef.current()
    onOpenHandled?.()
  }, [onOpenHandled, openRequested])

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      openMenu()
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

    const items = [...container.querySelectorAll<HTMLButtonElement>(MENU_ITEMS)]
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
        className="sq-asst-engine-trigger"
        data-testid="engine-picker"
        onClick={() => !disabled && (open ? setOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        {value?.kind === 'builtin' ? (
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
            aria-checked={value?.kind === 'builtin'}
            disabled={computers != null && !computers.availability.builtin}
            className="sq-asst-engine-item"
            data-active={value?.kind === 'builtin' ? 'true' : undefined}
            onClick={() => choose({ kind: 'builtin' })}
          >
            <span className="sq-asst-engine-item-icon">
              <CloudServerOutlined aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-medium text-[var(--sq-text-primary)]">Built-in</span>
              {computers != null && !computers.availability.builtin ? (
                <span className="block text-[11px] text-[var(--sq-text-tertiary)]">Not set up on this server yet</span>
              ) : modelName ? (
                <span className="block truncate text-[11px] text-[var(--sq-text-tertiary)]">{modelName}</span>
              ) : (
                <span className="block text-[11px] text-[var(--sq-text-tertiary)]">Squid server model</span>
              )}
            </span>
            {value?.kind === 'builtin' ? (
              <CheckOutlined className="flex-shrink-0 text-[11px] text-[var(--sq-accent-text)]" aria-hidden />
            ) : null}
          </button>

          <div className="my-1.5 h-px bg-[var(--sq-border-hairline)]" />

          {computers ? <ComputerItems computers={computers} value={value} onChoose={choose} onOpenMyComputer={openMyComputer} /> : <ComingSoonItems />}
        </div>
      ) : null}
    </div>
  )
}

function ComingSoonItems() {
  return (
    <>
      <div className="flex items-center justify-between gap-2 px-2 pb-0.5 pt-0.5">
        <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--sq-text-tertiary)]">
          On your computer
        </span>
        <span className="rounded bg-[var(--sq-bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--sq-text-tertiary)]">
          Coming soon
        </span>
      </div>
      <p className="m-0 px-2 pb-1.5 text-[11px] leading-snug text-[var(--sq-text-tertiary)]">
        Coming soon: runs the agent on your own computer
      </p>

      {COMING_SOON_TOOLS.map((name) => (
        <button
          key={name}
          type="button"
          role="menuitemradio"
          aria-checked={false}
          aria-disabled
          disabled
          className="sq-asst-engine-item"
        >
          <span className="sq-asst-engine-item-icon">
            <LaptopOutlined aria-hidden />
          </span>
          <span className="min-w-0 flex-1 truncate text-xs font-medium">{name}</span>
        </button>
      ))}
    </>
  )
}

interface ComputerItemsProps {
  computers: EngineComputers
  value: AssistantEngine | null
  onChoose: (engine: AssistantEngine) => void
  onOpenMyComputer: () => void
}

/** A computer with this many tools or fewer lists them all; with more, the ones that cannot be chosen fold behind "More tools". */
const FOLD_AFTER = 4

interface ComputerGroup {
  runnerId: string
  name: string
  status: string
  online: boolean
  usable: LocalEngineOption[]
  rest: LocalEngineOption[]
}

/** The tools by computer: online computers first, and within a computer the ones that can be chosen first. */
function groupByComputer(options: readonly LocalEngineOption[]): ComputerGroup[] {
  const groups = new Map<string, ComputerGroup>()

  for (const option of options) {
    const group = groups.get(option.runnerId) ?? { runnerId: option.runnerId, name: option.computerName, status: option.computerStatus, online: option.online, usable: [], rest: [] }

    ;(option.usable ? group.usable : group.rest).push(option)
    groups.set(option.runnerId, group)
  }

  return [...groups.values()].sort((a, b) => Number(b.online) - Number(a.online))
}

function ComputerItems({ computers, value, onChoose, onOpenMyComputer }: ComputerItemsProps) {
  const { availability, options, loaded } = computers
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())

  const toggle = (runnerId: string) => setUnfolded((previous) => {
    const next = new Set(previous)

    if (!next.delete(runnerId)) next.add(runnerId)

    return next
  })

  return (
    <>
      <div className="sq-asst-engine-group-label">On your computer</div>

      {!availability.localEngines ? (
        <p className="m-0 px-2 pb-1.5 text-[11px] leading-snug text-[var(--sq-text-tertiary)]" data-testid="engine-local-off">
          Switched off by an administrator.
        </p>
      ) : !loaded ? (
        <p className="m-0 px-2 pb-1.5 text-[11px] leading-snug text-[var(--sq-text-tertiary)]">Looking for your computers…</p>
      ) : options.length === 0 ? (
        <>
          <p className="m-0 px-2 pb-1 text-[11px] leading-snug text-[var(--sq-text-tertiary)]">
            Answer with the AI tool on your own computer, using your own subscription.
          </p>
          <ConnectItem label="Connect your computer" onClick={onOpenMyComputer} />
        </>
      ) : (
        <>
          {groupByComputer(options).map((group) => {
            const folds = group.usable.length + group.rest.length > FOLD_AFTER
            const open = !folds || unfolded.has(group.runnerId)
            const shown = open ? [...group.usable, ...group.rest] : group.usable

            return (
              <div key={group.runnerId} role="group" aria-label={group.name} data-testid={`engine-computer-${group.runnerId}`}>
                <div className="flex items-baseline justify-between gap-2 px-2 pb-0.5 pt-1.5">
                  <span className="min-w-0 break-words text-[11.5px] font-semibold text-[var(--sq-text-secondary)]">{group.name}</span>
                  <span className="flex-shrink-0 text-[10.5px] text-[var(--sq-text-tertiary)]">{group.status}</span>
                </div>
                {shown.map((option) => <ComputerItem key={option.key} option={option} selected={sameEngine(option.engine, value)} onChoose={onChoose} onSetUp={onOpenMyComputer} />)}
                {folds && group.rest.length > 0 ? (
                  <button type="button" role="menuitem" aria-expanded={open} className="sq-asst-engine-item" onClick={() => toggle(group.runnerId)}>
                    <span className="sq-asst-engine-item-icon">{open ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}</span>
                    <span className="min-w-0 flex-1 text-xs font-medium text-[var(--sq-accent-text)]">{open ? 'Fewer tools' : `More tools (${group.rest.length})`}</span>
                  </button>
                ) : null}
              </div>
            )
          })}
          <ConnectItem label="Manage computers" onClick={onOpenMyComputer} />
        </>
      )}
    </>
  )
}

function ComputerItem({ option, selected, onChoose, onSetUp }: { option: LocalEngineOption; selected: boolean; onChoose: (engine: AssistantEngine) => void; onSetUp: () => void }) {
  const { engine, tool } = option
  // An offline computer says so once, in its heading.
  const why = option.online ? option.reason : null

  return (
    <button
      type="button"
      role={option.needsSetUp ? 'menuitem' : 'menuitemradio'}
      aria-checked={option.needsSetUp ? undefined : selected}
      aria-disabled={option.needsSetUp ? undefined : !option.usable}
      aria-label={option.needsSetUp ? `${option.label}, ${option.reason}, set up` : option.reason ? `${option.label}, ${option.reason}` : option.label}
      disabled={!option.usable && !option.needsSetUp}
      data-active={selected ? 'true' : undefined}
      className="sq-asst-engine-item"
      onClick={() => (option.needsSetUp ? onSetUp() : engine && onChoose(engine))}
    >
      {tool ? <ToolMark id={tool.id} name={tool.name} /> : (
        <span className="sq-asst-engine-item-icon"><LaptopOutlined aria-hidden /></span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block break-words text-xs font-medium">{tool ? tool.name : 'No AI tool found'}</span>
        {why ? <span className="block break-words text-[11px] text-[var(--sq-text-tertiary)]">{why}</span> : null}
      </span>
      {option.needsSetUp ? <span className="flex-shrink-0 text-[11px] font-medium text-[var(--sq-accent-text)]">Set up</span> : null}
      {selected ? <CheckOutlined className="flex-shrink-0 text-[11px] text-[var(--sq-accent-text)]" aria-hidden /> : null}
    </button>
  )
}

function ConnectItem({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" className="sq-asst-engine-item" onClick={onClick}>
      <span className="sq-asst-engine-item-icon">
        <LaptopOutlined aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-xs font-medium text-[var(--sq-accent-text)]">{label}</span>
    </button>
  )
}
