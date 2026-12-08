import React, { useEffect, useRef, useState } from 'react'

const IS_TEST = import.meta.env.MODE === 'test'

/**
 * Delays revealing a loading indicator by `delayMs` so fast (<150ms) responses
 * never flash a jarring skeleton box. Returns `true` only once loading has
 * genuinely lasted past the grace period.
 */
export function useDelayedLoading(active: boolean, delayMs = 150): boolean {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!active) {
      setVisible(false)
      return
    }
    if (IS_TEST || delayMs <= 0) {
      setVisible(true)
      return
    }
    const timer = window.setTimeout(() => setVisible(true), delayMs)
    return () => window.clearTimeout(timer)
  }, [active, delayMs])

  return visible
}

interface SmoothLoadingOptions {
  /** Wait this long before fading in a skeleton so fast loads show zero flash. */
  delayMs?: number
  /** Once a skeleton has become visible, hold it at least this long to prevent 30ms blinks. */
  minVisibleMs?: number
  /** When warm/cached data is already on screen, never replace it with a skeleton. */
  hasData?: boolean
}

export interface SmoothLoadingState {
  /** True when the page should display a calm skeleton (only on cold waits > delayMs). */
  showSkeleton: boolean
  /** True during the initial 0..delayMs grace window before a skeleton fades in. */
  inGracePeriod: boolean
  /** True when warm data is already visible and a background refresh is running. */
  isRefreshing: boolean
  /** True while holding the cold loading surface (either grace window or visible skeleton). */
  isColdLoading: boolean
}

/**
 * Humane, anti-flicker loading state controller:
 * - Warm/cached data (`hasData: true`): never flashes a skeleton; exposes subtle `isRefreshing`.
 * - Fast cold load (< 150ms): stays calm during the grace window, then smoothly glides data in.
 * - Slower cold load (> 150ms): fades in a calm skeleton and holds at least `minVisibleMs` so it never blinks.
 */
export function useSmoothLoading(
  loading: boolean,
  options: SmoothLoadingOptions = {},
): SmoothLoadingState {
  const { delayMs = 150, minVisibleMs = 240, hasData = false } = options
  const [skeletonShown, setSkeletonShown] = useState(false)
  const shownAtRef = useRef<number | null>(null)

  useEffect(() => {
    if (hasData) {
      shownAtRef.current = null
      setSkeletonShown(false)
      return
    }

    if (loading) {
      if (IS_TEST || delayMs <= 0) {
        shownAtRef.current = Date.now()
        setSkeletonShown(true)
        return
      }
      const timer = window.setTimeout(() => {
        shownAtRef.current = Date.now()
        setSkeletonShown(true)
      }, delayMs)
      return () => window.clearTimeout(timer)
    }

    if (skeletonShown && shownAtRef.current !== null && !IS_TEST && minVisibleMs > 0) {
      const elapsed = Date.now() - shownAtRef.current
      const remaining = minVisibleMs - elapsed
      if (remaining > 16) {
        const timer = window.setTimeout(() => {
          shownAtRef.current = null
          setSkeletonShown(false)
        }, remaining)
        return () => window.clearTimeout(timer)
      }
    }

    shownAtRef.current = null
    setSkeletonShown(false)
  }, [loading, hasData, delayMs, minVisibleMs, skeletonShown])

  if (hasData) {
    return {
      showSkeleton: false,
      inGracePeriod: false,
      isRefreshing: loading,
      isColdLoading: false,
    }
  }

  const isColdLoading = loading || skeletonShown
  return {
    showSkeleton: skeletonShown,
    inGracePeriod: loading && !skeletonShown,
    isRefreshing: false,
    isColdLoading,
  }
}

interface CalmLoadingPlaceholderProps {
  /** Number of soft shimmer rows to reveal if loading lasts beyond the grace period. */
  rows?: number
  /** Minimum height kept steady during the quiet grace period to prevent layout jump. */
  minHeight?: number
  /** Accessible label for screen readers and tests. */
  label?: string
  /** Optional variant matching card body vs detail form proportions. */
  variant?: 'list' | 'detail' | 'grid'
  /** Delay before revealing shimmer lines (defaults to 150ms). */
  delayMs?: number
}

/**
 * Unified calm loading surface:
 * - 0..150ms: quiet, clean canvas (zero grey-box flash on fast loads) while staying semantically `aria-busy`.
 * - >150ms: softly fades in a whisper-thin top loading sheen and low-contrast airy shimmer lines.
 */
export const CalmLoadingPlaceholder: React.FC<CalmLoadingPlaceholderProps> = ({
  rows = 3,
  minHeight = 168,
  label = 'Loading',
  variant = 'list',
  delayMs = 150,
}) => {
  const revealed = useDelayedLoading(true, delayMs)

  return (
    <div
      className="relative overflow-hidden"
      style={{ minHeight }}
      aria-busy="true"
      aria-label={label}
    >
      <div
        className="sq-loading-sheen"
        style={{ opacity: revealed ? 1 : 0 }}
        aria-hidden="true"
      />
      <div
        className="transition-opacity duration-300 ease-out"
        style={{ opacity: revealed ? 1 : 0 }}
      >
        {variant === 'detail' ? (
          <div className="space-y-4 px-6 py-6">
            <div className="sq-skeleton h-4 w-44 rounded-md" />
            <div className="space-y-2.5 pt-1">
              <div className="sq-skeleton h-3 w-full max-w-[560px] rounded-md" />
              <div className="sq-skeleton h-3 w-4/5 max-w-[420px] rounded-md" />
            </div>
            <div className="space-y-3 pt-3">
              {Array.from({ length: rows }, (_, i) => (
                <div
                  key={i}
                  className="sq-skeleton h-11 rounded-[10px]"
                  style={{ width: `${94 - (i % 3) * 8}%` }}
                />
              ))}
            </div>
          </div>
        ) : variant === 'grid' ? (
          <div className="divide-y divide-black/[0.045]">
            {Array.from({ length: rows }, (_, i) => (
              <div key={i} className="flex items-center gap-6 px-5 py-4">
                <div className="sq-skeleton h-3.5 rounded-md" style={{ width: 96 + (i % 3) * 24 }} />
                <div className="sq-skeleton h-3.5 w-32 rounded-md" />
                <div className="hidden sm:block sq-skeleton h-3.5 w-28 rounded-md" />
              </div>
            ))}
          </div>
        ) : (
          <div className="divide-y divide-black/[0.045]">
            {Array.from({ length: rows }, (_, index) => (
              <div key={index} className="flex items-center gap-3.5 px-5 py-4">
                <span className="sq-skeleton h-9 w-9 flex-shrink-0 rounded-[10px]" />
                <div className="flex-1 space-y-2">
                  <div className="sq-skeleton h-3 rounded-md" style={{ width: `${30 + ((index * 17) % 28)}%` }} />
                  <div className="sq-skeleton h-2.5 rounded-md" style={{ width: `${46 + ((index * 11) % 26)}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
