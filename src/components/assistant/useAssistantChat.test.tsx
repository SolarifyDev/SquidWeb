import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as conversations from 'pages/apis/assistantConversation'
import type { PlanApproval } from 'pages/apis/planApproval'
import { ApiError } from 'utils/request'
import { loadApprovalHistory, loadRunEndStatus, saveApprovalHistory, saveRunEndStatus } from './approvalHistory'
import * as follow from './followRun'
import type { FollowRequest } from './followRun'
import type { RunEvent } from './runEvents'
import { mergeConversationPages, useAssistantChat } from './useAssistantChat'

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear() { store.clear() },
    getItem(key: string) { return store.has(key) ? store.get(key)! : null },
    key(index: number) { return [...store.keys()][index] ?? null },
    removeItem(key: string) { store.delete(key) },
    setItem(key: string, value: string) { store.set(key, String(value)) },
  }
}

vi.mock('pages/apis/assistantConversation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/assistantConversation')>()
  return { ...actual, listAssistantConversations: vi.fn(), createAssistantConversation: vi.fn(), getAssistantConversation: vi.fn(), sendAssistantMessage: vi.fn(), cancelAssistantRun: vi.fn(), deleteAssistantConversation: vi.fn() }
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

  describe('PR #141 review regressions with real storage', () => {
    let origLocal: PropertyDescriptor | undefined
    let origSession: PropertyDescriptor | undefined

    beforeEach(() => {
      origLocal = Object.getOwnPropertyDescriptor(window, 'localStorage')
      origSession = Object.getOwnPropertyDescriptor(window, 'sessionStorage')
      Object.defineProperty(window, 'localStorage', { value: createMemoryStorage(), configurable: true, writable: true })
      Object.defineProperty(window, 'sessionStorage', { value: createMemoryStorage(), configurable: true, writable: true })
    })

    afterEach(() => {
      if (origLocal) Object.defineProperty(window, 'localStorage', origLocal)
      if (origSession) Object.defineProperty(window, 'sessionStorage', origSession)
    })

    it('B2: switchingSpaceWithDrawerOpenDoesNotSelectAConversationFromThePreviousSpace', async () => {
      const space1Open: conversations.AssistantConversation = { id: 's1-c1', spaceId: 1, title: 'Space 1 open', createdDate: at, updatedDate: at }
      const space1Waiting: conversations.AssistantConversation = { id: 's1-c2', spaceId: 1, title: 'Space 1 waiting', createdDate: at, updatedDate: at }
      const space2Conv: conversations.AssistantConversation = { id: 's2-c1', spaceId: 2, title: 'Space 2 chat', createdDate: at, updatedDate: at }
      const space1Approval: PlanApproval = {
        planId: 'p-s1',
        spaceId: 1,
        status: 1,
        expiresAt: '2026-12-20T10:00:00Z',
        createdDate: at,
        conversationId: 's1-c2',
        runId: 'r-s1',
        confirmation: { planId: 'p-s1', risk: 2, expiresAt: '2026-12-20T10:00:00Z', operations: [] },
      }
      const space2List = deferred<{ items: conversations.AssistantConversation[]; totalCount: number }>()

      api.listAssistantConversations
        .mockResolvedValueOnce({ items: [space1Open, space1Waiting], totalCount: 2 })
        .mockReturnValueOnce(space2List.promise)
      api.getAssistantConversation.mockImplementation(async (id) => ({
        ...(id === 's1-c1' ? space1Open : id === 's1-c2' ? space1Waiting : space2Conv),
        messages: [message(1, 'user', id)],
      }))

      const { result, rerender } = renderHook(
        ({ spaceId, pendingApprovals, pendingApprovalsSpaceId }) =>
          useAssistantChat(spaceId, { autoReopen: true, pendingApprovals, pendingApprovalsSpaceId }),
        { initialProps: { spaceId: 1, pendingApprovals: [space1Approval], pendingApprovalsSpaceId: 1 as number | null } },
      )

      await waitFor(() => expect(result.current.selectedId).toBe('s1-c2'))
      // User explicitly switches to s1-c1 so s1-c2 is still waiting in space 1.
      act(() => result.current.select('s1-c1'))
      await waitFor(() => expect(result.current.selectedId).toBe('s1-c1'))
      api.getAssistantConversation.mockClear()

      // Switch space while space 1's approvals have not cleared yet and space 2's list is still loading.
      rerender({ spaceId: 2, pendingApprovals: [space1Approval], pendingApprovalsSpaceId: 1 })

      expect(result.current.selectedId).toBeNull()
      expect(api.getAssistantConversation).not.toHaveBeenCalledWith('s1-c2')
      expect(api.getAssistantConversation).not.toHaveBeenCalledWith('s1-c1')
      expect(window.localStorage.getItem('squid:assistant:lastConversation:v1:2')).toBeNull()

      // Resolve space 2's conversations and approvals.
      await act(async () => {
        space2List.resolve({ items: [space2Conv], totalCount: 1 })
      })
      rerender({ spaceId: 2, pendingApprovals: [], pendingApprovalsSpaceId: 2 })

      await waitFor(() => expect(result.current.selectedId).toBe('s2-c1'))
      expect(window.localStorage.getItem('squid:assistant:lastConversation:v1:2')).toBe('s2-c1')
    })

    it('B2: waitsForSpaceApprovalsBeforeAutoReopenWhenListResolvesFirst', async () => {
      const space1Conv: conversations.AssistantConversation = { id: 's1-c1', spaceId: 1, title: 'Space 1 chat', createdDate: at, updatedDate: at }
      const space2Idle: conversations.AssistantConversation = { id: 's2-c1', spaceId: 2, title: 'Space 2 newest idle', createdDate: at, updatedDate: '2026-12-15T10:05:00Z' }
      const space2Waiting: conversations.AssistantConversation = { id: 's2-c2', spaceId: 2, title: 'Space 2 waiting', createdDate: at, updatedDate: '2026-12-15T10:04:00Z' }
      const space2Approval: PlanApproval = {
        planId: 'p-s2',
        spaceId: 2,
        status: 1,
        expiresAt: '2026-12-20T10:00:00Z',
        createdDate: at,
        conversationId: 's2-c2',
        runId: 'r-s2',
        confirmation: { planId: 'p-s2', risk: 2, expiresAt: '2026-12-20T10:00:00Z', operations: [] },
      }
      const space2List = deferred<{ items: conversations.AssistantConversation[]; totalCount: number }>()

      api.listAssistantConversations
        .mockResolvedValueOnce({ items: [space1Conv], totalCount: 1 })
        .mockReturnValueOnce(space2List.promise)
      api.getAssistantConversation.mockImplementation(async (id) => ({
        ...(id === 's1-c1' ? space1Conv : id === 's2-c2' ? space2Waiting : space2Idle),
        messages: [message(1, 'user', id), message(2, 'assistant', 'ok')],
      }))

      const { result, rerender } = renderHook(
        ({ spaceId, pendingApprovals, pendingApprovalsSpaceId }) =>
          useAssistantChat(spaceId, { autoReopen: true, pendingApprovals, pendingApprovalsSpaceId }),
        { initialProps: { spaceId: 1, pendingApprovals: [] as PlanApproval[], pendingApprovalsSpaceId: 1 as number | null } },
      )

      await waitFor(() => expect(result.current.selectedId).toBe('s1-c1'))

      // Switch to space 2 while approvals are still from space 1 (pendingApprovalsSpaceId: 1).
      rerender({ spaceId: 2, pendingApprovals: [], pendingApprovalsSpaceId: 1 })

      // Space 2's conversation list resolves BEFORE space 2's approvals:
      // removing the `approvalsReady` guard would prematurely select `s2-c1` here!
      await act(async () => {
        space2List.resolve({ items: [space2Idle, space2Waiting], totalCount: 2 })
        await Promise.resolve()
      })
      await waitFor(() => expect(result.current.conversations.map((c) => c.id)).toEqual(['s2-c1', 's2-c2']))
      expect(result.current.selectedId).toBeNull()

      // Once space 2's approvals arrive, auto-reopen prioritizes the waiting conversation s2-c2.
      rerender({ spaceId: 2, pendingApprovals: [space2Approval], pendingApprovalsSpaceId: 2 })
      await waitFor(() => expect(result.current.selectedId).toBe('s2-c2'))
    })

    it('B2: switchingSpaceWithNothingSelectedAfterStartNewDoesNotOpenPreviousSpaceConversation', async () => {
      const space1Conv: conversations.AssistantConversation = { id: 's1-c1', spaceId: 1, title: 'Space 1 chat', createdDate: at, updatedDate: at }
      const space2Conv: conversations.AssistantConversation = { id: 's2-c1', spaceId: 2, title: 'Space 2 chat', createdDate: at, updatedDate: at }
      const space2List = deferred<{ items: conversations.AssistantConversation[]; totalCount: number }>()

      api.listAssistantConversations
        .mockResolvedValueOnce({ items: [space1Conv], totalCount: 1 })
        .mockReturnValueOnce(space2List.promise)
      api.getAssistantConversation.mockImplementation(async (id) => ({
        ...(id === 's1-c1' ? space1Conv : space2Conv),
        messages: [message(1, 'user', id)],
      }))

      const { result, rerender } = renderHook(
        ({ spaceId }) => useAssistantChat(spaceId, { autoReopen: true }),
        { initialProps: { spaceId: 1 } },
      )

      await waitFor(() => expect(result.current.selectedId).toBe('s1-c1'))
      // User clicks "New conversation" so nothing is selected (selectedId === null).
      act(() => result.current.startNew())
      expect(result.current.selectedId).toBeNull()
      api.getAssistantConversation.mockClear()

      // Switch to space 2 while space 2's list has not resolved yet: must NOT reopen s1-c1 or write lastConversation:v1:2.
      rerender({ spaceId: 2 })

      expect(result.current.selectedId).toBeNull()
      expect(api.getAssistantConversation).not.toHaveBeenCalledWith('s1-c1')
      expect(window.localStorage.getItem('squid:assistant:lastConversation:v1:2')).toBeNull()

      await act(async () => {
        space2List.resolve({ items: [space2Conv], totalCount: 1 })
      })
      await waitFor(() => expect(result.current.selectedId).toBe('s2-c1'))
    })

    it('I1: stalePendingApprovalInSessionStorageDoesNotOutrankSettledServerState', async () => {
      const confirmation = {
        planId: 'p-stale',
        risk: 2,
        expiresAt: '2026-12-20T10:00:00Z',
        operations: [{ ref: 'op', operationId: 'Deployment_CreateDeployment', summary: 'Deploy 1.1.0' }],
      }
      // Stored earlier while pending (outcome: null) before plan was approved elsewhere.
      saveApprovalHistory(1, 'A', [{ planId: 'p-stale', toolCallId: 'call-1', expiresAt: confirmation.expiresAt, confirmation, outcome: null }])
      api.getAssistantConversation.mockResolvedValue({
        ...conv('A'),
        activeRun: null,
        messages: [
          message(1, 'user', 'deploy'),
          { seq: 2, role: 'assistant', text: '', toolCalls: [{ id: 'call-1', name: 'squid_apply_plan' }], isError: false, createdDate: at },
          { seq: 3, role: 'tool', toolCallId: 'call-1', text: '{"planId":"p-stale","status":"Applied"}', isError: false, createdDate: at },
          message(4, 'assistant', 'Deployed.'),
        ],
      })

      const { result } = renderHook(() => useAssistantChat(1, { pendingApprovals: [] }))
      await waitFor(() => expect(result.current.conversations).toHaveLength(2))

      act(() => result.current.select('A'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))

      const approvals = result.current.thread.filter((e) => e.kind === 'approval')
      expect(approvals).toHaveLength(1)
      expect(approvals[0]).toMatchObject({ kind: 'approval', finished: true, approval: { planId: 'p-stale', outcome: 'approved' } })
    })

    it('I5: autoReopenSwitchesOnlyOnceAndNeverInterruptsAPassiveReaderOnLaterPolls', async () => {
      const waitingForB: PlanApproval = {
        planId: 'p-b',
        spaceId: 1,
        status: 1,
        expiresAt: '2026-12-20T10:00:00Z',
        createdDate: at,
        conversationId: 'B',
        runId: 'r-b',
        confirmation: { planId: 'p-b', risk: 2, expiresAt: '2026-12-20T10:00:00Z', operations: [] },
      }

      const { result, rerender } = renderHook(
        ({ pendingApprovals }) => useAssistantChat(1, { autoReopen: true, pendingApprovals, pendingApprovalsSpaceId: 1 }),
        { initialProps: { pendingApprovals: [] as PlanApproval[] } },
      )

      await waitFor(() => expect(result.current.selectedId).toBe('A'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))

      // A later 15 s poll reports that conversation B now awaits approval; passive reader on A must NOT be switched.
      rerender({ pendingApprovals: [waitingForB] })

      expect(result.current.selectedId).toBe('A')
      expect(result.current.conversationStatuses.B).toBe('AwaitingApproval')
    })

    it('I6: restoresStoppedMarkerWhenReopeningAConversationCancelledEarlier', async () => {
      let finish!: (outcome: follow.FollowOutcome) => void
      followRun.mockImplementationOnce((req) => { requests.push(req); return new Promise((resolve) => { finish = resolve }) })
      api.createAssistantConversation.mockResolvedValue(conv('C-stop'))
      api.sendAssistantMessage.mockResolvedValueOnce({ message: message(1, 'user', 'list targets'), run: run('r-stop', 'C-stop') })
      api.getAssistantConversation.mockImplementation(async (id) => (
        id === 'C-stop'
          ? {
              ...conv('C-stop'),
              activeRun: null,
              messages: [
                message(1, 'user', 'list targets'),
                { seq: 2, role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'squid_list_targets' }], isError: false, createdDate: at },
                { seq: 3, role: 'tool', toolCallId: 't1', text: '{"items":[]}', isError: false, createdDate: at },
              ],
            }
          : { ...conv(id), messages: [message(1, 'user', `old ${id}`), message(2, 'assistant', 'done')] }
      ))

      const { result } = renderHook(() => useAssistantChat(1))
      await waitFor(() => expect(result.current.conversations).toHaveLength(2))

      await act(async () => { await result.current.send('list targets') })
      act(() => { requests[0].onEvent({ seq: 1, kind: 'run.finished', payload: { status: 'Cancelled' } }) })
      await act(async () => { finish({ kind: 'finished' }) })
      await waitFor(() => expect(result.current.endNote).toEqual({ kind: 'stopped', text: 'Stopped' }))

      // Switch away to B, then reopen C-stop: Stopped marker must return.
      act(() => result.current.select('B'))
      await waitFor(() => expect(result.current.selectedId).toBe('B'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))
      expect(result.current.endNote).toBeNull()

      act(() => result.current.select('C-stop'))
      await waitFor(() => expect(result.current.selectedId).toBe('C-stop'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))
      expect(result.current.endNote).toEqual({ kind: 'stopped', text: 'Stopped' })
    })

    it('I6: restoresFailedRunStatusInsteadOfMislabelingItStoppedWhenEndingAfterAToolTurn', async () => {
      let finish!: (outcome: follow.FollowOutcome) => void
      followRun.mockImplementationOnce((req) => { requests.push(req); return new Promise((resolve) => { finish = resolve }) })
      api.createAssistantConversation.mockResolvedValue(conv('C-fail'))
      api.sendAssistantMessage.mockResolvedValueOnce({ message: message(1, 'user', 'list targets'), run: run('r-fail', 'C-fail') })
      api.getAssistantConversation.mockImplementation(async (id) => (
        id === 'C-fail'
          ? {
              ...conv('C-fail'),
              activeRun: null,
              messages: [
                message(1, 'user', 'list targets'),
                { seq: 2, role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'squid_list_targets' }], isError: false, createdDate: at },
                { seq: 3, role: 'tool', toolCallId: 't1', text: '{"items":[]}', isError: false, createdDate: at },
              ],
            }
          : { ...conv(id), messages: [message(1, 'user', `old ${id}`), message(2, 'assistant', 'done')] }
      ))

      const { result } = renderHook(() => useAssistantChat(1))
      await waitFor(() => expect(result.current.conversations).toHaveLength(2))

      await act(async () => { await result.current.send('list targets') })
      act(() => {
        requests[0].onEvent({ seq: 1, kind: 'run.failed', payload: { kind: 'ModelUnreachable' } })
        requests[0].onEvent({ seq: 2, kind: 'run.finished', payload: { status: 'Failed' } })
      })
      await act(async () => { finish({ kind: 'finished' }) })
      await waitFor(() => expect(result.current.endNote?.kind).toBe('failed'))

      act(() => result.current.select('B'))
      await waitFor(() => expect(result.current.selectedId).toBe('B'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))

      act(() => result.current.select('C-fail'))
      await waitFor(() => expect(result.current.selectedId).toBe('C-fail'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))

      expect(result.current.endNote?.kind).toBe('failed')
      expect(result.current.endNote?.text).toMatch(/could not be reached/)
    })

    it('I6: showsNeutralIncompleteMarkerInsteadOfGuessingStoppedOrFailedOnColdReopen', async () => {
      api.getAssistantConversation.mockResolvedValue({
        ...conv('A'),
        activeRun: null,
        messages: [
          message(1, 'user', 'list targets'),
          { seq: 2, role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'squid_list_targets' }], isError: false, createdDate: at },
          { seq: 3, role: 'tool', toolCallId: 't1', text: '{"items":[]}', isError: false, createdDate: at },
        ],
      })

      const { result } = renderHook(() => useAssistantChat(1))
      await waitFor(() => expect(result.current.conversations).toHaveLength(2))

      act(() => result.current.select('A'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))

      expect(result.current.running).toBe(false)
      expect(result.current.endNote).toEqual({ kind: 'incomplete', text: 'This turn ended without a reply' })
    })

    it('I6: mapsServerLastRunStatusForCancelledFailedAndCompletedOnColdReopen', async () => {
      const toolOnlyMessages: conversations.AssistantMessage[] = [
        message(1, 'user', 'list targets'),
        { seq: 2, role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'squid_list_targets' }], isError: false, createdDate: at },
        { seq: 3, role: 'tool', toolCallId: 't1', text: '{"items":[]}', isError: false, createdDate: at },
      ]

      api.getAssistantConversation
        .mockResolvedValueOnce({
          ...conv('A'),
          activeRun: null,
          lastRun: { id: 'r-cancel', status: 'Cancelled', finishedDate: at },
          messages: toolOnlyMessages,
        })
        .mockResolvedValueOnce({
          ...conv('B'),
          activeRun: null,
          lastRun: { id: 'r-fail', status: 'Failed', errorKind: 'ModelRateLimited', finishedDate: at },
          messages: toolOnlyMessages,
        })
        .mockResolvedValueOnce({
          ...conv('A'),
          activeRun: null,
          lastRun: { id: 'r-done', status: 'Completed', finishedDate: at },
          // Even with no assistant text reply, an authoritative Completed lastRun must show no incomplete marker.
          messages: toolOnlyMessages,
        })

      const { result } = renderHook(() => useAssistantChat(1))
      await waitFor(() => expect(result.current.conversations).toHaveLength(2))

      act(() => result.current.select('A'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))
      expect(result.current.endNote).toEqual({ kind: 'stopped', text: 'Stopped' })

      act(() => result.current.select('B'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))
      expect(result.current.endNote?.kind).toBe('failed')
      expect(result.current.endNote?.text).toMatch(/limiting requests/)

      act(() => result.current.select('A'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))
      expect(result.current.endNote).toBeNull()
    })

    it('paging: deduplicatesOverlappingPagesAfterCreatingAConversationAndPreservesPage2OnRefresh', async () => {
      const page1: conversations.AssistantConversation[] = [
        { id: 'c3', spaceId: 1, title: 'Third', createdDate: '2026-12-15T10:03:00Z', updatedDate: '2026-12-15T10:03:00Z' },
        { id: 'c2', spaceId: 1, title: 'Second', createdDate: '2026-12-15T10:02:00Z', updatedDate: '2026-12-15T10:02:00Z' },
      ]
      const created: conversations.AssistantConversation = {
        id: 'c4',
        spaceId: 1,
        title: 'Fourth',
        createdDate: '2026-12-15T10:04:00Z',
        updatedDate: '2026-12-15T10:04:00Z',
      }
      const page2WithOverlap: conversations.AssistantConversation[] = [
        { id: 'c2', spaceId: 1, title: 'Second', createdDate: '2026-12-15T10:02:00Z', updatedDate: '2026-12-15T10:02:00Z' },
        { id: 'c1', spaceId: 1, title: 'First', createdDate: '2026-12-15T10:01:00Z', updatedDate: '2026-12-15T10:01:00Z' },
      ]
      const refreshedPage1: conversations.AssistantConversation[] = [
        { id: 'c4', spaceId: 1, title: 'Fourth updated', createdDate: '2026-12-15T10:04:00Z', updatedDate: '2026-12-15T10:05:00Z' },
        { id: 'c3', spaceId: 1, title: 'Third', createdDate: '2026-12-15T10:03:00Z', updatedDate: '2026-12-15T10:03:00Z' },
      ]

      let finish!: (outcome: follow.FollowOutcome) => void
      followRun.mockImplementationOnce((req) => { requests.push(req); return new Promise((resolve) => { finish = resolve }) })
      api.listAssistantConversations
        .mockResolvedValueOnce({ items: page1, totalCount: 3 })
        .mockResolvedValueOnce({ items: page2WithOverlap, totalCount: 4 })
        .mockResolvedValueOnce({ items: refreshedPage1, totalCount: 4 })
      api.createAssistantConversation.mockResolvedValue(created)
      api.sendAssistantMessage.mockResolvedValueOnce({ message: message(1, 'user', 'hi'), run: run('r4', 'c4') })
      api.getAssistantConversation.mockResolvedValue({ ...created, messages: [message(1, 'user', 'hi'), message(2, 'assistant', 'ok')] })

      const { result } = renderHook(() => useAssistantChat(1))
      await waitFor(() => expect(result.current.conversations.map((c) => c.id)).toEqual(['c3', 'c2']))

      // Send creates c4 (shifts server offsets by +1).
      await act(async () => { await result.current.send('hi') })
      expect(result.current.conversations.map((c) => c.id)).toEqual(['c4', 'c3', 'c2'])

      // Load more must pass skip=3 (accounting for c4) and deduplicate c2 if server overlaps.
      await act(async () => { result.current.loadMoreConversations() })
      await waitFor(() => expect(result.current.conversations.map((c) => c.id)).toEqual(['c4', 'c3', 'c2', 'c1']))
      expect(api.listAssistantConversations).toHaveBeenNthCalledWith(2, 3, 30)

      // Finishing the run reloads page 1: must merge updates AND preserve already-loaded c2 and c1!
      act(() => { requests[0].onEvent({ seq: 1, kind: 'run.finished', payload: { status: 'Completed' } }) })
      await act(async () => { finish({ kind: 'finished' }) })
      await waitFor(() => expect(result.current.conversations[0].title).toBe('Fourth updated'))

      expect(result.current.conversations.map((c) => c.id)).toEqual(['c4', 'c3', 'c2', 'c1'])
    })

    it('paging: concurrentRefreshAndLoadMoreDoNotDropEachOthersResults', async () => {
      const page1: conversations.AssistantConversation[] = [
        { id: 'c4', spaceId: 1, title: 'Fourth', createdDate: '2026-12-15T10:04:00Z', updatedDate: '2026-12-15T10:04:00Z' },
        { id: 'c3', spaceId: 1, title: 'Third', createdDate: '2026-12-15T10:03:00Z', updatedDate: '2026-12-15T10:03:00Z' },
      ]
      const appendDeferred = deferred<{ items: conversations.AssistantConversation[]; totalCount: number }>()
      const refreshDeferred = deferred<{ items: conversations.AssistantConversation[]; totalCount: number }>()

      let finish!: (outcome: follow.FollowOutcome) => void
      followRun.mockImplementationOnce((req) => { requests.push(req); return new Promise((resolve) => { finish = resolve }) })
      api.listAssistantConversations
        .mockResolvedValueOnce({ items: page1, totalCount: 4 })
        .mockReturnValueOnce(appendDeferred.promise)
        .mockReturnValueOnce(refreshDeferred.promise)
      api.sendAssistantMessage.mockResolvedValueOnce({ message: message(1, 'user', 'hi'), run: run('r4', 'c4') })
      api.getAssistantConversation.mockResolvedValue({ ...page1[0], messages: [message(1, 'user', 'hi'), message(2, 'assistant', 'ok')] })

      const { result } = renderHook(() => useAssistantChat(1))
      await waitFor(() => expect(result.current.conversations.map((c) => c.id)).toEqual(['c4', 'c3']))

      act(() => result.current.select('c4'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))
      await act(async () => { await result.current.send('hi') })

      // Start Load more (append) AND settle run (refresh) concurrently!
      act(() => { result.current.loadMoreConversations() })
      act(() => { requests[0].onEvent({ seq: 1, kind: 'run.finished', payload: { status: 'Completed' } }) })
      await act(async () => { finish({ kind: 'finished' }) })
      await waitFor(() => expect(api.listAssistantConversations).toHaveBeenCalledTimes(3))
      expect(result.current.loadingList).toBe(true)

      // Resolve refresh first, then append: BOTH results must be applied without dropping either,
      // and loadingList must stay true while append is still in flight.
      await act(async () => {
        refreshDeferred.resolve({
          items: [
            { id: 'c4', spaceId: 1, title: 'Fourth refreshed', createdDate: '2026-12-15T10:04:00Z', updatedDate: '2026-12-15T10:06:00Z' },
            { id: 'c3', spaceId: 1, title: 'Third', createdDate: '2026-12-15T10:03:00Z', updatedDate: '2026-12-15T10:03:00Z' },
          ],
          totalCount: 4,
        })
        await Promise.resolve()
      })
      await waitFor(() => expect(result.current.conversations[0].title).toBe('Fourth refreshed'))
      expect(result.current.loadingList).toBe(true)

      await act(async () => {
        appendDeferred.resolve({
          items: [
            { id: 'c2', spaceId: 1, title: 'Second', createdDate: '2026-12-15T10:02:00Z', updatedDate: '2026-12-15T10:02:00Z' },
            { id: 'c1', spaceId: 1, title: 'First', createdDate: '2026-12-15T10:01:00Z', updatedDate: '2026-12-15T10:01:00Z' },
          ],
          totalCount: 4,
        })
        await Promise.resolve()
      })

      await waitFor(() => expect(result.current.conversations.map((c) => c.id)).toEqual(['c4', 'c3', 'c2', 'c1']))
      expect(result.current.conversations[0].title).toBe('Fourth refreshed')
      expect(result.current.totalConversations).toBe(4)
      expect(result.current.loadingList).toBe(false)
    })
  })
  describe('the title of a new conversation', () => {
    it('isReadOnceAfterTheFirstMessageIsSent_NotWhenTheRunEnds', async () => {
      api.createAssistantConversation.mockResolvedValue({ ...conv('N'), title: '' })
      api.sendAssistantMessage.mockResolvedValue({ message: message(1, 'user', 'Deploy Web Shop'), run: run('r1', 'N') })
      api.getAssistantConversation.mockImplementation(async (id) => ({ ...conv(id), title: id === 'N' ? 'Deploy Web Shop' : id, messages: [message(1, 'user', 'Deploy Web Shop')] }))
      const { result } = renderHook(() => useAssistantChat(1))
      await waitFor(() => expect(result.current.conversations).toHaveLength(2))

      await act(async () => { await result.current.send('Deploy Web Shop') })

      await waitFor(() => expect(result.current.selectedTitle).toBe('Deploy Web Shop'))
      expect(result.current.conversations.find((item) => item.id === 'N')?.title).toBe('Deploy Web Shop')
      expect(api.getAssistantConversation).toHaveBeenCalledTimes(1)
      expect(result.current.running).toBe(true)
    })

    it('isNotReadAgainForAConversationThatAlreadyHasATitle', async () => {
      const { result } = renderHook(() => useAssistantChat(1))
      await waitFor(() => expect(result.current.conversations).toHaveLength(2))
      act(() => result.current.select('A'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))
      api.sendAssistantMessage.mockResolvedValue({ message: message(2, 'user', 'more'), run: run('r1', 'A') })
      const reads = api.getAssistantConversation.mock.calls.length

      await act(async () => { await result.current.send('more') })

      expect(api.getAssistantConversation.mock.calls.length).toBe(reads)
    })

    it('doesNotChangeTheThreadWhenTheTitleIsRead', async () => {
      api.createAssistantConversation.mockResolvedValue({ ...conv('N'), title: '' })
      api.sendAssistantMessage.mockResolvedValue({ message: message(1, 'user', 'hi'), run: run('r1', 'N') })
      api.getAssistantConversation.mockImplementation(async (id) => ({ ...conv(id), title: 'hi', messages: [message(1, 'user', 'hi'), message(2, 'assistant', 'server side')] }))
      const { result } = renderHook(() => useAssistantChat(1))
      await waitFor(() => expect(result.current.conversations).toHaveLength(2))

      await act(async () => { await result.current.send('hi') })
      await waitFor(() => expect(result.current.selectedTitle).toBe('hi'))

      expect(texts(result.current)).not.toContain('server side')
    })
  })

  describe('lastActivityAt', () => {
    const START = Date.parse('2026-12-16T09:00:00Z')

    async function startedRun() {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
      vi.setSystemTime(START)
      api.createAssistantConversation.mockResolvedValue(conv('N'))
      api.sendAssistantMessage.mockResolvedValue({ message: message(1, 'user', 'hi'), run: run('r1', 'N') })
      const hook = renderHook(() => useAssistantChat(1))
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      await act(async () => { await hook.result.current.send('hi') })
      return hook
    }

    const emitAt = (offsetMs: number, kind: string, payload: Record<string, unknown> = {}) => act(() => {
      vi.setSystemTime(START + offsetMs)
      requests[0].onEvent({ seq: Math.floor(offsetMs / 1000) + 1, kind, payload } as RunEvent)
    })

    it('startsWhenTheRunIsFollowed_AndIsNullWhenNothingRuns', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
      const idle = renderHook(() => useAssistantChat(1))
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(idle.result.current.lastActivityAt).toBeNull()
      idle.unmount()

      const { result } = await startedRun()

      expect(result.current.running).toBe(true)
      expect(result.current.lastActivityAt).toBe(START)
    })

    it.each([
      ['text', 'text.delta', { text: 'x' }],
      ['a tool event', 'tool.started', { id: 't', name: 'list_projects' }],
      ['a finished tool', 'tool.finished', { id: 't', name: 'list_projects', isError: false }],
      ['a completed turn', 'turn.completed', { turn: 1 }],
      ['an event of a kind this version does not know', 'future.thing', {}],
    ])('isResetBy %s', async (_name, kind, payload) => {
      const { result } = await startedRun()

      await emitAt(90_000, kind, payload)

      expect(result.current.lastActivityAt).toBe(START + 90_000)
    })

    it('isResetWhenAnApprovalIsDecided_SoTheTimeSpentWaitingForAPersonDoesNotCount', async () => {
      const { result } = await startedRun()
      await emitAt(1_000, 'approval.requested', { planId: 'p1', toolCallId: 't1', confirmation: { planId: 'p1', risk: 1, expiresAt: '2026-12-20T10:00:00Z', operations: [] } })

      vi.setSystemTime(START + 600_000)
      act(() => result.current.markDecided('p1', 'approved'))

      expect(result.current.lastActivityAt).toBe(START + 600_000)
    })

    it('isResetByAnApprovalDecidedEventFromTheStream', async () => {
      const { result } = await startedRun()
      await emitAt(1_000, 'approval.requested', { planId: 'p1', toolCallId: 't1', confirmation: { planId: 'p1', risk: 1, expiresAt: '2026-12-20T10:00:00Z', operations: [] } })

      await emitAt(500_000, 'approval.decided', { planId: 'p1', outcome: 'approved' })

      expect(result.current.lastActivityAt).toBe(START + 500_000)
    })

    it('isNeverStoppedOrCancelledByTheSilenceItself', async () => {
      const { result } = await startedRun()

      await act(async () => { await vi.advanceTimersByTimeAsync(30 * 60_000) })

      expect(result.current.running).toBe(true)
      expect(api.cancelAssistantRun).not.toHaveBeenCalled()
    })
  })

  describe('deleteConversation', () => {
    const LAST_KEY = 'squid:assistant:lastConversation:v1:1'
    const approval = { planId: 'p1', toolCallId: 't1', outcome: 'approved' } as never

    async function mounted() {
      const hook = renderHook(() => useAssistantChat(1))
      await waitFor(() => expect(hook.result.current.conversations).toHaveLength(2))
      return hook
    }

    beforeEach(() => {
      vi.stubGlobal('localStorage', createMemoryStorage())
      vi.stubGlobal('sessionStorage', createMemoryStorage())
      api.deleteAssistantConversation.mockResolvedValue(undefined)
    })

    afterEach(() => { vi.unstubAllGlobals() })

    it('removesTheConversationFromTheListAndTheCount', async () => {
      const { result } = await mounted()

      let outcome: { ok: boolean } | undefined
      await act(async () => { outcome = await result.current.deleteConversation('A') })

      expect(api.deleteAssistantConversation).toHaveBeenCalledWith('A')
      expect(outcome).toEqual({ ok: true })
      expect(result.current.conversations.map((item) => item.id)).toEqual(['B'])
      expect(result.current.totalConversations).toBe(1)
    })

    it('showsANewEmptyConversationWhenTheOpenOneIsDeleted_AndStopsFollowingItsRun', async () => {
      api.getAssistantConversation.mockImplementation(async (id) => ({ ...conv(id), messages: [message(1, 'user', `old ${id}`)], activeRun: run('r1', id) }))
      const { result } = await mounted()
      act(() => result.current.select('A'))
      await waitFor(() => expect(requests).toHaveLength(1))
      expect(result.current.thread.length).toBeGreaterThan(0)

      await act(async () => { await result.current.deleteConversation('A') })

      expect(result.current.selectedId).toBeNull()
      expect(result.current.thread).toEqual([])
      expect(result.current.running).toBe(false)
      expect(result.current.selectedTitle).toBeNull()
      expect(requests[0].signal.aborted).toBe(true)
    })

    it('keepsTheOpenConversationWhenAnotherOneIsDeleted', async () => {
      const { result } = await mounted()
      act(() => result.current.select('A'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))

      await act(async () => { await result.current.deleteConversation('B') })

      expect(result.current.selectedId).toBe('A')
      expect(texts(result.current)).toContain('old A')
    })

    it('forgetsTheRememberedLastConversation_ButOnlyWhenItIsTheDeletedOne', async () => {
      const { result } = await mounted()
      act(() => result.current.select('A'))
      await waitFor(() => expect(localStorage.getItem(LAST_KEY)).toBe('A'))

      // Not the open one: the key is the one that is deleted, so it must go even though the open conversation stays.
      localStorage.setItem(LAST_KEY, 'B')
      await act(async () => { await result.current.deleteConversation('B') })
      expect(localStorage.getItem(LAST_KEY)).toBeNull()
      expect(result.current.selectedId).toBe('A')

      localStorage.setItem(LAST_KEY, 'A')
      await act(async () => { await result.current.deleteConversation('Z') })
      expect(localStorage.getItem(LAST_KEY)).toBe('A')
    })

    it('forgetsTheStoredApprovalsAndEndStatusOfTheDeletedConversationOnly', async () => {
      saveApprovalHistory(1, 'A', [approval])
      saveApprovalHistory(1, 'B', [approval])
      saveRunEndStatus(1, 'A', { kind: 'stopped', lastMessageSeq: 1 })
      saveRunEndStatus(1, 'B', { kind: 'stopped', lastMessageSeq: 1 })
      const { result } = await mounted()

      await act(async () => { await result.current.deleteConversation('A') })

      expect(loadApprovalHistory(1, 'A')).toEqual([])
      expect(loadRunEndStatus(1, 'A')).toBeNull()
      expect(loadApprovalHistory(1, 'B')).toHaveLength(1)
      expect(loadRunEndStatus(1, 'B')).not.toBeNull()
    })

    it('doesNotShowTheStoredApprovalsOfADeletedConversationWhenItsIdIsOpenedAgain', async () => {
      saveApprovalHistory(1, 'A', [approval])
      const { result } = await mounted()
      await act(async () => { await result.current.deleteConversation('A') })
      api.getAssistantConversation.mockImplementation(async (id) => ({ ...conv(id), messages: [message(1, 'user', 'again')] }))

      act(() => result.current.select('A'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))

      expect(result.current.thread.some((entry) => entry.kind === 'approval')).toBe(false)
    })

    it('treatsAnAnswerOf404AsAlreadyDeleted', async () => {
      api.deleteAssistantConversation.mockRejectedValue(new ApiError('gone', 404, 404, { errorKind: 'AssistantConversationNotFound' }))
      const { result } = await mounted()

      let outcome: { ok: boolean } | undefined
      await act(async () => { outcome = await result.current.deleteConversation('A') })

      expect(outcome).toEqual({ ok: true })
      expect(result.current.conversations.map((item) => item.id)).toEqual(['B'])
    })

    it('keepsEverythingAndSaysToStopTheRunFirstWhenTheServerAnswers409', async () => {
      api.deleteAssistantConversation.mockRejectedValue(new ApiError('active', 409, 409, { errorKind: 'AssistantRunActive' }))
      const { result } = await mounted()
      act(() => result.current.select('A'))
      await waitFor(() => expect(result.current.loadingThread).toBe(false))

      let outcome: { ok: boolean; text?: string } | undefined
      await act(async () => { outcome = await result.current.deleteConversation('A') })

      expect(outcome).toEqual({ ok: false, text: expect.stringMatching(/run is still active.*stop it/i) })
      expect(result.current.conversations).toHaveLength(2)
      expect(result.current.selectedId).toBe('A')
    })

    it('keepsEverythingAndShowsTheMessageForAnyOtherFailure', async () => {
      api.deleteAssistantConversation.mockRejectedValue(new Error('Network down'))
      const { result } = await mounted()

      let outcome: { ok: boolean; text?: string } | undefined
      await act(async () => { outcome = await result.current.deleteConversation('A') })

      expect(outcome).toEqual({ ok: false, text: 'Network down' })
      expect(result.current.conversations).toHaveLength(2)
    })

    it('keepsADeletedConversationOutOfAPageThatWasAlreadyOnItsWay', async () => {
      api.listAssistantConversations.mockResolvedValueOnce({ items: [conv('A'), conv('B')], totalCount: 3 })
      const { result } = await mounted()
      const late = deferred<{ items: conversations.AssistantConversation[]; totalCount: number }>()
      api.listAssistantConversations.mockReturnValueOnce(late.promise)
      act(() => result.current.loadMoreConversations())

      await act(async () => { await result.current.deleteConversation('A') })
      api.listAssistantConversations.mockResolvedValue({ items: [conv('B'), conv('C')], totalCount: 2 })
      const reads = api.listAssistantConversations.mock.calls.length
      // Its total still counts the deleted one and one more that this page does not show.
      await act(async () => { late.resolve({ items: [conv('A'), conv('C')], totalCount: 4 }); await late.promise })

      await waitFor(() => expect(result.current.conversations.map((item) => item.id).sort()).toEqual(['B', 'C']))
      expect(api.listAssistantConversations.mock.calls.length).toBe(reads + 1)
      expect(api.listAssistantConversations).toHaveBeenLastCalledWith(0, 30)
      await waitFor(() => expect(result.current.totalConversations).toBe(2))
    })

    it('keepsADeletedConversationOutOfALaterRefresh_EvenIfTheServerStillListsIt', async () => {
      const { result } = await mounted()
      await act(async () => { await result.current.deleteConversation('A') })
      api.listAssistantConversations.mockResolvedValue({ items: [conv('A'), conv('B')], totalCount: 2 })
      api.createAssistantConversation.mockResolvedValue(conv('N'))
      api.sendAssistantMessage.mockResolvedValue({ message: message(1, 'user', 'hi'), run: run('r1', 'N') })

      await act(async () => { await result.current.send('hi') })
      await act(async () => { requests[0].onEvent({ seq: 1, kind: 'run.finished', payload: { status: 'Completed' } } as RunEvent) })

      expect(result.current.conversations.map((item) => item.id)).not.toContain('A')
    })
  })

})

