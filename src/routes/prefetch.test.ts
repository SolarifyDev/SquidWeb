import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { subscribeInFlight } from 'utils/request'
import { whenQuiet } from './prefetch'

vi.mock('utils/request', () => ({ subscribeInFlight: vi.fn() }))

const unsubscribe = vi.fn()
let requestsAre: (inFlight: number) => void

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(subscribeInFlight).mockImplementation((listener) => {
    requestsAre = (inFlight) => listener({ inFlight } as Parameters<typeof listener>[0])
    requestsAre(0)
    return unsubscribe
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

it('waits until no request has been in flight for a moment, and runs once', () => {
  const task = vi.fn()
  whenQuiet(task)

  vi.advanceTimersByTime(300)
  requestsAre(2)
  vi.advanceTimersByTime(5_000)
  requestsAre(0)
  vi.advanceTimersByTime(300)
  requestsAre(1)
  requestsAre(0)
  vi.advanceTimersByTime(399)
  expect(task).not.toHaveBeenCalled()

  vi.advanceTimersByTime(1)
  expect(task).toHaveBeenCalledTimes(1)
  expect(unsubscribe).toHaveBeenCalledTimes(1)
})

it('does not run once the page is left', () => {
  const task = vi.fn()
  const cancel = whenQuiet(task)

  cancel()
  vi.advanceTimersByTime(5_000)

  expect(task).not.toHaveBeenCalled()
  expect(unsubscribe).toHaveBeenCalledTimes(1)
})
