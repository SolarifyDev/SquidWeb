import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DownOutlined } from '@ant-design/icons'

interface SettingsDetailFormHeaderProps {
  title: string
  backTo: string
  backLabel: string
  dirty?: boolean
  onExpandChange: (expanded: boolean) => void
  saveButton: ReactNode
}

export function SettingsDetailFormHeader({
  title, backTo, backLabel, dirty, onExpandChange, saveButton,
}: SettingsDetailFormHeaderProps) {
  return (
    <div className="border-b border-black/[0.07] px-6 pb-4 pt-4">
      <nav className="mb-1.5" aria-label="Breadcrumb">
        <ol className="m-0 flex list-none items-center gap-1 p-0 text-[13px]">
          <li>
            <Link to={backTo} className="text-squid-blue hover:underline">
              {backLabel}
            </Link>
          </li>
        </ol>
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="m-0 truncate text-[22px] font-semibold tracking-[-0.02em] text-[#18181b]">
            {title}
          </h1>
          {dirty ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-medium text-amber-700 animate-fade-in">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Unsaved
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-black/[0.08] bg-[#fafaf9] p-0.5 mr-1">
            <button
              type="button"
              className="rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#52525b] hover:bg-white hover:text-[#18181b] cursor-pointer"
              onClick={() => onExpandChange(true)}
            >
              Expand all
            </button>
            <span className="h-3 w-px bg-black/[0.08]" aria-hidden />
            <button
              type="button"
              className="rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#52525b] hover:bg-white hover:text-[#18181b] cursor-pointer"
              onClick={() => onExpandChange(false)}
            >
              Collapse all
            </button>
          </div>
          {saveButton}
        </div>
      </div>
    </div>
  )
}

interface SettingsDetailPanelProps {
  title: string
  subtitle?: ReactNode
  subtitlePlaceholder?: boolean
  isOpen: boolean
  onToggle: () => void
  hasBorder?: boolean
  chevronClassName?: string
  children?: ReactNode
}

/** Unified smooth collapsible row matching CollapsibleSection's 0fr -> 1fr CSS Grid motion. */
export function SettingsDetailPanel({
  title,
  subtitle,
  subtitlePlaceholder = false,
  isOpen,
  onToggle,
  hasBorder = true,
  chevronClassName = 'text-[#8a8a93]',
  children,
}: SettingsDetailPanelProps) {
  return (
    <div className={hasBorder ? 'border-b border-[var(--sq-border-hairline)]' : ''}>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-label={isOpen ? `Collapse ${title}` : `Expand ${title}`}
        onClick={onToggle}
        className="w-full border-0 bg-transparent text-left grid grid-cols-1 md:grid-cols-[240px_1fr_auto] items-start gap-2 md:gap-4 py-4 px-6 cursor-pointer select-none transition-colors hover:bg-[var(--sq-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-squid-blue/25"
      >
        <span className="text-[14px] font-semibold tracking-[-0.01em] text-[#18181b] pt-0.5">{title}</span>
        <span className={`text-[13.5px] leading-5 pt-0.5 ${subtitlePlaceholder ? 'text-[#9ca3af]' : 'text-[#52525b]'}`}>
          {subtitle}
        </span>
        <span className={`hidden md:inline-flex items-center justify-center h-6 w-6 ${chevronClassName}`}>
          <DownOutlined
            className={`transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
            style={{ fontSize: 11 }}
          />
        </span>
      </button>

      <div
        className="grid transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)]"
        style={{ gridTemplateRows: isOpen ? '1fr' : '0fr' }}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-2 md:gap-4 px-6 pb-5 pt-1">
            <div className="hidden md:block" />
            <div className="min-w-0">{children}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
