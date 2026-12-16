import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from 'pages/apis/assistantRunner'
import { RUNNERS_LIST_TWO } from 'pages/apis/assistantRunnerExamples'
import { useMyComputers } from './useMyComputers'

vi.mock('pages/apis/assistantRunner', () => ({ listAssistantRunners: vi.fn() }))
const list = vi.mocked(api.listAssistantRunners)

describe('useMyComputers', () => {
  beforeEach(() => { list.mockResolvedValue(RUNNERS_LIST_TWO.items) })
  afterEach(() => { vi.useRealTimers(); vi.resetAllMocks() })

  it('readsNothingWhileDisabled', async () => {
    const { result } = renderHook(() => useMyComputers(false))

    await act(async () => { await Promise.resolve() })
    expect(list).not.toHaveBeenCalled()
    expect(result.current.loaded).toBe(false)
  })

  it('readsTheListOnceWhenEnabledAndSaysItIsLoaded', async () => {
    const { result } = renderHook(() => useMyComputers(true))

    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.runners).toHaveLength(2)
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('readsAgainAtTheIntervalWhileEnabledAndStopsWhenDisabled', async () => {
    vi.useFakeTimers()
    const { rerender } = renderHook(({ on }) => useMyComputers(on, 1000), { initialProps: { on: true } })

    await act(async () => { await vi.advanceTimersByTimeAsync(2100) })
    expect(list).toHaveBeenCalledTimes(3)

    rerender({ on: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(list).toHaveBeenCalledTimes(3)
  })

  it('keepsTheLastGoodListWhenALaterReadFails_AndSaysWhy', async () => {
    const { result } = renderHook(() => useMyComputers(true))
    await waitFor(() => expect(result.current.runners).toHaveLength(2))

    list.mockRejectedValue(new Error('network down'))
    await act(async () => { await result.current.reload() })

    expect(result.current.runners).toHaveLength(2)
    expect(result.current.error).toBe('network down')
  })

  it('isLoadedEvenWhenTheFirstReadFails_SoNothingWaitsForeverOnIt', async () => {
    list.mockRejectedValue(new Error('boom'))
    const { result } = renderHook(() => useMyComputers(true))

    await waitFor(() => expect(result.current.loaded).toBe(true))
    expect(result.current.runners).toEqual([])
  })

  it('ignoresAnOlderReadThatAnswersAfterANewerOne', async () => {
    let first!: (value: typeof RUNNERS_LIST_TWO.items) => void
    list.mockImplementationOnce(() => new Promise((resolve) => { first = resolve }))
    const { result } = renderHook(() => useMyComputers(true))

    list.mockResolvedValueOnce([RUNNERS_LIST_TWO.items[0]])
    await act(async () => { await result.current.reload() })
    await act(async () => { first(RUNNERS_LIST_TWO.items) })

    expect(result.current.runners).toHaveLength(1)
  })
})
