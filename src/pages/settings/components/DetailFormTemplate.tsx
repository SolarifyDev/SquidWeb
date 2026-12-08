import type { ReactNode } from 'react'
import { DownOutlined } from '@ant-design/icons'

interface SettingsDetailPanelProps {
  title: string
  subtitle?: ReactNode
  subtitlePlaceholder?: boolean
  isOpen: boolean
  onToggle: () => void
  hasBorder?: boolean
  /** Tighter header spacing and medium-weight titles, matching the Octopus trigger editor. */
  compact?: boolean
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
  compact = false,
  children,
}: SettingsDetailPanelProps) {
  return (
    <div className={hasBorder ? 'border-b border-[var(--sq-border-hairline)]' : ''}>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-label={isOpen ? `Collapse ${title}` : `Expand ${title}`}
        onClick={onToggle}
        className={`w-full border-0 bg-transparent text-left grid grid-cols-1 ${compact ? 'md:grid-cols-[220px_1fr_auto] py-2.5' : 'md:grid-cols-[240px_1fr_auto] py-4'} items-start gap-2 md:gap-4 px-6 cursor-pointer select-none transition-colors hover:bg-[var(--sq-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-squid-blue/25`}
      >
        <span className="text-[14px] font-semibold tracking-[-0.01em] text-[#18181b] pt-0.5">{title}</span>
        <span className={`text-[13.5px] leading-5 pt-0.5 ${subtitlePlaceholder ? 'text-[#9ca3af]' : 'text-[#52525b]'}`}>
          {subtitle}
        </span>
        <span className="hidden md:inline-flex items-center justify-center h-6 w-6 text-[#8a8a93]">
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
          <div className={`grid grid-cols-1 ${compact ? 'md:grid-cols-[220px_1fr]' : 'md:grid-cols-[240px_1fr]'} gap-2 md:gap-4 px-6 pb-5 pt-1`}>
            <div className="hidden md:block" />
            <div className="min-w-0">{children}</div>
          </div>
        </div>
      </div>
    </div>
  )
}
