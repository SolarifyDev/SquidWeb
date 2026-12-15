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
import { applyRunEvent, initialStreamState, liveItems, markPersisted, type RunStreamState } from './streamReducer'
import { buildThread, liveThread, type ThreadEntry } from './thread'

const PAGE_SIZE = 30

type LiveAction =
  | { type: 'reset'; retainCompleted: boolean }
  | { type: 'event'; event: RunEvent }
  | { type: 'persisted'; turn: number }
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
    case 'settle':
      return { ...state, pending: [], completed: [] }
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
  failureText: string | null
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

  const stopFollowing = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    generation.current += 1
  }, [])

  const fetchPage = useCallback(async (skip: number) => {
    setLoadingList(true)
    try {
      // The server lists the person's conversations in every space; only this space's are shown.
      const page = await listAssistantConversations(skip, PAGE_SIZE)
      const here = page.items.filter((item) => item.spaceId === spaceId)

      setConversations((previous) => (skip === 0 ? here : [...previous, ...here]))
      setRawLoaded(skip + page.items.length)
      setRawTotal(page.totalCount)
      setListError(null)
    } catch (error) {
      setListError((error as Error)?.message || 'Failed to load conversations.')
    } finally {
      setLoadingList(false)
    }
  }, [spaceId])

  const refreshDetail = useCallback(async (id: string, gen: number) => {
    const next = await getAssistantConversation(id)

    if (gen === generation.current) setDetail(next)

    return next
  }, [])

  const settle = useCallback(async (id: string, gen: number) => {
    try {
      await refreshDetail(id, gen)
    } catch {
      // The thread keeps what it had; the next open reads it again.
    }
    if (gen !== generation.current) return

    dispatch({ type: 'settle' })
    setActiveRunId(null)
    setStopping(false)
    void fetchPage(0)
  }, [fetchPage, refreshDetail])

  const persistTurn = useCallback(async (id: string, gen: number, turn: number) => {
    try {
      await refreshDetail(id, gen)
      if (gen === generation.current) dispatch({ type: 'persisted', turn })
    } catch {
      // The completed turn stays on screen until the run settles.
    }
  }, [refreshDetail])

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
    const controller = new AbortController()
    const gen = generation.current

    abortRef.current = controller
    setActiveRunId(run.id)
    setStreamLost(false)

    const onEvent = (event: RunEvent) => {
      if (gen !== generation.current) return
      dispatch({ type: 'event', event })
      if (event.kind === RUN_EVENT.turnCompleted) void persistTurn(id, gen, Number(event.payload.turn))
    }

    void followRun({ conversationId: id, runId: run.id, after, signal: controller.signal, onEvent }).then((outcome) => {
      if (outcome.kind === 'aborted' || gen !== generation.current) return
      if (outcome.kind === 'finished') void settle(id, gen)
      else void afterStreamFailed(id, gen)
    })
  }, [afterStreamFailed, persistTurn, settle])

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
  const ensureConversation = async (): Promise<string> => {
    if (selectedRef.current) return selectedRef.current

    const created = await createAssistantConversation(spaceId)

    setSelectedId(created.id)
    setDetail({ ...created, messages: [] })
    setConversations((previous) => [created, ...previous])

    return created.id
  }

  const send = async (text: string) => {
    setNotice(null)
    dispatch({ type: 'clearFailure' })
    setSending(true)

    try {
      const id = await ensureConversation()
      const sent = await sendAssistantMessage(id, text)

      dispatch({ type: 'reset', retainCompleted: true })
      setDetail((current) => (current ? { ...current, messages: [...current.messages, sent.message] } : current))
      follow(id, sent.run, 0)

      return true
    } catch (error) {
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

  const thread = useMemo(() => [...buildThread(detail?.messages ?? []), ...liveThread(liveItems(live))], [detail, live])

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
    sending,
    stopping,
    notice,
    failureText: live.failure ? runFailureText(live.failure.kind) : null,
    streamLost,
    select,
    startNew,
    send,
    stop,
    reconnect,
  }
}
