import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as conversations from 'pages/apis/assistantConversation'
import * as follow from './followRun'
import type { FollowRequest } from './followRun'
import type { RunEvent } from './runEvents'
import { useAssistantChat } from './useAssistantChat'

vi.mock('pages/apis/assistantConversation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/assistantConversation')>()
  return { ...actual, listAssistantConversations: vi.fn(), createAssistantConversation: vi.fn(), getAssistantConversation: vi.fn(), sendAssistantMessage: vi.fn(), cancelAssistantRun: vi.fn() }
})
vi.mock('./followRun', () => ({ followRun: vi.fn() }))

const api = vi.mocked(conversations)
const followRun = vi.mocked(follow.followRun)

const at = '2026-12-15T10:00:00Z'
const conv = (id: string): conversations.AssistantConversation => ({ id, spaceId: 1, title: id, createdDate: at, updatedDate: at })
const message = (seq: number, role: string, text: string): conversations.AssistantMessage => ({ seq, role, text, isError: false, createdDate: at })
const run = (id: string, conversationId: string): conversations.AssistantRun => ({ id, conversationId, status: 'Running', createdDate: at })

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

const requests: FollowRequest[] = []
const texts = (chat: { thread: { kind?: string; text?: string }[] }) => JSON.stringify(chat.thread)

describe('useAssistantChat', () => {
  beforeEach(() => {
    requests.length = 0
    api.listAssistantConversations.mockResolvedValue({ items: [conv('A'), conv('B')], totalCount: 2 })
    api.getAssistantConversation.mockImplementation(async (id) => ({ ...conv(id), messages: [message(1, 'user', `old ${id}`)] }))
    followRun.mockImplementation((req) => { requests.push(req); return new Promise(() => {}) })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
  })

  it('ignoresTheAnswerToASendWhenAnotherConversationWasOpenedMeanwhile', async () => {
    const sent = deferred<conversations.AssistantMessageSent>()
    api.sendAssistantMessage.mockReturnValue(sent.promise)
    const { result } = renderHook(() => useAssistantChat(1))
    await waitFor(() => expect(result.current.conversations).toHaveLength(2))

    act(() => result.current.select('A'))
    await waitFor(() => expect(result.current.selectedId).toBe('A'))
    await waitFor(() => expect(result.current.loadingThread).toBe(false))
    let sending: Promise<boolean>
    act(() => { sending = result.current.send('from A') })

    act(() => result.current.select('B'))
    await waitFor(() => expect(result.current.loadingThread).toBe(false))
    await act(async () => { sent.resolve({ message: message(2, 'user', 'from A'), run: run('rA', 'A') }); await sending })

    expect(result.current.selectedId).toBe('B')
    expect(texts(result.current)).not.toContain('from A')
    expect(texts(result.current)).toContain('old B')
    expect(followRun).not.toHaveBeenCalled()
    expect(result.current.running).toBe(false)
    expect(result.current.notice).toBeNull()
  })

  it('doesNotSelectTheNewConversationWhenAnotherOneWasOpenedWhileItWasCreated', async () => {
    const created = deferred<conversations.AssistantConversation>()
    api.createAssistantConversation.mockReturnValue(created.promise)
    const { result } = renderHook(() => useAssistantChat(1))
    await waitFor(() => expect(result.current.conversations).toHaveLength(2))

    let sending: Promise<boolean>
    act(() => { sending = result.current.send('first') })
    act(() => result.current.select('B'))
    await waitFor(() => expect(result.current.loadingThread).toBe(false))
    await act(async () => { created.resolve(conv('N')); await sending })

    expect(result.current.selectedId).toBe('B')
    expect(api.sendAssistantMessage).not.toHaveBeenCalled()
    expect(texts(result.current)).toContain('old B')
  })

  it('abortsThePreviousStreamWhenAnotherRunIsFollowed', async () => {
    api.createAssistantConversation.mockResolvedValue(conv('N'))
    api.sendAssistantMessage.mockResolvedValueOnce({ message: message(1, 'user', 'one'), run: run('r1', 'N') }).mockResolvedValueOnce({ message: message(2, 'user', 'two'), run: run('r2', 'N') })
    const { result } = renderHook(() => useAssistantChat(1))
    await waitFor(() => expect(result.current.conversations).toHaveLength(2))

    await act(async () => { await result.current.send('one') })
    expect(requests).toHaveLength(1)
    expect(requests[0].signal.aborted).toBe(false)

    await act(async () => { await result.current.send('two') })

    expect(requests).toHaveLength(2)
    expect(requests[0].signal.aborted).toBe(true)
    expect(requests[1].signal.aborted).toBe(false)
  })

  it('readsTheConversationOnceWhenReopeningOneWithManyCompletedTurns', async () => {
    api.getAssistantConversation.mockImplementation(async (id) => ({ ...conv(id), messages: [message(1, 'user', 'q')], activeRun: run('r9', id) }))
    const { result } = renderHook(() => useAssistantChat(1))
    await waitFor(() => expect(result.current.conversations).toHaveLength(2))

    act(() => result.current.select('A'))
    await waitFor(() => expect(requests).toHaveLength(1))
    vi.useFakeTimers()
    const reads = api.getAssistantConversation.mock.calls.length

    act(() => { for (let seq = 1; seq <= 5; seq += 1) requests[0].onEvent({ seq, kind: 'turn.completed', payload: { turn: seq } } as RunEvent) })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })

    expect(api.getAssistantConversation.mock.calls.length - reads).toBeLessThanOrEqual(1)
  })
})
