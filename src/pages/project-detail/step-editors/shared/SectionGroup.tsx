import React from 'react'
import { SectionDepthContext } from './CollapsibleSection'

// A clearly labelled domain card whose child sections render as staggered two-column rows beneath a frosted slate header band.
export function SectionGroup({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="sq-card sq-settled">
      <div className="sq-group-band flex items-center justify-between gap-3 px-5 py-2.5">
        <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.085em] text-[#475569]">
          <span className="h-3 w-[3px] rounded-full bg-[#0071e3]/75" aria-hidden="true" />
          <span>{title}</span>
        </span>
        {description ? <span className="text-[12px] text-[#64748b]">{description}</span> : null}
      </div>

      <SectionDepthContext.Provider value={1}>
        <div className="sq-group-rows">{children}</div>
      </SectionDepthContext.Provider>
    </section>
  )
}
