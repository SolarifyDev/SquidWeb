import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { usePolling } from './usePolling'

describe('usePolling', () => {
  it('keeps what is shown, and its pace, when a reload fails', async () => {
    const load = vi.fn().mockResolvedValueOnce('Shop').mockRejectedValue(new Error('offline'))
    const every = vi.fn(() => null)
    const { result } = renderHook(() => usePolling(load, '1', every))
    await waitFor(() => expect(result.current.data).toBe('Shop'))

    act(() => result.current.reload())
    await waitFor(() => expect(every).toHaveBeenCalledTimes(2))

    expect(result.current).toMatchObject({ data: 'Shop', error: null })
    expect(every).toHaveBeenLastCalledWith('Shop')
  })

  it('says that the first load of another key failed', async () => {
    const load = vi.fn().mockResolvedValueOnce('Shop').mockRejectedValue(new Error('offline'))
    const { result, rerender } = renderHook(({ id }) => usePolling(load, id, () => null), { initialProps: { id: '1' } })
    await waitFor(() => expect(result.current.data).toBe('Shop'))

    rerender({ id: '2' })

    await waitFor(() => expect(result.current.error).toEqual(new Error('offline')))
  })
})
