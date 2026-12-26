import { useEffect, useState } from 'react'

/** About one screen. */
export const FIRST_ROWS = 20
export const ROWS_PER_STEP = 15

function whenIdle(task: () => void): () => void {
  // Safari has no requestIdleCallback.
  if (!('requestIdleCallback' in window)) {
    const timer = setTimeout(task, 16)
    return () => clearTimeout(timer)
  }

  const handle = window.requestIdleCallback(task, { timeout: 200 })
  return () => window.cancelIdleCallback(handle)
}

/**
 * How many rows of a long list to show: the first screen at once and the rest while the browser is idle, so that opening the page never
 * freezes it. Every row does end up in the page: the browser's own search would otherwise miss those further down.
 */
export function useGradualCount(total: number): number {
  const [count, setCount] = useState(FIRST_ROWS)
  const done = count >= total

  // A complete list keeps room for the next added row, and none for the many that come back when a filter is cleared.
  const roomWhenDone = Math.max(FIRST_ROWS, total + ROWS_PER_STEP)
  if (done && count !== roomWhenDone) setCount(roomWhenDone)

  useEffect(() => {
    if (done) return undefined

    return whenIdle(() => setCount((current) => current + ROWS_PER_STEP))
  }, [count, done])

  return Math.min(count, total)
}

export function useGradualRows<T>(rows: T[]): T[] {
  const count = useGradualCount(rows.length)

  return count === rows.length ? rows : rows.slice(0, count)
}
