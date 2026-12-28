import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  cancelAssistantRun,
  createAssistantConversation,
  deleteAssistantConversation,
  getAssistantConversation,
  listAssistantConversations,
  sendAssistantMessage,
  type AssistantConversation,
  type AssistantConversationDetail,
  type AssistantConversationEngine,
  type AssistantMessage,
  type AssistantRun,
  type AssistantRunStatus,
} from 'pages/apis/assistantConversation'
import type { PlanApproval } from 'pages/apis/planApproval'
import { clearAllReadCaches } from 'utils/readCache'
import { isNotFound } from 'utils/request'
import {
  clearRunEndStatus,
  loadApprovalHistory,
  loadRunEndStatus,
  mergeApprovals,
  saveApprovalHistory,
  saveRunEndStatus,
  type StoredRunEndStatus,
} from './approvalHistory'
import { classifySendError, deleteFailureText, runFailureActions, runFailureText, type FailedTool, type SendError } from './assistantErrors'
import { engineRequest, type AssistantEngine } from './assistantEngine'
import { signInCommand } from './myComputer'
import { followRun } from './followRun'
import type { ModelRetry } from './retry'
import { RUN_EVENT, type RunEvent } from './runEvents'
import {
  applyRunEvent,
  decideLocally,
  initialStreamState,
  isAwaitingApproval,
  liveItems,
  markPersisted,
  settleRun,
  type ApprovalOutcome,
  type RunApproval,
  type RunStreamState,
} from './streamReducer'
import { buildThread, liveThread, withApprovals, type ThreadEntry, type ToolEntry } from './thread'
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

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record

  const next = { ...record }
  delete next[key]

  return next
}

function lastMessageSeqOf(messages: AssistantMessage[] | undefined): number {
  if (!messages || messages.length === 0) return 0
  return messages.reduce((max, item) => Math.max(max, item.seq), 0)
}

/** A failed run's note: the sentence, and for a failure of the person's computer the next steps and, when the tool needs signing in, the command for it. */
function failedNote(errorKind: string | null | undefined, tool: FailedTool | null): EndNote {
  const command = errorKind === 'HarnessNotSignedIn' && tool?.id ? signInCommand(tool.id) : undefined

  const actions = runFailureActions(errorKind)

  return { kind: 'failed', text: runFailureText(errorKind, tool), ...(actions.length > 0 ? { actions } : {}), ...(command ? { command } : {}) }
}

function toolOf(engine: AssistantConversationEngine | null | undefined): FailedTool | null {
  return engine?.kind === 'local' ? { id: engine.harness, name: engine.harnessName } : null
}

function endNoteFromRunStatus(status: AssistantRunStatus | null | undefined, errorKind: string | null | undefined, tool: FailedTool | null): EndNote | null {
  if (status === 'Cancelled') return { kind: 'stopped', text: 'Stopped' }
  if (status === 'Failed') return failedNote(errorKind, tool)

  return null
}

/** True when the conversation has at least one user turn and the last user turn has no assistant text answer. */
function endsWithoutAssistantReply(messages: AssistantMessage[] | undefined): boolean {
  if (!messages || messages.length === 0) return false

  let lastUserIndex = -1
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') {
      lastUserIndex = i
      break
    }
  }
  if (lastUserIndex < 0) return false

  for (let i = lastUserIndex + 1; i < messages.length; i += 1) {
    const msg = messages[i]
    if (msg.role === 'assistant' && Boolean(msg.text?.trim())) return false
  }

  return true
}

