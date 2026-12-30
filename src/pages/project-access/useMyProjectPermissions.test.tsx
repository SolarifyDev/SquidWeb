import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SpaceContext } from 'contexts/SpaceContext'
import { ApiError } from 'utils/request'
import { useMyProjectPermissions } from './useMyProjectPermissions'

const read = vi.fn()

vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: (...args: unknown[]) => read(...args) }))

const answer = { projectId: 7, permissions: [], asMember: [] }
const refusal = (status: number) => new ApiError('No', status, status)

let spaceId = 3

const start = () => renderHook(() => useMyProjectPermissions(7), { wrapper: ({ children }) => <SpaceContext.Provider value={{ space: { id: spaceId, slug: `Spaces-${spaceId}`, name: 'One' } }}>{children}</SpaceContext.Provider> })

beforeEach(() => {
  read.mockReset()
  spaceId = 3
})

describe('useMyProjectPermissions', () => {
  it('asksAgain_InAnotherSpace_AndForgetsWhatTheFirstOneSaid', async () => {
    read.mockRejectedValueOnce(refusal(403))
    const { result, rerender } = start()
    await waitFor(() => expect(result.current.mine).toBeNull())

    read.mockResolvedValue(answer)
    spaceId = 4
    rerender()

    expect(result.current.mine).toBeUndefined()
    await waitFor(() => expect(result.current.mine).toEqual(answer))
  })

  it.each([
    [refusal(403), null],
    [refusal(404), null],
    [refusal(500), null],
    [new Error('Network Error'), answer],
  ])('readAgain_ForgetsItUnlessThereIsNoAnswer_%#', async (failure, expected) => {
    read.mockResolvedValueOnce(answer)
    const { result } = start()
    await waitFor(() => expect(result.current.mine).toEqual(answer))

    read.mockRejectedValue(failure)
    await act(async () => result.current.reload())

    expect(read).toHaveBeenCalledTimes(2)
    expect(result.current.mine).toEqual(expected)
  })
})
