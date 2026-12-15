import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  cancelAssistantRun,
  createAssistantConversation,
  getAssistantConversation,
  listAssistantConversations,
  sendAssistantMessage,
  type AssistantConversation,
  type AssistantConversationDetail,
  type AssistantRun,
  type AssistantRunStatus,
} from 'pages/apis/assistantConversation'
import type { PlanApproval } from 'pages/apis/planApproval'
import { loadApprovalHistory, mergeApprovals, saveApprovalHistory } from './approvalHistory'
import { classifySendError, runFailureText, type SendError } from './assistantErrors'
import { followRun } from './followRun'
import { RUN_EVENT, type RunEvent } from './runEvents'
import { applyRunEvent, decideLocally, initialStreamState, isAwaitingApproval, liveItems, markPersisted, settleRun, type ApprovalOutcome, type RunApproval, type RunStreamState } from './streamReducer'
import { buildThread, liveThread, withApprovals, type ThreadEntry } from './thread'
import type { EndNote } from './ThreadView'

const PAGE_SIZE = 30
/** Turns completing close together (a reopened run replays all of them) are saved-read once, after the last. */
const PERSIST_DELAY_MS = 100
const LAST_CONVERSATION_KEY_PREFIX = 'squid:assistant:lastConversation:v1:'
const MAX_STATUS_PROBES = 5

function isActiveStatus(status: AssistantRunStatus | null | undefined): status is AssistantRunStatus {
  return status === 'Queued' || status === 'Running' || status === 'Cancelling' || status === 'AwaitingApproval'
}

function isAssistantOriginApproval(approval: PlanApproval): boolean {
  const origin = String(approval.requester?.origin ?? '').toLowerCase()

  return origin === '3' || origin === 'assistant' || Boolean(approval.runId)
}

function readLastConversation(spaceId: number): string | null {
  try {
    return window.localStorage.getItem(`${LAST_CONVERSATION_KEY_PREFIX}${spaceId}`)
  } catch {
    return null
  }
}

function writeLastConversation(spaceId: number, conversationId: string | null) {
  try {
    const key = `${LAST_CONVERSATION_KEY_PREFIX}${spaceId}`

    if (conversationId) window.localStorage.setItem(key, conversationId)
    else window.localStorage.removeItem(key)
  } catch {
    // Private browsing or disabled storage: ignore cleanly.
  }
}

type LiveAction =
  | { type: 'reset'; retainCompleted: boolean }
  | { type: 'event'; event: RunEvent }
  | { type: 'persisted'; turn: number }
  | { type: 'decided'; planId: string; outcome: ApprovalOutcome }
  /** The run is over and the saved conversation holds everything: the live copy goes, a failure stays to be read. */
  | { type: 'settle' }
  | { type: 'clearFailure' }

function liveReducer(state: RunStreamState, action: LiveAction): RunStreamState {
  switch (action.type) {
    case 'reset':
      return initialStreamState(action.retainCompleted)
    case 'event':
      return applyRunEvent(state, action.event)
    case 'persisted':
      return markPersisted(state, action.turn)
    case 'decided':
      return decideLocally(state, action.planId, action.outcome)
    case 'settle':
      return settleRun(state)
    case 'clearFailure':
      return { ...state, failure: null }
  }
}

export interface UseAssistantChatOptions {
  /** Reopen a waiting or recent conversation automatically when the space loads (e.g. after a page reload). */
  autoReopen?: boolean
  /** Pending approvals in the space, used to highlight and prioritize conversations awaiting approval. */
  pendingApprovals?: PlanApproval[]
}

