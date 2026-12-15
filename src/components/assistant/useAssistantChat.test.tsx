import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as conversations from 'pages/apis/assistantConversation'
import type { PlanApproval } from 'pages/apis/planApproval'
import { saveApprovalHistory } from './approvalHistory'
import * as follow from './followRun'
import type { FollowRequest } from './followRun'
import type { RunEvent } from './runEvents'
import { useAssistantChat } from './useAssistantChat'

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

    it('I6: doesNotGuessStoppedForAColdConversationWithoutRunStatus', async () => {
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
  })
})