function timestampOf(iso: string): number {
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * Merges a fetched conversation page into the currently loaded list without duplicates or shrinking:
 * - `refresh` (page 0 after a run settles): applies fresh page-1 updates, inserts new items, preserves
 *   already-loaded older pages, and sorts newest first by `updatedDate`.
 * - `append` (Load more): deduplicates overlapping rows across shifted page boundaries without
 *   downgrading a fresher existing copy, appends unseen rows, and re-sorts newest first by `updatedDate`.
 */
export function mergeConversationPages(
  existing: AssistantConversation[],
  incoming: AssistantConversation[],
  mode: 'refresh' | 'append',
): AssistantConversation[] {
  const byId = new Map<string, AssistantConversation>()

  for (const item of existing) byId.set(item.id, item)
  for (const item of incoming) {
    const prev = byId.get(item.id)
    if (!prev || mode === 'refresh' || timestampOf(item.updatedDate) >= timestampOf(prev.updatedDate)) {
      byId.set(item.id, item)
    }
  }

  // Preserve server/existing ordering for equal timestamps while always sorting newest updatedDate first.
  const orderHint = new Map<string, number>()
  let idx = 0
  const primary = mode === 'refresh' ? incoming : existing
  const secondary = mode === 'refresh' ? existing : incoming
  for (const item of primary) {
    if (!orderHint.has(item.id)) orderHint.set(item.id, idx++)
  }
  for (const item of secondary) {
    if (!orderHint.has(item.id)) orderHint.set(item.id, idx++)
  }

  return [...byId.values()].sort((a, b) => {
    const diff = timestampOf(b.updatedDate) - timestampOf(a.updatedDate)
    if (diff !== 0) return diff
    return (orderHint.get(a.id) ?? 0) - (orderHint.get(b.id) ?? 0)
  })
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

/** Whether a conversation is gone; when it is not, why, in words for the person. */
export type DeleteOutcome = { ok: true } | { ok: false; text: string }

export interface UseAssistantChatOptions {
  /** Reopen a waiting or recent conversation automatically when the space loads (e.g. after a page reload). */
  autoReopen?: boolean
  /** Pending approvals in the space, used to highlight and prioritize conversations awaiting approval. */
  pendingApprovals?: PlanApproval[]
  /** Space ID that `pendingApprovals` were loaded for, preventing stale cross-space approvals from firing auto-reopen. */
  pendingApprovalsSpaceId?: number | null
}

export interface AssistantChat {
  conversations: AssistantConversation[]
  totalConversations: number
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
  /** When something (text, a tool event, any event, a decision on an approval) last came from the active run, by this screen's clock; null when none is active. */
  lastActivityAt: number | null
  /** The model call failed and the run waits to try again; null otherwise. */
  modelRetry: ModelRetry | null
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
  /** Deletes a conversation for good. An already deleted one (404) counts as deleted. */
  deleteConversation: (id: string) => Promise<DeleteOutcome>
  /** True when the message was accepted. `engine` is who answers when this message starts a new conversation; an existing one keeps its own. */
  send: (text: string, engine?: AssistantEngine | null) => Promise<boolean>
  /** Who answers the open conversation; null while none is open. */
  selectedEngine: AssistantConversationEngine | null
  /** A run for a computer is queued and the computer has not taken it yet. */
  waitingForComputer: boolean
  stop: () => void
  reconnect: () => void
}

/** Everything the assistant panel's conversation side does: the list, the open thread, and the run being followed. */
export function useAssistantChat(spaceId: number, options: UseAssistantChatOptions = {}): AssistantChat {
  const { autoReopen = false, pendingApprovals = [], pendingApprovalsSpaceId } = options
  const [conversations, setConversations] = useState<AssistantConversation[]>([])
  const [rawTotal, setRawTotal] = useState(0)
  const [pagingExhausted, setPagingExhausted] = useState(false)
  const [loadingList, setLoadingList] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [listReadySpaceId, setListReadySpaceId] = useState<number | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [manualSelectSeq, setManualSelectSeq] = useState(0)
  const [detail, setDetail] = useState<AssistantConversationDetail | null>(null)
  const [loadingThread, setLoadingThread] = useState(false)
  const [live, dispatch] = useReducer(liveReducer, undefined, () => initialStreamState(true))
  const [activeRunId, setActiveRunId] = useState<string | null>(null)
  const [runStartFallback, setRunStartFallback] = useState<number | null>(null)
  const [lastActivityAt, setLastActivityAt] = useState<number | null>(null)
  const [sending, setSending] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [notice, setNotice] = useState<SendError | null>(null)
  const [streamLost, setStreamLost] = useState(false)
  const [runtimeStatuses, setRuntimeStatuses] = useState<Record<string, AssistantRunStatus>>({})
  const [savedApprovalsByConv, setSavedApprovalsByConv] = useState<Record<string, RunApproval[]>>({})
  const [savedEndStatusByConv, setSavedEndStatusByConv] = useState<Record<string, StoredRunEndStatus>>({})

  const spacePendingApprovals = useMemo(
    () => pendingApprovals.filter((item) => item.spaceId === spaceId),
    [pendingApprovals, spaceId],
  )

  const abortRef = useRef<AbortController | null>(null)
  // Bumped whenever the open conversation changes, so an answer for the one left behind is ignored.
  const generation = useRef(0)
  // Separate generations/tickets so concurrent refresh (page 1) and load-more (append) never cancel each other,
  // while space switches / replace invalidate both cleanly.
  const listResetGenRef = useRef(0)
  const refreshTicketRef = useRef(0)
  const appendTicketRef = useRef(0)
  const inFlightListCountRef = useRef(0)
  const liveRef = useRef(live)
  liveRef.current = live
  const selectedRef = useRef(selectedId)
  selectedRef.current = selectedId
  const spaceRef = useRef(spaceId)
  spaceRef.current = spaceId
  const conversationsRef = useRef(conversations)
  conversationsRef.current = conversations
  // Conversations deleted here: a page that was already on its way, or a later read from a replica that lags, must not bring them back.
  const deletedIds = useRef(new Set<string>())
  const deleteSeq = useRef(0)
  // The conversation this screen just created, which has no title until its first message is sent.
  const untitledCreated = useRef<string | null>(null)
  const rereadList = useRef<(spaceId: number) => void>(() => {})
  const autoOpenedRef = useRef(false)
  const userInteractedRef = useRef(false)
  const probedKeyRef = useRef<string | null>(null)
  const pendingApprovalsRef = useRef(spacePendingApprovals)
  pendingApprovalsRef.current = spacePendingApprovals
  const runOutcomeRef = useRef<{ status: string | null; failureKind?: string }>({ status: null })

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
      const existing = previous[conversationId] ?? []
      const merged = mergeApprovals(existing, incoming)
      if (merged === existing) return previous
      saveApprovalHistory(spaceRef.current, conversationId, merged)
      return { ...previous, [conversationId]: merged }
    })
  }, [])

  const recordEndStatus = useCallback((conversationId: string, status: StoredRunEndStatus | null) => {
    if (status) {
      saveRunEndStatus(spaceRef.current, conversationId, status)
      setSavedEndStatusByConv((prev) => ({ ...prev, [conversationId]: status }))
    } else {
      clearRunEndStatus(spaceRef.current, conversationId)
      setSavedEndStatusByConv((prev) => {
        if (!(conversationId in prev)) return prev
        const next = { ...prev }
        delete next[conversationId]
        return next
      })
    }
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

  const fetchPage = useCallback(async (skip: number, mode: 'replace' | 'refresh' | 'append', targetSpaceId = spaceRef.current) => {
    let resetGen: number
    let ticket = 0

    if (mode === 'replace') {
      resetGen = ++listResetGenRef.current
      refreshTicketRef.current += 1
      appendTicketRef.current += 1
      inFlightListCountRef.current = 0
    } else if (mode === 'refresh') {
      resetGen = listResetGenRef.current
      ticket = ++refreshTicketRef.current
    } else {
      resetGen = listResetGenRef.current
      ticket = ++appendTicketRef.current
    }

    const isCurrent = () => {
      if (spaceRef.current !== targetSpaceId || resetGen !== listResetGenRef.current) return false
      if (mode === 'refresh') return ticket === refreshTicketRef.current
      if (mode === 'append') return ticket === appendTicketRef.current
      return true
    }

    inFlightListCountRef.current += 1
    setLoadingList(true)
    const deletesAtStart = deleteSeq.current
    try {
      // The server lists the conversations of the space in the X-Space-Id header, newest first.
      const page = await listAssistantConversations(skip, PAGE_SIZE)

      if (!isCurrent()) return
      const items = page.items.filter((item) => !deletedIds.current.has(item.id))

      setConversations((previous) => {
        if (mode === 'replace') return mergeConversationPages([], items, 'append')
        return mergeConversationPages(previous, items, mode)
      })
      setRawTotal(Math.max(0, page.totalCount - (page.items.length - items.length)))
      // A delete happened while this page was on its way: it may count a conversation that is gone, so read the total again.
      if (deleteSeq.current !== deletesAtStart) rereadList.current(targetSpaceId)
      if (mode === 'append' && page.items.length === 0) setPagingExhausted(true)
      else if (mode === 'replace') setPagingExhausted(false)
      setListError(null)
    } catch (error) {
      if (!isCurrent()) return
      setListError((error as Error)?.message || 'Failed to load conversations.')
    } finally {
      if (spaceRef.current === targetSpaceId && resetGen === listResetGenRef.current) {
        inFlightListCountRef.current = Math.max(0, inFlightListCountRef.current - 1)
        if (inFlightListCountRef.current === 0) setLoadingList(false)
        if (skip === 0 && isCurrent()) setListReadySpaceId(targetSpaceId)
      }
    }
  }, [])

  rereadList.current = (targetSpaceId) => void fetchPage(0, 'refresh', targetSpaceId)

  // The newest read of the open conversation and the last event seen when it started: a read that began after the last
  // `turn.completed` already holds every saved turn, so the end of the run does not read the same thing again.
  const lastRead = useRef<{ id: string; seq: number; promise: Promise<AssistantConversationDetail> } | null>(null)
  const runConversations = useRef(new Map<string, string>())
  const seenSeq = useRef(0)
  const turnSeq = useRef(0)

  const refreshDetail = useCallback((id: string, gen: number) => {
    const promise = getAssistantConversation(id).then((next) => {
      if (next.activeRun && isActiveStatus(next.activeRun.status)) {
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

    let refreshed: AssistantConversationDetail | null = null
    try {
      refreshed = await readCovering(id, gen)
    } catch {
      // The thread keeps what it had; the next open reads it again.
    }
    if (gen !== generation.current) return

    const finalStatus = runOutcomeRef.current.status ?? liveRef.current.finishedStatus
    const finalFailureKind = runOutcomeRef.current.failureKind ?? liveRef.current.failure?.kind
    const seq = lastMessageSeqOf(refreshed?.messages)

    if (finalStatus === 'Cancelled') {
      recordEndStatus(id, { kind: 'stopped', lastMessageSeq: seq })
    } else if (finalStatus === 'Failed' || finalFailureKind) {
      recordEndStatus(id, { kind: 'failed', errorKind: finalFailureKind, lastMessageSeq: seq })
    } else if (finalStatus === 'Completed') {
      recordEndStatus(id, null)
    }

    recordApprovalsFor(id, liveRef.current.approvals)
    dispatch({ type: 'settle' })
    setActiveRunId(null)
    setRunStartFallback(null)
    setStopping(false)
    setConversationStatus(id, null)
    // Merge page 1 into already-loaded pages so pages 2+ never disappear after a run finishes.
    void fetchPage(0, 'refresh', spaceRef.current)
  }, [cancelPersist, fetchPage, readCovering, recordApprovalsFor, recordEndStatus, setConversationStatus])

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
      if (!next.activeRun || !isActiveStatus(next.activeRun.status)) return void (await settle(id, gen))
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
    runOutcomeRef.current = { status: null }
    setActiveRunId(run.id)
    setRunStartFallback(Date.parse(run.createdDate) || Date.now())
    setLastActivityAt(Date.now())
    setConversationStatus(id, run.status === 'Queued' ? 'Running' : run.status)
    setStreamLost(false)

    const onEvent = (event: RunEvent) => {
      if (gen !== generation.current) return

      seenSeq.current = event.seq
      setLastActivityAt(Date.now())
      dispatch({ type: 'event', event })

      if (event.kind === RUN_EVENT.approvalRequested) setConversationStatus(id, 'AwaitingApproval')
      else if (event.kind === RUN_EVENT.approvalDecided) setConversationStatus(id, 'Running')
      // The tool may have changed anything on the server, and that change never went through this app's own requests.
      else if (event.kind === RUN_EVENT.toolFinished) clearAllReadCaches()
      else if (event.kind === RUN_EVENT.started || event.kind === RUN_EVENT.resumed) setConversationStatus(id, 'Running')
      else if (event.kind === RUN_EVENT.failed) {
        runOutcomeRef.current = { ...runOutcomeRef.current, failureKind: String(event.payload.kind ?? '') || undefined }
      } else if (event.kind === RUN_EVENT.finished) {
        runOutcomeRef.current = { ...runOutcomeRef.current, status: String(event.payload.status ?? '') || null }
        setConversationStatus(id, null)
      }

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
    runOutcomeRef.current = { status: null }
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

    const storedEndStatus = loadRunEndStatus(spaceRef.current, id)
    if (storedEndStatus) {
      setSavedEndStatusByConv((prev) => (prev[id] === storedEndStatus ? prev : { ...prev, [id]: storedEndStatus }))
    }

    const gen = generation.current

    getAssistantConversation(id)
      .then((next) => {
        if (gen !== generation.current) return
        setDetail(next)
        if (next.activeRun && isActiveStatus(next.activeRun.status)) {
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

  const forgetConversation = useCallback((id: string, confirmed: boolean) => {
    const wasListed = conversationsRef.current.some((item) => item.id === id)

    deletedIds.current.add(id)
    deleteSeq.current += 1
    setConversations((previous) => previous.filter((item) => item.id !== id))
    if (confirmed || wasListed) setRawTotal((previous) => Math.max(0, previous - 1))

    saveApprovalHistory(spaceRef.current, id, [])
    clearRunEndStatus(spaceRef.current, id)
    setSavedApprovalsByConv((previous) => withoutKey(previous, id))
    setSavedEndStatusByConv((previous) => withoutKey(previous, id))
    setRuntimeStatuses((previous) => withoutKey(previous, id))
    for (const [runId, conversationId] of runConversations.current) if (conversationId === id) runConversations.current.delete(runId)

    if (readLastConversation(spaceRef.current) === id) writeLastConversation(spaceRef.current, null)
    if (selectedRef.current === id) startNew(true)
  }, [startNew])

  const deleteConversation = useCallback(async (id: string): Promise<DeleteOutcome> => {
    let confirmed = true

    try {
      await deleteAssistantConversation(id)
    } catch (error) {
      if (!isNotFound(error)) return { ok: false, text: deleteFailureText(error) }
      confirmed = false
    }

    forgetConversation(id, confirmed)

    return { ok: true }
  }, [forgetConversation])

  // A conversation exists only once the first message is sent, so "New conversation" never leaves an empty one behind.
  // Resolves to null when another conversation was opened while it was being created: the new one then only joins the list.
  const ensureConversation = async (gen: number, engine?: AssistantEngine | null): Promise<string | null> => {
    if (selectedRef.current) return selectedRef.current

    const requested = engineRequest(engine ?? null)
    const created = await (requested ? createAssistantConversation(spaceId, requested) : createAssistantConversation(spaceId))

    setConversations((previous) => mergeConversationPages(previous, [created], 'refresh'))
    setRawTotal((previous) => previous + 1)

    if (gen !== generation.current) return null

    untitledCreated.current = created.title?.trim() ? null : created.id
    setSelectedId(created.id)
    writeLastConversation(spaceId, created.id)
    setDetail({ ...created, messages: [] })

    return created.id
  }

  const isUntitled = (id: string) => {
    if (untitledCreated.current === id) return true

    const known = conversationsRef.current.find((item) => item.id === id)

    return known != null && !known.title?.trim()
  }

  // The server titles a conversation from its first message when it is sent, and a run can take minutes: read the title once now instead of at the end.
  const readTitle = async (id: string, gen: number) => {
    try {
      const { title } = await getAssistantConversation(id)

      if (!title?.trim()) return
      setConversations((previous) => previous.map((item) => (item.id === id ? { ...item, title } : item)))
      if (gen === generation.current) setDetail((current) => (current && current.id === id ? { ...current, title } : current))
    } catch {
      // The title shows when the run ends and the list is read again.
    }
  }

  const send = async (text: string, engine?: AssistantEngine | null) => {
    userInteractedRef.current = true
    setNotice(null)
    dispatch({ type: 'clearFailure' })
    setSending(true)

    // Opening another conversation while this is in flight bumps the generation: nothing of the answer belongs on that screen.
    const gen = generation.current

    try {
      const id = await ensureConversation(gen, engine)
      if (id === null) return false

      // Preserve any decided approvals from the previous run before resetting live stream state for the next turn.
      recordApprovalsFor(id, liveRef.current.approvals)
      recordEndStatus(id, null)

      const sent = await sendAssistantMessage(id, text)
      if (gen !== generation.current) return true

      dispatch({ type: 'reset', retainCompleted: true })
      setDetail((current) => (current ? { ...current, activeRun: sent.run, messages: [...current.messages, sent.message] } : current))
      follow(id, sent.run, 0)
      if (isUntitled(id)) {
        untitledCreated.current = null
        void readTitle(id, gen)
      }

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
      if (next.activeRun && isActiveStatus(next.activeRun.status) && !abortRef.current) {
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

    if (!selectedId || !run || !isActiveStatus(run.status)) return

    stopFollowing()
    follow(selectedId, run, liveRef.current.lastSeq)
  }

  const markDecided = useCallback((planId: string, outcome: ApprovalOutcome) => {
    dispatch({ type: 'decided', planId, outcome })
    setLastActivityAt(Date.now())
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
    for (const approval of spacePendingApprovals) {
      const convId = approval.conversationId ?? (approval.runId ? runConversations.current.get(approval.runId) : undefined)

      if (convId) merged[convId] = 'AwaitingApproval'
    }

    return merged
  }, [conversations, runtimeStatuses, spacePendingApprovals])

  // When pending assistant approvals lack `conversationId` on older servers, probe the top recent conversations once.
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
        if (inspected.activeRun && isActiveStatus(inspected.activeRun.status)) {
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
    listResetGenRef.current += 1
    refreshTicketRef.current += 1
    appendTicketRef.current += 1
    inFlightListCountRef.current = 0
    autoOpenedRef.current = false
    userInteractedRef.current = false
    probedKeyRef.current = null
    setListReadySpaceId(null)
    setRuntimeStatuses({})
    setRawTotal(0)
    setPagingExhausted(false)
    startNew(false)
    setConversations([])
    void fetchPage(0, 'replace', spaceId)
  }, [spaceId, startNew, fetchPage])

  // Auto-reopen once per space/drawer open once both the list and approvals for this space have loaded.
  // Prioritizes a conversation waiting for approval, then the last opened or newest conversation; never interrupts a passive reader later.
  useEffect(() => {
    const approvalsReady = pendingApprovalsSpaceId === undefined || pendingApprovalsSpaceId === spaceId

    if (!autoReopen || listReadySpaceId !== spaceId || !approvalsReady || conversations.length === 0) return
    if (autoOpenedRef.current || userInteractedRef.current || selectedRef.current != null) return

    autoOpenedRef.current = true
    const waitingId = conversations.find((item) => conversationStatuses[item.id] === 'AwaitingApproval')?.id

    if (waitingId) {
      openConversation(waitingId, false)
      return
    }

    const remembered = readLastConversation(spaceId)
    const targetId = remembered && conversations.some((item) => item.id === remembered) ? remembered : conversations[0].id

    openConversation(targetId, false)
    refreshConversationStatuses()
  }, [
    autoReopen,
    conversationStatuses,
    conversations,
    listReadySpaceId,
    openConversation,
    pendingApprovalsSpaceId,
    refreshConversationStatuses,
    spaceId,
  ])

  useEffect(() => stopFollowing, [stopFollowing])

  const thread = useMemo(() => {
    const base = [
      ...buildThread(detail?.messages ?? [], live.toolOverrides),
      ...liveThread(liveItems(live), live.toolOverrides, live.toolTimings),
    ]
    const settledToolCallIds = new Set(
      base
        .filter((entry): entry is ToolEntry => entry.kind === 'tool' && Boolean(entry.callId) && entry.status !== 'running' && entry.status !== 'waiting')
        .map((entry) => entry.callId!),
    )
    const pendingPlanIds = new Set(spacePendingApprovals.map((item) => item.planId))
    const livePlanIds = new Set(live.approvals.map((item) => item.planId))
    const runAwaiting = detail?.activeRun?.status === 'AwaitingApproval' || isAwaitingApproval(live)

    // A stored approval with no outcome is only actionable when still live, still pending on the server,
    // or while the run itself is AwaitingApproval and no settled tool result already answers that call.
    const persistedApprovals = (selectedId ? (savedApprovalsByConv[selectedId] ?? []) : []).filter((item) => {
      if (item.outcome != null) return true
      if (livePlanIds.has(item.planId)) return true
      if (settledToolCallIds.has(item.toolCallId)) return false
      if (pendingPlanIds.has(item.planId)) return true
      return runAwaiting && (pendingApprovalsSpaceId !== spaceId || pendingPlanIds.size === 0)
    })

    const combinedApprovals = mergeApprovals(persistedApprovals, live.approvals)
    const activePlanIds = new Set([...livePlanIds, ...pendingPlanIds])

    return withApprovals(base, combinedApprovals, live.finishedStatus != null, { activePlanIds })
  }, [detail, live, pendingApprovalsSpaceId, savedApprovalsByConv, selectedId, spaceId, spacePendingApprovals])

  // Prefer real terminal status (live stream, server `lastRun`, terminal `activeRun`, or same-session record).
  // On a cold reopen where the server has no `lastRun` and the last turn has no assistant answer, show a neutral
  // marker with Retry rather than guessing Stopped or Failed.
  const selectedEngine = useMemo<AssistantConversationEngine | null>(() => {
    if (!selectedId) return null

    return detail?.engine ?? conversations.find((item) => item.id === selectedId)?.engine ?? null
  }, [conversations, detail, selectedId])

  const endNote = useMemo<EndNote | null>(() => {
    const tool = toolOf(selectedEngine)

    if (live.failure) return failedNote(live.failure.kind, tool)
    if (live.finishedStatus === 'Cancelled') return { kind: 'stopped', text: 'Stopped' }
    if (activeRunId != null || live.finishedStatus != null || loadingThread || !detail) return null
    if (detail.activeRun && isActiveStatus(detail.activeRun.status)) return null

    if (detail.lastRun) {
      const lastRunNote = endNoteFromRunStatus(detail.lastRun.status, detail.lastRun.errorKind, tool)
      if (lastRunNote) return lastRunNote
      if (detail.lastRun.status === 'Completed') return null
    }

    const serverRunNote = endNoteFromRunStatus(detail.activeRun?.status, detail.activeRun?.errorKind, tool)
    if (serverRunNote) return serverRunNote

    const stored = selectedId ? savedEndStatusByConv[selectedId] : undefined
    if (stored && stored.lastMessageSeq === lastMessageSeqOf(detail.messages)) {
      return stored.kind === 'stopped'
        ? { kind: 'stopped', text: 'Stopped' }
        : failedNote(stored.errorKind, tool)
    }

    if (endsWithoutAssistantReply(detail.messages)) {
      return { kind: 'incomplete', text: 'This turn ended without a reply' }
    }

    return null
  }, [activeRunId, detail, live.failure, live.finishedStatus, loadingThread, savedEndStatusByConv, selectedEngine, selectedId])

  const selectedTitle = useMemo(() => {
    if (!selectedId) return null
    return detail?.title ?? conversations.find((item) => item.id === selectedId)?.title ?? null
  }, [conversations, detail, selectedId])

  const loadMoreConversations = useCallback(() => {
    void fetchPage(conversationsRef.current.length, 'append', spaceRef.current)
  }, [fetchPage])

  return {
    conversations,
    totalConversations: Math.max(rawTotal, conversations.length),
    hasMoreConversations: !pagingExhausted && conversations.length < rawTotal,
    loadingList,
    listError,
    loadMoreConversations,
    selectedId,
    manualSelectSeq,
    selectedTitle,
    loadingThread,
    thread,
    running: activeRunId != null,
    runStartedAt: activeRunId != null ? (live.runStartedAt ?? runStartFallback) : null,
    lastActivityAt: activeRunId != null ? lastActivityAt : null,
    modelRetry: activeRunId != null ? live.retry : null,
    awaitingApproval: isAwaitingApproval(live),
    conversationStatuses,
    refreshConversationStatuses,
    markDecided,
    conversationOfRun: (runId) => runConversations.current.get(runId),
    sending,
    stopping,
    notice,
    endNote,
    selectedEngine,
    waitingForComputer: activeRunId != null && selectedEngine?.kind === 'local' && live.runStartedAt == null && !live.approvals.some((approval) => approval.outcome == null),
    streamLost,
    select,
    startNew: () => startNew(true),
    deleteConversation,
    send,
    stop,
    reconnect,
  }
}