export interface AssistantChat {
  conversations: AssistantConversation[]
  hasMoreConversations: boolean
  loadingList: boolean
  listError: string | null
  loadMoreConversations: () => void
  selectedId: string | null
  /** Incremented only on explicit user selections (not background auto-reopen) so the list view is never yanked closed. */
  manualSelectSeq: number
  selectedTitle: string | null
  loadingThread: boolean
  thread: ThreadEntry[]
  /** A run is active in the selected conversation, so the person cannot send. */
  running: boolean
  /** Timestamp (ms) when the active run started, for live elapsed progress. */
  runStartedAt: number | null
  sending: boolean
  stopping: boolean
  notice: SendError | null
  /** The run is paused for the person to decide on the card in the thread. */
  awaitingApproval: boolean
  /** Active status per conversation (e.g. Running or AwaitingApproval), used for badges in the conversation list. */
  conversationStatuses: Record<string, AssistantRunStatus>
  /** Probes recent conversations when the list opens and pending approvals lack conversationId. */
  refreshConversationStatuses: () => void
  /** The card in the thread was decided: shown at once, before the stream says so. */
  markDecided: (planId: string, outcome: ApprovalOutcome) => void
  /** The conversation a run belongs to, when this screen has seen it. */
  conversationOfRun: (runId: string) => string | undefined
  /** How the last run ended when it did not simply complete: stopped by the person, or failed. */
  endNote: EndNote | null
  /** The stream kept failing while the run was still going: nothing more will show until the person retries. */
  streamLost: boolean
  select: (id: string) => void
  startNew: () => void
  /** True when the message was accepted. */
  send: (text: string) => Promise<boolean>
  stop: () => void
  reconnect: () => void
}

