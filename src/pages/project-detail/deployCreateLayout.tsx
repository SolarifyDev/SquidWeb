import type { ReactNode } from 'react'
import { SectionDepthContext } from './step-editors/shared/CollapsibleSection'

export function ExecutionOptionsHeader({ breadcrumb, title, actions, controls }: {
  breadcrumb: ReactNode
  title: ReactNode
  actions: ReactNode
  controls?: ReactNode
}) {
  return (
    <header className="sticky top-0 z-10 rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-6 pb-3 pt-5 shadow-[var(--sq-shadow-card)]">
      {breadcrumb}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-semibold tracking-[-0.02em] text-[var(--sq-text-primary)]">{title}</h1>
        <div className="flex items-center gap-2.5">{actions}</div>
      </div>
      {controls}
    </header>
  )
}

export function ExecutionOptionsCard({ children }: { children: ReactNode }) {
  return (
    <div
      className="sq-row-list animate-step-enter rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] shadow-[var(--sq-shadow-card)] [&>.sq-row:first-child>.sq-header]:rounded-t-[11px] [&>.sq-row:last-child:not(.sq-open)>.sq-header]:rounded-b-[11px]"
      style={{ animationDelay: '40ms' }}
    >
      <SectionDepthContext.Provider value={1}>{children}</SectionDepthContext.Provider>
    </div>
  )
}
