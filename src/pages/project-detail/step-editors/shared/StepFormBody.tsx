import React, { useState } from 'react'
import { ExpandAllContext, type ExpandAllSignal } from './CollapsibleSection'
import { StepValidationBanner, StepValidationContext, type StepValidationContextValue } from './StepValidation'

interface StepFormBodyProps {
  children: React.ReactNode
  validation?: StepValidationContextValue
}

// Scrollable body shared by every step editor: floating cards on quiet alabaster canvas + segmented Expand/Collapse pill + smart validation banner.
export function StepFormBody({ children, validation }: StepFormBodyProps) {
  const [signal, setSignal] = useState<ExpandAllSignal | null>(null)

  const broadcast = (open: boolean) => setSignal((prev) => ({ open, version: (prev?.version ?? 0) + 1 }))

  const body = (
    <div className="min-h-0 flex-1 overflow-y-auto bg-[#f6f6f4]">
      <div className="mx-auto max-w-[1040px] px-6 pb-12 pt-4">
        <div className="mb-3.5 flex items-center justify-between gap-3">
          <span className="text-[12px] text-[#71717a]">
            Fields marked <span className="font-semibold text-[#d92d20]">*</span> are required
          </span>
          <div className="inline-flex items-center rounded-lg border border-black/[0.08] bg-white p-0.5 shadow-[0_1px_2px_rgba(24,24,27,0.03)]">
            <button
              type="button"
              className="rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#52525b] transition-colors hover:bg-black/[0.04] hover:text-[#18181b] cursor-pointer"
              onClick={() => broadcast(true)}
            >
              Expand all
            </button>
            <span className="h-3 w-px bg-black/[0.08]" aria-hidden />
            <button
              type="button"
              className="rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#52525b] transition-colors hover:bg-black/[0.04] hover:text-[#18181b] cursor-pointer"
              onClick={() => broadcast(false)}
            >
              Collapse all
            </button>
          </div>
        </div>

        {validation ? (
          <StepValidationBanner issues={validation.issues} onJump={validation.jumpToIssue} />
        ) : null}

        <ExpandAllContext.Provider value={signal}>
          <div className="space-y-4">{children}</div>
        </ExpandAllContext.Provider>
      </div>
    </div>
  )

  if (!validation) return body

  return (
    <StepValidationContext.Provider value={validation}>
      {body}
    </StepValidationContext.Provider>
  )
}