/** Everything the assistant panel's conversation side does: the list, the open thread, and the run being followed. */
export function useAssistantChat(spaceId: number, options: UseAssistantChatOptions = {}): AssistantChat {
  const { autoReopen = false, pendingApprovals = [] } = options
  const [conversations, setConversations] = useState<AssistantConversation[]>([])
  const [rawLoaded, setRawLoaded] = useState(0)
  const [rawTotal, setRawTotal] = useState(0)
  const [loadingList, setLoadingList] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [listReady, setListReady] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [manualSelectSeq, setManualSelectSeq] = useState(0)
  const [detail, setDetail] = useState<AssistantConversationDetail | null>(null)
  const [loadingThread, setLoadingThread] = useState(false)
  const [live, dispatch] = useReducer(liveReducer, undefined, () => initialStreamState(true))
  const [activeRunId, setActiveRunId] = useState<string | null>(null)
  const [runStartFallback, setRunStartFallback] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [notice, setNotice] = useState<SendError | null>(null)
  const [streamLost, setStreamLost] = useState(false)
  const [runtimeStatuses, setRuntimeStatuses] = useState<Record<string, AssistantRunStatus>>({})
  const [savedApprovalsByConv, setSavedApprovalsByConv] = useState<Record<string, RunApproval[]>>({})

  const abortRef = useRef<AbortController | null>(null)
  // Bumped whenever the open conversation changes, so an answer for the one left behind is ignored.
  const generation = useRef(0)
  const liveRef = useRef(live)
  liveRef.current = live
  const selectedRef = useRef(selectedId)
  selectedRef.current = selectedId
  const spaceRef = useRef(spaceId)
  spaceRef.current = spaceId
  const autoOpenedRef = useRef(false)
  const userInteractedRef = useRef(false)
  const probedKeyRef = useRef<string | null>(null)
  const pendingApprovalsRef = useRef(pendingApprovals)
  pendingApprovalsRef.current = pendingApprovals

  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const setConversationStatus = useCallback((id: string, status: AssistantRunStatus | null) => {
    setRuntimeStatuses((previous) => {
      if (isActiveStatus(status)) {
        if (previous[id] === status) return previous
        return { ...previous, [id]: status }
      }
      if (!(id in previous)) return previous
      const next = { ...previous }
      delete next[id]
      return next
    })
  }, [])

  const recordApprovalsFor = useCallback((conversationId: string, incoming: RunApproval[]) => {
    if (incoming.length === 0) return
    setSavedApprovalsByConv((previous) => {
      const merged = mergeApprovals(previous[conversationId] ?? [], incoming)
      if (merged === previous[conversationId]) return previous
      saveApprovalHistory(spaceRef.current, conversationId, merged)
      return { ...previous, [conversationId]: merged }
    })
  }, [])

  const cancelPersist = useCallback(() => {
    if (persistTimer.current) clearTimeout(persistTimer.current)
    persistTimer.current = null
  }, [])

  const stopFollowing = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    generation.current += 1
    cancelPersist()
  }, [cancelPersist])

  const fetchPage = useCallback(async (skip: number) => {
    setLoadingList(true)
    try {
      // The server lists the conversations of the space in the X-Space-Id header, newest first.
      const page = await listAssistantConversations(skip, PAGE_SIZE)

      setConversations((previous) => (skip === 0 ? page.items : [...previous, ...page.items]))
      setRawLoaded(skip + page.items.length)
      setRawTotal(page.totalCount)
      setListError(null)
    } catch (error) {
      setListError((error as Error)?.message || 'Failed to load conversations.')
    } finally {
      setLoadingList(false)
      if (skip === 0) setListReady(true)
    }
  }, [])

  // The newest read of the open conversation and the last event seen when it started: a read that began after the last
  // `turn.completed` already holds every saved turn, so the end of the run does not read the same thing again.
  const lastRead = useRef<{ id: string; seq: number; promise: Promise<AssistantConversationDetail> } | null>(null)
  const runConversations = useRef(new Map<string, string>())
  const seenSeq = useRef(0)
  const turnSeq = useRef(0)

  const refreshDetail = useCallback((id: string, gen: number) => {
    const promise = getAssistantConversation(id).then((next) => {
      if (next.activeRun) {
        runConversations.current.set(next.activeRun.id, id)
        setConversationStatus(id, next.activeRun.status)
      } else {
        setConversationStatus(id, null)
      }
      if (gen === generation.current) setDetail(next)

      return next
    })

    lastRead.current = { id, seq: seenSeq.current, promise }

    return promise
  }, [setConversationStatus])

  const readCovering = useCallback((id: string, gen: number) => {
    const last = lastRead.current

    return last && last.id === id && last.seq >= turnSeq.current ? last.promise : refreshDetail(id, gen)
  }, [refreshDetail])

  const settle = useCallback(async (id: string, gen: number) => {
    // The read below holds every turn, so a turn read still waiting to start is not needed.
    cancelPersist()

    try {
      await readCovering(id, gen)
    } catch {
      // The thread keeps what it had; the next open reads it again.
    }
    if (gen !== generation.current) return

    recordApprovalsFor(id, liveRef.current.approvals)
    dispatch({ type: 'settle' })
    setActiveRunId(null)
    setRunStartFallback(null)
    setStopping(false)
    setConversationStatus(id, null)
    void fetchPage(0)
  }, [cancelPersist, fetchPage, readCovering, recordApprovalsFor, setConversationStatus])

  const persistTurn = useCallback(async (id: string, gen: number, turn: number) => {
    try {
      await refreshDetail(id, gen)
      if (gen === generation.current) dispatch({ type: 'persisted', turn })
    } catch {
      // The completed turn stays on screen until the run settles.
    }
  }, [refreshDetail])

  const schedulePersist = useCallback((id: string, gen: number, turn: number) => {
    cancelPersist()
    persistTimer.current = setTimeout(() => {
      persistTimer.current = null
      void persistTurn(id, gen, turn)
    }, PERSIST_DELAY_MS)
  }, [cancelPersist, persistTurn])

  const afterStreamFailed = useCallback(async (id: string, gen: number) => {
    try {
      const next = await refreshDetail(id, gen)
      if (gen !== generation.current) return
      if (!next.activeRun) return void (await settle(id, gen))
    } catch {
      // Fall through: the connection is lost and so is the way to ask.
    }
    if (gen === generation.current) setStreamLost(true)
  }, [refreshDetail, settle])

  const follow = useCallback((id: string, run: AssistantRun, after: number) => {
    abortRef.current?.abort()

    const controller = new AbortController()
    const gen = generation.current

    abortRef.current = controller
    runConversations.current.set(run.id, id)
    seenSeq.current = after
    turnSeq.current = 0
    lastRead.current = null
    setActiveRunId(run.id)
    setRunStartFallback(Date.parse(run.createdDate) || Date.now())
    setConversationStatus(id, run.status === 'Queued' ? 'Running' : run.status)
    setStreamLost(false)

    const onEvent = (event: RunEvent) => {
      if (gen !== generation.current) return

      seenSeq.current = event.seq
      dispatch({ type: 'event', event })

      if (event.kind === RUN_EVENT.approvalRequested) setConversationStatus(id, 'AwaitingApproval')
      else if (event.kind === RUN_EVENT.approvalDecided) setConversationStatus(id, 'Running')
      else if (event.kind === RUN_EVENT.started || event.kind === RUN_EVENT.resumed) setConversationStatus(id, 'Running')
      else if (event.kind === RUN_EVENT.finished) setConversationStatus(id, null)

      if (event.kind !== RUN_EVENT.turnCompleted) return

      turnSeq.current = event.seq
      schedulePersist(id, gen, Number(event.payload.turn))
    }

    void followRun({ conversationId: id, runId: run.id, after, signal: controller.signal, onEvent }).then((outcome) => {
      if (outcome.kind === 'aborted' || gen !== generation.current) return
      if (outcome.kind === 'finished') void settle(id, gen)
      else void afterStreamFailed(id, gen)
    })
  }, [afterStreamFailed, schedulePersist, setConversationStatus, settle])

  // Keep persisted approval history in sync as approvals are requested and decided in the open thread.
  useEffect(() => {
    if (!selectedId || live.approvals.length === 0) return
    recordApprovalsFor(selectedId, live.approvals)
  }, [live.approvals, recordApprovalsFor, selectedId])

  const resetLive = (retainCompleted: boolean) => {
    dispatch({ type: 'reset', retainCompleted })
    setActiveRunId(null)
    setRunStartFallback(null)
    setStopping(false)
    setStreamLost(false)
    setNotice(null)
  }

  const openConversation = useCallback((id: string, isUserAction: boolean) => {
    if (isUserAction) userInteractedRef.current = true
    stopFollowing()
    resetLive(false)
    setSelectedId(id)
    setDetail(null)
    setLoadingThread(true)
    writeLastConversation(spaceRef.current, id)

    const storedApprovals = loadApprovalHistory(spaceRef.current, id)
    if (storedApprovals.length > 0) recordApprovalsFor(id, storedApprovals)

    const gen = generation.current

    getAssistantConversation(id)
      .then((next) => {
        if (gen !== generation.current) return
        setDetail(next)
        if (next.activeRun) {
          runConversations.current.set(next.activeRun.id, id)
          setConversationStatus(id, next.activeRun.status)
          // Joined from the first event: the turns already saved are in the thread, so the stream only shows the unfinished one.
          follow(id, next.activeRun, 0)
        } else {
          setConversationStatus(id, null)
        }
      })
      .catch((error) => {
        if (gen === generation.current) setNotice({ problem: 'other', text: (error as Error)?.message || 'Failed to open the conversation.' })
      })
      .finally(() => {
        if (gen === generation.current) setLoadingThread(false)
      })
  }, [follow, recordApprovalsFor, setConversationStatus, stopFollowing])

  const select = useCallback((id: string) => {
    setManualSelectSeq((value) => value + 1)
    openConversation(id, true)
  }, [openConversation])

  const startNew = useCallback((clearRemembered = true) => {
    if (clearRemembered) {
      userInteractedRef.current = true
      writeLastConversation(spaceRef.current, null)
    }
    stopFollowing()
    resetLive(true)
    setSelectedId(null)
    setDetail(null)
    setLoadingThread(false)
  }, [stopFollowing])

  // A conversation exists only once the first message is sent, so "New conversation" never leaves an empty one behind.
  // Resolves to null when another conversation was opened while it was being created: the new one then only joins the list.
  const ensureConversation = async (gen: number): Promise<string | null> => {
    if (selectedRef.current) return selectedRef.current

    const created = await createAssistantConversation(spaceId)

    if (gen !== generation.current) {
      setConversations((previous) => [created, ...previous])

      return null
    }

    setSelectedId(created.id)
    writeLastConversation(spaceId, created.id)
    setDetail({ ...created, messages: [] })
    setConversations((previous) => [created, ...previous])

    return created.id
  }

  const send = async (text: string) => {
    userInteractedRef.current = true
    setNotice(null)
    dispatch({ type: 'clearFailure' })
    setSending(true)

    // Opening another conversation while this is in flight bumps the generation: nothing of the answer belongs on that screen.
    const gen = generation.current

    try {
      const id = await ensureConversation(gen)
      if (id === null) return false

      // Preserve any decided approvals from the previous run before resetting live stream state for the next turn.
      recordApprovalsFor(id, liveRef.current.approvals)

      const sent = await sendAssistantMessage(id, text)
      if (gen !== generation.current) return true

      dispatch({ type: 'reset', retainCompleted: true })
      setDetail((current) => (current ? { ...current, messages: [...current.messages, sent.message] } : current))
      follow(id, sent.run, 0)

      return true
    } catch (error) {
      if (gen !== generation.current) return false

      const problem = classifySendError(error)

      setNotice(problem)
      if (problem.problem === 'busy' && selectedRef.current) void refreshAfterBusy(selectedRef.current)

      return false
    } finally {
      setSending(false)
    }
  }

  // The server says a run is active that this screen does not know: join it.
  const refreshAfterBusy = async (id: string) => {
    try {
      const next = await refreshDetail(id, generation.current)
      if (next.activeRun && !abortRef.current) {
        dispatch({ type: 'reset', retainCompleted: false })
        follow(id, next.activeRun, 0)
      }
    } catch {
      // The notice already says what happened.
    }
  }

  const stop = () => {
    if (!selectedId || !activeRunId) return

    setStopping(true)
    setConversationStatus(selectedId, 'Cancelling')
    cancelAssistantRun(selectedId, activeRunId).catch((error) => {
      setStopping(false)
      setNotice({ problem: 'other', text: (error as Error)?.message || 'The run could not be stopped.' })
    })
  }

  const reconnect = () => {
    const run = detail?.activeRun

    if (!selectedId || !run) return

    stopFollowing()
    follow(selectedId, run, liveRef.current.lastSeq)
  }

  const markDecided = useCallback((planId: string, outcome: ApprovalOutcome) => {
    dispatch({ type: 'decided', planId, outcome })
    const targetConvId = selectedRef.current

    if (targetConvId) {
      setSavedApprovalsByConv((previous) => {
        const list = previous[targetConvId]
        if (!list) return previous
        const updated = list.map((item) => (item.planId === planId && !item.outcome ? { ...item, outcome } : item))
        saveApprovalHistory(spaceRef.current, targetConvId, updated)
        return { ...previous, [targetConvId]: updated }
      })
      if (activeRunId) setConversationStatus(targetConvId, 'Running')
    }
  }, [activeRunId, setConversationStatus])

  const conversationStatuses = useMemo(() => {
    const merged: Record<string, AssistantRunStatus> = {}

    for (const item of conversations) {
      if (isActiveStatus(item.activeRunStatus)) merged[item.id] = item.activeRunStatus
    }
    for (const [id, status] of Object.entries(runtimeStatuses)) {
      if (isActiveStatus(status)) merged[id] = status
    }
    for (const approval of pendingApprovals) {
      const convId = approval.conversationId ?? (approval.runId ? runConversations.current.get(approval.runId) : undefined)

      if (convId) merged[convId] = 'AwaitingApproval'
    }

    return merged
  }, [conversations, pendingApprovals, runtimeStatuses])

  // When pending assistant approvals lack `conversationId` on today's server, probe the top recent conversations once.
  const refreshConversationStatuses = useCallback(() => {
    const unmatchedApprovals = pendingApprovalsRef.current.filter((item) => isAssistantOriginApproval(item) && !item.conversationId && (!item.runId || !runConversations.current.has(item.runId)))

    if (unmatchedApprovals.length === 0 || conversations.length === 0) return

    const probeKey = `${spaceId}:${unmatchedApprovals.map((a) => a.planId).sort().join(',')}`
    if (probedKeyRef.current === probeKey) return
    probedKeyRef.current = probeKey

    const candidates = conversations.slice(0, MAX_STATUS_PROBES).filter((item) => item.id !== selectedRef.current)

    void Promise.all(candidates.map(async (item) => {
      try {
        const inspected = await getAssistantConversation(item.id)
        if (inspected.activeRun) {
          runConversations.current.set(inspected.activeRun.id, item.id)
          setConversationStatus(item.id, inspected.activeRun.status)
        } else {
          setConversationStatus(item.id, null)
        }
      } catch {
        // Best-effort status probe; ignore failures silently.
      }
    }))
  }, [conversations, setConversationStatus, spaceId])

  useEffect(() => {
    autoOpenedRef.current = false
    userInteractedRef.current = false
    probedKeyRef.current = null
    setListReady(false)
    setRuntimeStatuses({})
    startNew(false)
    setConversations([])
    void fetchPage(0)
  }, [spaceId, startNew, fetchPage])

  // Auto-reopen the conversation waiting for approval (highest priority), or the last/most recent conversation after reload.
  useEffect(() => {
    if (!autoReopen || !listReady || conversations.length === 0) return

    const waitingId = conversations.find((item) => conversationStatuses[item.id] === 'AwaitingApproval')?.id

    if (waitingId && !userInteractedRef.current && selectedRef.current !== waitingId && !activeRunId) {
      autoOpenedRef.current = true
      openConversation(waitingId, false)
      return
    }

    if (autoOpenedRef.current || userInteractedRef.current || selectedRef.current != null) return

    autoOpenedRef.current = true
    const remembered = readLastConversation(spaceId)
    const targetId = (remembered && conversations.some((item) => item.id === remembered) ? remembered : conversations[0].id)

    openConversation(targetId, false)
    refreshConversationStatuses()
  }, [activeRunId, autoReopen, conversationStatuses, conversations, listReady, openConversation, refreshConversationStatuses, spaceId])

  useEffect(() => stopFollowing, [stopFollowing])

  const thread = useMemo(() => {
    const base = [
      ...buildThread(detail?.messages ?? [], live.toolOverrides),
      ...liveThread(liveItems(live), live.toolOverrides, live.toolTimings),
    ]
    const persistedApprovals = selectedId ? (savedApprovalsByConv[selectedId] ?? []) : []
    const combinedApprovals = mergeApprovals(persistedApprovals, live.approvals)
    const activePlanIds = new Set(live.approvals.map((item) => item.planId))

    return withApprovals(base, combinedApprovals, live.finishedStatus != null, { activePlanIds })
  }, [detail, live, savedApprovalsByConv, selectedId])

  const selectedTitle = useMemo(() => {
    if (!selectedId) return null
    return detail?.title ?? conversations.find((item) => item.id === selectedId)?.title ?? null
  }, [conversations, detail, selectedId])

  return {
    conversations,
    hasMoreConversations: rawLoaded < rawTotal,
    loadingList,
    listError,
    loadMoreConversations: () => void fetchPage(rawLoaded),
    selectedId,
    manualSelectSeq,
    selectedTitle,
    loadingThread,
    thread,
    running: activeRunId != null,
    runStartedAt: activeRunId != null ? (live.runStartedAt ?? runStartFallback) : null,
    awaitingApproval: isAwaitingApproval(live),
    conversationStatuses,
    refreshConversationStatuses,
    markDecided,
    conversationOfRun: (runId) => runConversations.current.get(runId),
    sending,
    stopping,
    notice,
    endNote: live.failure ? { kind: 'failed', text: runFailureText(live.failure.kind) } : live.finishedStatus === 'Cancelled' ? { kind: 'stopped', text: 'Stopped' } : null,
    streamLost,
    select,
    startNew: () => startNew(true),
    send,
    stop,
    reconnect,
  }
}
