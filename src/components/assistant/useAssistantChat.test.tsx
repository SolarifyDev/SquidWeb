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

  it('keepsEarlierApprovalOutcomesVisibleAcrossLaterTurnsInTheSameConversation', async () => {
    const confirmation = { planId: 'p1', risk: 2, expiresAt: '2026-12-20T10:00:00Z', operations: [{ ref: 'op', operationId: 'Deployment_CreateDeployment', summary: 'Deploy Web Shop 1.1.0 to Development' }] }
    let finishFirst!: (outcome: follow.FollowOutcome) => void
    followRun
      .mockImplementationOnce((req) => { requests.push(req); return new Promise((resolve) => { finishFirst = resolve }) })
      .mockImplementationOnce((req) => { requests.push(req); return new Promise(() => {}) })
    api.createAssistantConversation.mockResolvedValue(conv('C1'))
    api.sendAssistantMessage
      .mockResolvedValueOnce({ message: message(1, 'user', 'deploy 1'), run: run('r1', 'C1') })
      .mockResolvedValueOnce({ message: message(5, 'user', 'what next'), run: run('r2', 'C1') })
    api.getAssistantConversation.mockResolvedValue({
      ...conv('C1'),
      messages: [
        message(1, 'user', 'deploy 1'),
        { seq: 2, role: 'assistant', text: '', toolCalls: [{ id: 'call-1', name: 'squid_apply_plan' }], isError: false, createdDate: at },
        { seq: 3, role: 'tool', toolCallId: 'call-1', text: 'Deployed', isError: false, createdDate: at },
        message(4, 'assistant', 'Done'),
      ],
    })

    const { result } = renderHook(() => useAssistantChat(1))
    await waitFor(() => expect(result.current.conversations).toHaveLength(2))

    await act(async () => { await result.current.send('deploy 1') })
    act(() => {
      requests[0].onEvent({ seq: 1, kind: 'approval.requested', payload: { planId: 'p1', toolCallId: 'call-1', expiresAt: confirmation.expiresAt, confirmation } })
      requests[0].onEvent({ seq: 2, kind: 'approval.decided', payload: { planId: 'p1', outcome: 'approved' } })
      requests[0].onEvent({ seq: 3, kind: 'run.finished', payload: { status: 'Completed' } })
    })
    await act(async () => { finishFirst({ kind: 'finished' }) })
    await waitFor(() => expect(result.current.running).toBe(false))

    await act(async () => { await result.current.send('what next') })

    const approvals = result.current.thread.filter((e) => e.kind === 'approval')
    expect(approvals).toHaveLength(1)
    expect(approvals[0]).toMatchObject({ kind: 'approval', finished: true, approval: { planId: 'p1', outcome: 'approved' } })
  })

  it('autoReopensTheMostRecentConversationAndRespectsExplicitStartNew', async () => {
    const { result } = renderHook(() => useAssistantChat(101, { autoReopen: true }))

    await waitFor(() => expect(result.current.selectedId).toBe('A'))
    await waitFor(() => expect(result.current.loadingThread).toBe(false))

    act(() => result.current.startNew())
    expect(result.current.selectedId).toBeNull()
  })

  it('prioritizesAConversationWaitingForApprovalOverANewerIdleOneOnAutoReopen', async () => {
    const waitingPlan = {
      planId: 'p-wait',
      spaceId: 102,
      status: 1,
      expiresAt: '2026-12-20T10:00:00Z',
      createdDate: at,
      conversationId: 'B',
      runId: 'r-wait',
      confirmation: { planId: 'p-wait', risk: 2, expiresAt: '2026-12-20T10:00:00Z', operations: [] },
    }
    api.getAssistantConversation.mockImplementation(async (id) => ({
      ...conv(id),
      messages: [message(1, 'user', `old ${id}`)],
      activeRun: id === 'B' ? { ...run('r-wait', 'B'), status: 'AwaitingApproval' } : null,
    }))

    const { result } = renderHook(() => useAssistantChat(102, { autoReopen: true, pendingApprovals: [waitingPlan] }))

    await waitFor(() => expect(result.current.selectedId).toBe('B'))
    expect(result.current.conversationStatuses.B).toBe('AwaitingApproval')
  })

  it('tracksLiveRunAndApprovalStatusesPerConversation', async () => {
    const confirmation = { planId: 'p1', risk: 2, expiresAt: '2026-12-20T10:00:00Z', operations: [] }
    let finish!: (outcome: follow.FollowOutcome) => void
    followRun.mockImplementationOnce((req) => { requests.push(req); return new Promise((resolve) => { finish = resolve }) })
    api.createAssistantConversation.mockResolvedValue(conv('C1'))
    api.sendAssistantMessage.mockResolvedValueOnce({ message: message(1, 'user', 'go'), run: run('r1', 'C1') })

    const { result } = renderHook(() => useAssistantChat(1))
    await waitFor(() => expect(result.current.conversations).toHaveLength(2))

    await act(async () => { await result.current.send('go') })
    expect(result.current.conversationStatuses.C1).toBe('Running')

    act(() => {
      requests[0].onEvent({ seq: 1, kind: 'approval.requested', payload: { planId: 'p1', toolCallId: 'call-1', expiresAt: confirmation.expiresAt, confirmation } })
    })
    expect(result.current.conversationStatuses.C1).toBe('AwaitingApproval')

    act(() => { result.current.markDecided('p1', 'rejected') })
    expect(result.current.conversationStatuses.C1).toBe('Running')

    act(() => { requests[0].onEvent({ seq: 2, kind: 'run.finished', payload: { status: 'Completed' } }) })
    await act(async () => { finish({ kind: 'finished' }) })
    await waitFor(() => expect(result.current.conversationStatuses.C1).toBeUndefined())
  })
})
