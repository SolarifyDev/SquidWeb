import React, { useEffect, useState } from 'react'

const REVEAL_DELAY_MS = 180

/**
 * Borderless, delayed-reveal route fallback:
 * - Fast or idle-prefetched route chunks settle in <180ms with zero visual flash.
 * - Slower lazy chunks softly reveal a calm, airy breathing cue without a clunky boxy frame
 *   that would jump when replaced by the incoming page's real layout.
 */
export const PageFallback: React.FC = () => {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), REVEAL_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [])

  if (!visible) return null

  return (
    <div
      className="mx-auto flex w-full max-w-[1480px] flex-col gap-5 px-6 sm:px-9 py-10 sq-skeleton-enter"
      aria-busy="true"
      aria-label="Loading page"
    >
      <div className="flex items-center gap-2.5 text-[13px] text-[#71717a]">
        <span className="inline-flex items-center gap-1" aria-hidden="true">
          <span className="sq-breath-dot" />
          <span className="sq-breath-dot" style={{ animationDelay: '180ms' }} />
          <span className="sq-breath-dot" style={{ animationDelay: '360ms' }} />
        </span>
      </div>
      <div className="space-y-3 opacity-75">
        <div className="sq-skeleton h-6 w-48 rounded-lg" />
        <div className="sq-skeleton h-3.5 w-72 max-w-full rounded-md" />
      </div>
    </div>
  )
}
