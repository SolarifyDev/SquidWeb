import React, { useState } from 'react'
import { ExpandAllContext, type ExpandAllSignal } from './CollapsibleSection'

const TOGGLE_BTN = 'text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-400 transition-colors hover:text-squid-blue'

// Scrollable body shared by every step editor: section rhythm + "Expand all / Collapse all".
export function StepFormBody({ children }: { children: React.ReactNode }) {
  const [signal, setSignal] = useState<ExpandAllSignal | null>(null)

  const broadcast = (open: boolean) => setSignal((prev) => ({ open, version: (prev?.version ?? 0) + 1 }))

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="px-6 pb-10 pt-3">
        <div className="mb-2 flex justify-end gap-4">
          <button type="button" className={TOGGLE_BTN} onClick={() => broadcast(true)}>Expand all</button>
          <button type="button" className={TOGGLE_BTN} onClick={() => broadcast(false)}>Collapse all</button>
        </div>

        <ExpandAllContext.Provider value={signal}>
          <div className="space-y-3">{children}</div>
        </ExpandAllContext.Provider>
      </div>
    </div>
  )
}
