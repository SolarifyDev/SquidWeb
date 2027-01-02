import type { ReactNode } from 'react'

interface TriggerSectionProps {
  title: string
  headingId: string
  delayMs?: number
  actions?: ReactNode
  children: ReactNode
}

export function TriggerSection({ title, headingId, delayMs = 0, actions, children }: TriggerSectionProps) {
  return (
    <section
      aria-labelledby={headingId}
      className="min-w-0 animate-step-enter border-b border-[var(--sq-border-hairline)] last:border-b-0"
      style={delayMs ? { animationDelay: `${delayMs}ms` } : undefined}
    >
      <div className="flex min-h-[39px] flex-wrap items-center justify-between gap-2 border-b border-[var(--sq-border-hairline)] bg-[#fbfaf8] px-6 py-2">
        <h2 id={headingId} className="m-0 text-[13px] font-semibold leading-5 text-[var(--sq-text-primary)]">{title}</h2>
        {actions && <div className="-my-1.5 flex items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  )
}
