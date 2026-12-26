import type { PlanConfirmation } from 'pages/apis/planApproval'
import type { ModelRetry } from './retry'
import { RUN_EVENT, type RunEvent } from './runEvents'
import { inferToolStatus, type ToolStatus } from './toolStatus'

export interface LiveText {
  kind: 'text'
  text: string
}

export interface LiveTool {
  kind: 'tool'
  id: string
  name: string
  status: Exclude<ToolStatus, 'waiting'>
  preview?: string
  /** The task this call waits for. */
  taskId?: number
}

export type LiveItem = LiveText | LiveTool

export interface CompletedTurn {
  turn: number
  items: LiveItem[]
}

export interface RunFailure {
  kind?: string
  message?: string
}

export type ApprovalOutcome = 'approved' | 'rejected' | 'expired'

/** The approval a run stopped for: the card to show while `outcome` is null, a one-line result once it is decided. */
export interface RunApproval {
  planId: string
  toolCallId: string
  expiresAt: string
  confirmation: PlanConfirmation
  outcome: ApprovalOutcome | 'stopped' | null
}

/** The result of a tool call saved in an earlier turn, which arrives after its turn was saved (the apply that waited for an approval). */
export interface ToolOverride {
  /** `waiting`: the call is paused for a person's approval. */
  status: Exclude<ToolStatus, 'stopped'>
  preview?: string
}

export interface ToolTiming {
  startedAt: number
  finishedAt?: number
}

/**
 * What the stream of one run has shown so far. `pending` is the turn the model is still working on: the server saves a turn's
 * messages only when the turn completes, so it is the only part that is not in the saved conversation. `completed` turns stay
 * visible until the conversation has been read again with them in it (`markPersisted`), so nothing blinks out in between.
 */
export interface RunStreamState {
  /** The seq of the last event applied: an event at or below it is never applied again, so a reconnect cannot duplicate anything. */
  lastSeq: number
  pending: LiveItem[]
  completed: CompletedTurn[]
  /** False when the saved conversation already holds the completed turns (a run joined from its first event), so they are dropped instead of kept. */
  retainCompleted: boolean
  failure: RunFailure | null
  /** The final status once `run.finished` came, such as `Completed`, `Failed` or `Cancelled`. */
  finishedStatus: string | null
  /** Most recent approval in this run (kept in sync with `approvals`). */
  approval: RunApproval | null
  /** Every approval requested during this run, in chronological order. */
  approvals: RunApproval[]
  toolOverrides: Record<string, ToolOverride>
  /** Wall-clock timings for live tools so the UI can show durations during and after slow runs. */
  toolTimings: Record<string, ToolTiming>
  runStartedAt: number | null
  /** The model call failed and is waited on to be tried again; gone with the next event. */
  retry: ModelRetry | null
}

