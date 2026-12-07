import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

interface DetailHeaderProps {
  backTo: string
  backLabel: string
  current: ReactNode
  title: string
  meta?: ReactNode
  actions?: ReactNode
}

export function ProjectDetailHeader({ backTo, backLabel, current, title, meta, actions }: DetailHeaderProps) {
  return (
    <header className="relative z-40 px-6 pb-5 pt-5">
      <nav aria-label="Breadcrumb" className="mb-1.5 text-[13px] text-slate-500">
        <Link to={backTo} className="text-squid-blue hover:underline">{backLabel}</Link>
        <span aria-hidden className="mx-1.5 text-slate-300">/</span>
        <span aria-current="page" className="font-mono">{current}</span>
      </nav>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 break-words text-2xl font-semibold text-slate-900">{title}</h1>
          {meta}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  )
}

interface DetailSectionProps {
  title: string
  headingId: string
  delayMs: number
  actions?: ReactNode
  children: ReactNode
}

export function ProjectDetailSection({ title, headingId, delayMs, actions, children }: DetailSectionProps) {
  return (
    <section aria-labelledby={headingId} className="min-w-0 animate-step-enter border-t border-slate-200/70" style={{ animationDelay: `${delayMs}ms` }}>
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#fbfaf8] px-6 py-2.5 shadow-[inset_0_-1px_0_rgba(15,23,42,0.07)]">
        <h2 id={headingId} className="m-0 text-[13px] font-semibold text-slate-800">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}
