import React from 'react'
import { SectionDepthContext } from './CollapsibleSection'

// A labelled card whose child sections render as hairline-divided rows beneath the label band.
export function SectionGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="sq-card sq-settled">
      <div className="sq-group-band px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">{title}</div>

      <SectionDepthContext.Provider value={1}>
        <div className="sq-body px-5 py-4">{children}</div>
      </SectionDepthContext.Provider>
    </section>
  )
}