describe('mergeConversationPages', () => {
  const item = (id: string, updatedDate: string, title = id): conversations.AssistantConversation => ({
    id,
    spaceId: 1,
    title,
    createdDate: '2026-12-15T09:00:00Z',
    updatedDate,
  })

  it('ordersNewestUpdatedDateFirstAcrossBothRefreshAndAppend', () => {
    const existing = [
      item('c3', '2026-12-15T10:03:00Z'),
      item('c2', '2026-12-15T10:02:00Z'),
    ]
    const page2 = [
      item('c1', '2026-12-15T10:01:00Z'),
      item('c0', '2026-12-15T10:00:00Z'),
    ]

    expect(mergeConversationPages(existing, page2, 'append').map((c) => c.id)).toEqual(['c3', 'c2', 'c1', 'c0'])
    expect(mergeConversationPages(page2, existing, 'refresh').map((c) => c.id)).toEqual(['c3', 'c2', 'c1', 'c0'])
  })

  it('deduplicatesOverlapAndReSortsWhenAnAppendedRowMovedToANewerTimestamp', () => {
    const existing = [
      item('c4', '2026-12-15T10:04:00Z', 'Four'),
      item('c3', '2026-12-15T10:03:00Z', 'Three'),
      item('c2', '2026-12-15T10:02:00Z', 'Two old'),
    ]
    // Server overlap returns c2 with a newer updatedDate (e.g. updated elsewhere) plus older c1.
    const appendedOverlap = [
      item('c2', '2026-12-15T10:05:00Z', 'Two updated'),
      item('c1', '2026-12-15T10:01:00Z', 'One'),
    ]

    const merged = mergeConversationPages(existing, appendedOverlap, 'append')

    expect(merged.map((c) => c.id)).toEqual(['c2', 'c4', 'c3', 'c1'])
    expect(merged[0].title).toBe('Two updated')
  })

  it('handlesAnItemMovingBetweenPagesWithoutDuplicationOrDowngradingFresherData', () => {
    // c4 was already refreshed locally to 10:06; a concurrent append overlaps with an older 10:04 snapshot of c4.
    const existing = [
      item('c4', '2026-12-15T10:06:00Z', 'Four fresh'),
      item('c3', '2026-12-15T10:03:00Z', 'Three'),
    ]
    const staleOverlap = [
      item('c4', '2026-12-15T10:04:00Z', 'Four stale'),
      item('c2', '2026-12-15T10:02:00Z', 'Two'),
    ]

    const merged = mergeConversationPages(existing, staleOverlap, 'append')
    expect(merged.map((c) => c.id)).toEqual(['c4', 'c3', 'c2'])
    expect(merged[0].title).toBe('Four fresh')
    expect(merged[0].updatedDate).toBe('2026-12-15T10:06:00Z')
  })

  it('preservesNewlyCreatedLocalItemsAlongsideOlderPagesAndTotalNeverDropsBelowLoadedLength', () => {
    const olderPages = [
      item('c3', '2026-12-15T10:03:00Z'),
      item('c2', '2026-12-15T10:02:00Z'),
      item('c1', '2026-12-15T10:01:00Z'),
    ]
    const localNew = item('c-local', '2026-12-15T10:05:00Z', 'New local chat')

    const withLocal = mergeConversationPages(olderPages, [localNew], 'refresh')
    expect(withLocal.map((c) => c.id)).toEqual(['c-local', 'c3', 'c2', 'c1'])

    // Server refresh returns page 1 without c-local yet (e.g. slightly lagging) -> local item & older pages stay intact.
    const afterRefresh = mergeConversationPages(withLocal, [item('c3', '2026-12-15T10:04:00Z', 'Three edited')], 'refresh')
    expect(afterRefresh.map((c) => c.id)).toEqual(['c-local', 'c3', 'c2', 'c1'])
    expect(afterRefresh[1].title).toBe('Three edited')
    expect(Math.max(3, afterRefresh.length)).toBe(4)
  })
})
