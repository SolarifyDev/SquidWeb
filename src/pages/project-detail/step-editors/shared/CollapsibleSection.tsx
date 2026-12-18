import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import { ExclamationCircleFilled } from '@ant-design/icons'
import { useStepValidationContext } from './StepValidation'
import './step-form.css'

interface CollapsibleSectionProps {
  title: string
  subtitle?: React.ReactNode
  summary?: React.ReactNode
  defaultOpen?: boolean
  fullWidth?: boolean
  titleWidth?: number
  /** Stable id used for auto-expanding & scrolling directly to this section on validation failure. */
  sectionId?: string
  /** Marks this section as containing required configuration. */
  required?: boolean
  /** Explicit error message (or resolved automatically via StepValidationContext when `sectionId` is set). */
  error?: string | null
  children: React.ReactNode
}

export interface ExpandAllSignal {
  open: boolean
  version: number
}

const SETTLE_DELAY_MS = 260

// Depth 0 renders as an isolated floating card; anything nested inside a section or group renders as a clean hairline row.
export const SectionDepthContext = createContext(0)

// Set by the host for saved steps: sections start collapsed so summaries read cleanly at a glance.
export const CollapseByDefaultContext = createContext(false)

// Broadcast from StepFormBody's "Expand all / Collapse all" to every section beneath it.
export const ExpandAllContext = createContext<ExpandAllSignal | null>(null)

function useExpandAllSignal(applyOpen: (open: boolean) => void) {
  const signal = useContext(ExpandAllContext)
  const isFirstRender = useRef(true)

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false
      return
    }

    if (signal) applyOpen(signal.open)
  }, [signal]) // eslint-disable-line react-hooks/exhaustive-deps
}

// Once the expand animation finishes, lift overflow clipping so absolute dropdowns/focus rings inside aren't cut.
function useSettleAfterOpen(open: boolean, settled: boolean, setSettled: (settled: boolean) => void) {
  useEffect(() => {
    if (!open || settled) return

    const timer = window.setTimeout(() => setSettled(true), SETTLE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [open, settled]) // eslint-disable-line react-hooks/exhaustive-deps
}

function Chevron() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" className="sq-chevron mt-[2px] ml-auto flex-shrink-0 text-[#94a3b8]" aria-hidden>
      <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
    </svg>
  )
}

// Collapsed → the current-value summary (when given); expanded → the concise helper subtitle. Keyed so the swap fades smoothly.
function HeaderText({ open, subtitle, summary }: { open: boolean; subtitle?: React.ReactNode; summary?: React.ReactNode }) {
  const showSummary = !open && summary != null
  const text = showSummary ? summary : subtitle

  if (!text) return null

  return (
    <span key={showSummary ? 'summary' : 'subtitle'} className={`sq-swap min-w-0 flex-1 text-[13px] leading-5 ${showSummary ? 'text-[#52525b]' : 'text-[#64748b]'}`}>
      {text}
    </span>
  )
}

function SectionBody({ fullWidth, children }: { fullWidth: boolean; children: React.ReactNode }) {
  return (
    <div className="sq-body-wrap">
      <div className={`sq-body min-w-0 ${fullWidth ? 'w-full' : 'max-w-[680px]'}`}>{children}</div>
    </div>
  )
}

export function CollapsibleSection({
  title,
  subtitle,
  summary,
  defaultOpen = false,
  fullWidth = false,
  titleWidth,
  sectionId,
  required = false,
  error: explicitError,
  children,
}: CollapsibleSectionProps) {
  const depth = useContext(SectionDepthContext)
  const validation = useStepValidationContext()
  const activeError = explicitError ?? (sectionId ? validation.sectionError(sectionId) : undefined)
  const initialOpen = useContext(CollapseByDefaultContext) ? Boolean(activeError) : defaultOpen || Boolean(activeError)
  const [open, setOpen] = useState(initialOpen)
  const [settled, setSettled] = useState(initialOpen)

  const applyOpen = (next: boolean) => {
    if (next === open) return

    setSettled(false)
    setOpen(next)
  }

  // Auto-expand whenever this section has a validation error or a fresh Save attempt flags it.
  useEffect(() => {
    if (activeError) {
      applyOpen(true)
    }
  }, [activeError, validation.attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  useExpandAllSignal(applyOpen)
  useSettleAfterOpen(open, settled, setSettled)

  const isRow = depth > 0
  const variant = isRow ? 'sq-row' : 'sq-card'
  const stateClasses = `${open ? 'sq-open' : ''} ${open && settled ? 'sq-settled' : ''} ${activeError ? 'sq-has-error' : ''}`
  const headerPadding = isRow ? 'py-3.5' : 'py-3.5'
  const titleClasses = isRow
    ? 'text-[13.5px] font-semibold tracking-[-0.008em] text-[#1e293b]'
    : 'text-[13.5px] font-semibold tracking-[-0.01em] text-[#0f172a]'

  return (
    <section
      className={`${variant} ${stateClasses}`}
      data-section-id={sectionId}
      style={titleWidth ? ({ '--sq-title-col': `${titleWidth}px` } as React.CSSProperties) : undefined}
    >
      <button type="button" aria-expanded={open} onClick={() => applyOpen(!open)} className={`sq-header flex w-full items-start text-left ${headerPadding}`}>
        <span className={`sq-title-col leading-5 inline-flex items-center gap-2 ${titleClasses}`}>
          <span className="sq-title-accent" aria-hidden="true" />
          <span className="sq-title-text truncate">{title}</span>
          {required ? (
            <span className="text-[#d92d20] font-semibold -ml-0.5" title="Required" aria-hidden="true">*</span>
          ) : null}
        </span>
        <HeaderText open={open} subtitle={subtitle} summary={summary} />
        {activeError ? (
          <span className="inline-flex flex-shrink-0 whitespace-nowrap items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-[#d92d20] ring-1 ring-inset ring-rose-200">
            <ExclamationCircleFilled className="text-[10px]" />
            <span>{/required|blank|empty|missing|select at least/i.test(activeError) ? 'Required' : 'Invalid'}</span>
          </span>
        ) : null}
        <Chevron />
      </button>

      <div className="sq-collapse">
        <div className="sq-collapse-inner">
          <SectionDepthContext.Provider value={depth + 1}>
            <SectionBody fullWidth={fullWidth}>{children}</SectionBody>
          </SectionDepthContext.Provider>
        </div>
      </div>
    </section>
  )
}