export function initialStreamState(retainCompleted: boolean, lastSeq = 0): RunStreamState {
  return {
    lastSeq,
    pending: [],
    completed: [],
    retainCompleted,
    failure: null,
    finishedStatus: null,
    approval: null,
    approvals: [],
    toolOverrides: {},
    toolTimings: {},
    runStartedAt: null,
    retry: null,
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')

function eventTimestamp(event: RunEvent): number {
  if (event.createdDate) {
    const parsed = Date.parse(event.createdDate)

    if (Number.isFinite(parsed)) return parsed
  }

  return Date.now()
}

function appendText(items: LiveItem[], delta: string): LiveItem[] {
  const last = items[items.length - 1]

  if (last?.kind === 'text') return [...items.slice(0, -1), { kind: 'text', text: last.text + delta }]

  return [...items, { kind: 'text', text: delta }]
}

function upsertTool(items: LiveItem[], id: string, change: Partial<LiveTool>): LiveItem[] {
  const index = items.findIndex((item) => item.kind === 'tool' && item.id === id)

  if (index === -1) return [...items, { kind: 'tool', id, name: '', status: 'running', ...change }]

  return items.map((item, at) => (at === index ? { ...item, ...change } as LiveTool : item))
}

function isKnown(state: RunStreamState, id: string) {
  return state.pending.some((item) => item.kind === 'tool' && item.id === id)
}

function approvalOutcomeForTool(state: RunStreamState, toolCallId: string) {
  for (let index = state.approvals.length - 1; index >= 0; index -= 1) {
    if (state.approvals[index].toolCallId === toolCallId) return state.approvals[index].outcome
  }

  return null
}

function applyToPending(state: RunStreamState, event: RunEvent): RunStreamState {
  const { payload } = event

  switch (event.kind) {
    case RUN_EVENT.started:
      return { ...state, runStartedAt: state.runStartedAt ?? eventTimestamp(event) }
    case RUN_EVENT.textDelta:
      return { ...state, runStartedAt: state.runStartedAt ?? eventTimestamp(event), pending: appendText(state.pending, text(payload.text)) }
    case RUN_EVENT.toolStarted: {
      const id = text(payload.id)
      const startedAt = eventTimestamp(event)
      const existing = state.toolTimings[id]

      return {
        ...state,
        runStartedAt: state.runStartedAt ?? startedAt,
        pending: upsertTool(state.pending, id, { name: text(payload.name), status: 'running', ...(typeof payload.taskId === 'number' ? { taskId: payload.taskId } : {}) }),
        toolTimings: existing ? state.toolTimings : { ...state.toolTimings, [id]: { startedAt } },
      }
    }
    case RUN_EVENT.toolFinished: {
      const id = text(payload.id)
      const name = text(payload.name)
      const preview = text(payload.preview)
      const status = inferToolStatus(name, Boolean(payload.isError), preview, approvalOutcomeForTool(state, id))
      const finishedAt = eventTimestamp(event)
      const existing = state.toolTimings[id]
      const toolTimings = existing
        ? { ...state.toolTimings, [id]: { ...existing, finishedAt } }
        : state.toolTimings

      if (!isKnown(state, id)) {
        return { ...state, toolTimings, toolOverrides: { ...state.toolOverrides, [id]: { status, preview } } }
      }

      return { ...state, toolTimings, pending: upsertTool(state.pending, id, { name, status, preview }) }
    }
    default:
      return state
  }
}

/** A tool still running when the run ended will never report: it shows as stopped, not as running forever. */
function stopRunningTools(items: LiveItem[]): LiveItem[] {
  return items.map((item) => (item.kind === 'tool' && item.status === 'running' ? { ...item, status: 'stopped' as const } : item))
}

function completeTurn(state: RunStreamState, event: RunEvent): RunStreamState {
  const turn = Number(event.payload.turn)
  const completed = state.retainCompleted ? [...state.completed, { turn, items: state.pending }] : state.completed

  return { ...state, pending: [], completed }
}

function withSyncedApprovals(state: RunStreamState, approvals: RunApproval[]): RunStreamState {
  return { ...state, approvals, approval: approvals[approvals.length - 1] ?? null }
}

function requestApproval(state: RunStreamState, event: RunEvent): RunStreamState {
  const { payload } = event
  const planId = text(payload.planId)

  if (state.approvals.some((item) => item.planId === planId)) return state

  const toolCallId = text(payload.toolCallId)
  const approval: RunApproval = { planId, toolCallId, expiresAt: text(payload.expiresAt), confirmation: payload.confirmation as PlanConfirmation, outcome: null }

  return {
    ...withSyncedApprovals(state, [...state.approvals, approval]),
    toolOverrides: { ...state.toolOverrides, [toolCallId]: { status: 'waiting' } },
  }
}

/** Idempotent: the server may send the same decision twice after a retry, and a decision already shown is never changed. */
function decideApproval(state: RunStreamState, outcome: unknown, planId: string): RunStreamState {
  if (outcome !== 'approved' && outcome !== 'rejected' && outcome !== 'expired') return state

  const decidedOutcome: ApprovalOutcome = outcome
  const target = state.approvals.find((item) => item.planId === planId)

  if (!target || target.outcome) return state

  const approvals = state.approvals.map((item) => (item.planId === planId ? { ...item, outcome: decidedOutcome } : item))
  const next = withSyncedApprovals(state, approvals)

  // If the user rejected or the plan expired, update the tool row status right away too.
  if (decidedOutcome === 'rejected' || decidedOutcome === 'expired') {
    const toolStatus = decidedOutcome
    const toolId = target.toolCallId
    const override = next.toolOverrides[toolId]

    return {
      ...next,
      pending: next.pending.map((item) => (item.kind === 'tool' && item.id === toolId ? { ...item, status: toolStatus } : item)),
      toolOverrides: override ? { ...next.toolOverrides, [toolId]: { ...override, status: toolStatus } } : next.toolOverrides,
    }
  }

  return next
}

/** The person decided on the card itself: shown at once, and the stream's own decision that follows changes nothing. */
export function decideLocally(state: RunStreamState, planId: string, outcome: ApprovalOutcome): RunStreamState {
  return decideApproval(state, outcome, planId)
}

/** Waiting for a decision when the run ended means the run was stopped, and with it the approval. */
function endApproval(state: RunStreamState): RunStreamState {
  if (!state.approvals.some((item) => item.outcome == null)) return state

  const approvals = state.approvals.map((item) => (item.outcome == null ? { ...item, outcome: 'stopped' as const } : item))

  return withSyncedApprovals(state, approvals)
}

/**
 * Applies one event. `run.resumed` means another worker took the run over and starts its unfinished turn again from the saved
 * conversation, so what this turn showed so far is dropped; turns already completed are saved and stay.
 */
export function applyRunEvent(state: RunStreamState, event: RunEvent): RunStreamState {
  if (event.seq <= state.lastSeq) return state
  if (event.kind === RUN_EVENT.modelRetrying) return { ...state, lastSeq: event.seq, retry: retryOf(event) }

  const applied = applyKnownEvent(state, event)

  // `run.resumed` comes at once with a retry, while the wait is still going: it does not end the wait.
  return applied.retry && event.kind !== RUN_EVENT.resumed ? { ...applied, retry: null } : applied
}

function retryOf(event: RunEvent): ModelRetry {
  const { payload } = event

  const maxAttempts = Number(payload.maxAttempts)

  return { attempt: Number(payload.attempt) || 1, ...(maxAttempts > 0 ? { maxAttempts } : {}), waitSeconds: Number(payload.waitSeconds) || 0, reason: text(payload.reason), at: Date.now() }
}

function applyKnownEvent(state: RunStreamState, event: RunEvent): RunStreamState {
  const next = { ...state, lastSeq: event.seq }

  switch (event.kind) {
    case RUN_EVENT.resumed:
      return { ...next, pending: [], failure: null }
    case RUN_EVENT.turnCompleted:
      return completeTurn(next, event)
    case RUN_EVENT.failed:
      return { ...next, pending: stopRunningTools(next.pending), failure: { kind: text(event.payload.kind) || undefined, message: text(event.payload.message) || undefined } }
    case RUN_EVENT.approvalRequested:
      return requestApproval(next, event)
    case RUN_EVENT.approvalDecided:
      return decideApproval(next, event.payload.outcome, text(event.payload.planId))
    case RUN_EVENT.finished:
      return { ...endApproval(next), pending: stopRunningTools(next.pending), finishedStatus: text(event.payload.status) || 'Completed' }
    default:
      return applyToPending(next, event)
  }
}

/** The conversation was read again and holds every turn up to `turn`: their live copies are dropped. */
export function markPersisted(state: RunStreamState, turn: number): RunStreamState {
  return { ...state, completed: state.completed.filter((item) => item.turn > turn) }
}

export function liveItems(state: RunStreamState): LiveItem[] {
  return [...state.completed.flatMap((item) => item.items), ...state.pending]
}

/**
 * The run is over and the saved conversation holds everything saved: the live copies of saved turns go and a failure stays to be read.
 * A stopped run's unfinished turn was never saved, so what it had shown stays, or the person would see their stopped answer vanish.
 */
export function settleRun(state: RunStreamState): RunStreamState {
  return { ...state, pending: state.finishedStatus === 'Cancelled' ? state.pending : [], completed: [], toolOverrides: {} }
}

/** A decision is awaited: the run is paused until the person decides on the card. */
export function isAwaitingApproval(state: RunStreamState): boolean {
  return state.approvals.some((item) => item.outcome == null)
}
