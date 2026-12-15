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
} from 'pages/apis/assistantConversation'
import { classifySendError, runFailureText, type SendError } from './assistantErrors'
import { followRun } from './followRun'
import { RUN_EVENT, type RunEvent } from './runEvents'
import { applyRunEvent, decideLocally, initialStreamState, isAwaitingApproval, liveItems, markPersisted, settleRun, type ApprovalOutcome, type RunStreamState } from './streamReducer'
import { buildThread, liveThread, withApproval, type ThreadEntry } from './thread'
import type { EndNote } from './ThreadView'

const PAGE_SIZE = 30
/** Turns completing close together (a reopened run replays all of them) are saved-read once, after the last. */
const PERSIST_DELAY_MS = 100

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

export interface AssistantChat {
  conversations: AssistantConversation[]
  hasMoreConversations: boolean
  loadingList: boolean
  listError: string | null
  loadMoreConversations: () => void
  selectedId: string | null
  loadingThread: boolean
  thread: ThreadEntry[]
  /** A run is active in the selected conversation, so the person cannot send. */
  running: boolean
  sending: boolean
  stopping: boolean
  notice: SendError | null
  /** The run is paused for the person to decide on the card in the thread. */
  awaitingApproval: boolean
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
export function useAssistantChat(spaceId: number): AssistantChat {
  const [conversations, setConversations] = useState<AssistantConversation[]>([])
  const [rawLoaded, setRawLoaded] = useState(0)
  const [rawTotal, setRawTotal] = useState(0)
  const [loadingList, setLoadingList] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<AssistantConversationDetail | null>(null)
  const [loadingThread, setLoadingThread] = useState(false)
  const [live, dispatch] = useReducer(liveReducer, undefined, () => initialStreamState(true))
  const [activeRunId, setActiveRunId] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [notice, setNotice] = useState<SendError | null>(null)
  const [streamLost, setStreamLost] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  // Bumped whenever the open conversation changes, so an answer for the one left behind is ignored.
  const generation = useRef(0)
  const liveRef = useRef(live)
  liveRef.current = live
  const selectedRef = useRef(selectedId)
  selectedRef.current = selectedId

  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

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
      if (gen === generation.current) setDetail(next)

      return next
    })

    lastRead.current = { id, seq: seenSeq.current, promise }

    return promise
  }, [])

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

    dispatch({ type: 'settle' })
    setActiveRunId(null)
    setStopping(false)
    void fetchPage(0)
  }, [cancelPersist, fetchPage, readCovering])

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
    setStreamLost(false)

    const onEvent = (event: RunEvent) => {
      if (gen !== generation.current) return

      seenSeq.current = event.seq
      dispatch({ type: 'event', event })

      if (event.kind !== RUN_EVENT.turnCompleted) return

      turnSeq.current = event.seq
      schedulePersist(id, gen, Number(event.payload.turn))
    }

    void followRun({ conversationId: id, runId: run.id, after, signal: controller.signal, onEvent }).then((outcome) => {
      if (outcome.kind === 'aborted' || gen !== generation.current) return
      if (outcome.kind === 'finished') void settle(id, gen)
      else void afterStreamFailed(id, gen)
    })
  }, [afterStreamFailed, schedulePersist, settle])

  const resetLive = (retainCompleted: boolean) => {
    dispatch({ type: 'reset', retainCompleted })
    setActiveRunId(null)
    setStopping(false)
    setStreamLost(false)
    setNotice(null)
  }

  const select = useCallback((id: string) => {
    stopFollowing()
    resetLive(false)
    setSelectedId(id)
    setDetail(null)
    setLoadingThread(true)

    const gen = generation.current

    getAssistantConversation(id)
      .then((next) => {
        if (gen !== generation.current) return
        setDetail(next)
        // Joined from the first event: the turns already saved are in the thread, so the stream only shows the unfinished one.
        if (next.activeRun) follow(id, next.activeRun, 0)
      })
      .catch((error) => {
        if (gen === generation.current) setNotice({ problem: 'other', text: (error as Error)?.message || 'Failed to open the conversation.' })
      })
      .finally(() => {
        if (gen === generation.current) setLoadingThread(false)
      })
  }, [follow, stopFollowing])

  const startNew = useCallback(() => {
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
    setDetail({ ...created, messages: [] })
    setConversations((previous) => [created, ...previous])

    return created.id
  }

  const send = async (text: string) => {
    setNotice(null)
    dispatch({ type: 'clearFailure' })
    setSending(true)

    // Opening another conversation while this is in flight bumps the generation: nothing of the answer belongs on that screen.
    const gen = generation.current

    try {
      const id = await ensureConversation(gen)
      if (id === null) return false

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

  useEffect(() => {
    startNew()
    setConversations([])
    void fetchPage(0)
  }, [spaceId, startNew, fetchPage])

  useEffect(() => stopFollowing, [stopFollowing])

  const thread = useMemo(() => withApproval([...buildThread(detail?.messages ?? [], live.toolOverrides), ...liveThread(liveItems(live), live.toolOverrides)], live.approval, live.finishedStatus != null), [detail, live])

  return {
    conversations,
    hasMoreConversations: rawLoaded < rawTotal,
    loadingList,
    listError,
    loadMoreConversations: () => void fetchPage(rawLoaded),
    selectedId,
    loadingThread,
    thread,
    running: activeRunId != null,
    awaitingApproval: isAwaitingApproval(live),
    markDecided: (planId, outcome) => dispatch({ type: 'decided', planId, outcome }),
    conversationOfRun: (runId) => runConversations.current.get(runId),
    sending,
    stopping,
    notice,
    endNote: live.failure ? { kind: 'failed', text: runFailureText(live.failure.kind) } : live.finishedStatus === 'Cancelled' ? { kind: 'stopped', text: 'Stopped' } : null,
    streamLost,
    select,
    startNew,
    send,
    stop,
    reconnect,
  }
}
