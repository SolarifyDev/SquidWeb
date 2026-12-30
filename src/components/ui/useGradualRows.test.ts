import { act, renderHook } from '@testing-library/react'
import { FIRST_ROWS, ROWS_PER_STEP, useGradualRows } from './useGradualRows'

const numbers = (length: number) => Array.from({ length }, (_, index) => index)

function setup(rows: number[]) {
  return renderHook((props: { rows: number[] }) => useGradualRows(props.rows), { initialProps: { rows } })
}

const idle = (steps: number) => {
  for (let step = 0; step < steps; step += 1) act(() => { vi.advanceTimersToNextTimer() })
}

describe('useGradualRows', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('shows a list that fits the first screen whole', () => {
    const { result } = setup(numbers(FIRST_ROWS))

    expect(result.current).toHaveLength(FIRST_ROWS)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('shows the first screen at once and the rest a step at a time', () => {
    const rows = numbers(FIRST_ROWS + ROWS_PER_STEP + 1)
    const { result } = setup(rows)
    expect(result.current).toEqual(rows.slice(0, FIRST_ROWS))

    idle(1)
    expect(result.current).toEqual(rows.slice(0, FIRST_ROWS + ROWS_PER_STEP))

    idle(1)
    expect(result.current).toBe(rows)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('starts again from the first screen when a filter is cleared', () => {
    const rows = numbers(FIRST_ROWS + ROWS_PER_STEP * 4)
    const { result, rerender } = setup(rows)
    idle(4)
    expect(result.current).toBe(rows)

    rerender({ rows: rows.slice(0, 3) })
    expect(result.current).toHaveLength(3)

    rerender({ rows })
    expect(result.current).toHaveLength(FIRST_ROWS)
  })

  it('shows a row added to a finished list at once', () => {
    const { result, rerender } = setup(numbers(FIRST_ROWS + ROWS_PER_STEP))
    idle(1)

    rerender({ rows: numbers(FIRST_ROWS + ROWS_PER_STEP + 1) })
    expect(result.current).toHaveLength(FIRST_ROWS + ROWS_PER_STEP + 1)
  })

  it('stops when the list leaves the page', () => {
    const { unmount } = setup(numbers(FIRST_ROWS * 10))
    unmount()

    expect(vi.getTimerCount()).toBe(0)
  })
})
