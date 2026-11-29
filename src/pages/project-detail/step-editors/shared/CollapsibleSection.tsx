import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import './step-form.css'

interface CollapsibleSectionProps {
  title: string
  subtitle?: React.ReactNode
  summary?: React.ReactNode
  defaultOpen?: boolean
  fullWidth?: boolean
  titleWidth?: number
  children: React.ReactNode
}

export interface ExpandAllSignal {
  open: boolean
  version: number
}

const TITLE_WIDTH = 200
const SETTLE_DELAY_MS = 280

// Depth 0 renders as an isolated card; anything nested inside a section or group renders as a flat row.
export const SectionDepthContext = createContext(0)

// Set by the host for saved steps: every section starts collapsed so its summary reads at a glance (Octopus behaviour).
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
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" className="sq-chevron mt-[1px] ml-auto flex-shrink-0 text-slate-400" aria-hidden>
      <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
    </svg>
  )
}

// Collapsed → the current-value summary (when given); expanded → the help text. Keyed so the swap fades.
function HeaderText({ open, subtitle, summary }: { open: boolean; subtitle?: React.ReactNode; summary?: React.ReactNode }) {
  const showSummary = !open && summary != null
  const text = showSummary ? summary : subtitle

  if (!text) return null

  return (
    <span key={showSummary ? 'summary' : 'subtitle'} className={`sq-swap min-w-0 flex-1 text-[13px] leading-5 ${showSummary ? 'text-slate-600' : 'text-slate-500'}`}>
      {text}
    </span>
  )
}

function SectionBody({ fullWidth, titleWidth, children }: { fullWidth: boolean; titleWidth: number; children: React.ReactNode }) {
  if (fullWidth) return <div className="sq-body px-5 py-4">{children}</div>

  return (
    <div className="flex gap-4 px-5 py-4">
      <div className="flex-shrink-0" style={{ width: titleWidth }} />
      <div className="sq-body min-w-0 flex-1" style={{ maxWidth: 560 }}>{children}</div>
    </div>
  )
}

export function CollapsibleSection({ title, subtitle, summary, defaultOpen = false, fullWidth = false, titleWidth = TITLE_WIDTH, children }: CollapsibleSectionProps) {
  const depth = useContext(SectionDepthContext)
  const initialOpen = useContext(CollapseByDefaultContext) ? false : defaultOpen
  const [open, setOpen] = useState(initialOpen)
  const [settled, setSettled] = useState(initialOpen)

  const applyOpen = (next: boolean) => {
    if (next === open) return

    setSettled(false)
    setOpen(next)
  }

  useExpandAllSignal(applyOpen)
  useSettleAfterOpen(open, settled, setSettled)

  const isRow = depth > 0
  const variant = isRow ? 'sq-row' : 'sq-card'
  const stateClasses = `${open ? 'sq-open' : ''} ${open && settled ? 'sq-settled' : ''}`
  const headerPadding = isRow ? 'px-5 py-3' : 'px-5 py-3.5'
  const titleClasses = isRow ? 'text-[13px] font-medium text-slate-700' : 'text-sm font-semibold text-slate-800'

  return (
    <section className={`${variant} ${stateClasses}`}>
      <button type="button" aria-expanded={open} onClick={() => applyOpen(!open)} className={`sq-header flex w-full items-start gap-4 text-left ${headerPadding}`}>
        <span className={`flex-shrink-0 leading-5 ${titleClasses}`} style={{ width: titleWidth }}>
          {title}
        </span>
        <HeaderText open={open} subtitle={subtitle} summary={summary} />
        <Chevron />
      </button>

      <div className="sq-collapse">
        <div className="sq-collapse-inner">
          <SectionDepthContext.Provider value={depth + 1}>
            <SectionBody fullWidth={fullWidth} titleWidth={titleWidth}>{children}</SectionBody>
          </SectionDepthContext.Provider>
        </div>
      </div>
    </section>
  )
}
