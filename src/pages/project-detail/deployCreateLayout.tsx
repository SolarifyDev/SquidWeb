import type { ReactNode } from 'react'
import { SectionDepthContext } from './step-editors/shared/CollapsibleSection'

export function ExecutionOptionsHeader({ breadcrumb, title, actions, controls }: {
  breadcrumb: ReactNode
  title: ReactNode
  actions: ReactNode
  controls?: ReactNode
}) {
  return (
    <header className="sticky top-0 z-10 rounded-xl border border-slate-200/70 bg-[#fbfaf8] px-6 pb-3 pt-5 shadow-card">
      {breadcrumb}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-semibold tracking-[-0.02em] text-slate-900">{title}</h1>
        <div className="flex items-center gap-3">{actions}</div>
      </div>
      {controls}
    </header>
  )
}

export function ExecutionOptionsCard({ children }: { children: ReactNode }) {
  return (
    <div className="animate-step-enter divide-y divide-slate-100 rounded-xl border border-slate-200/70 bg-white shadow-card" style={{ animationDelay: '40ms' }}>
      <SectionDepthContext.Provider value={1}>{children}</SectionDepthContext.Provider>
    </div>
  )
}
