import type { PlanConfirmation } from 'pages/apis/planApproval'
import { RUN_EVENT, type RunEvent } from './runEvents'

export interface LiveText {
  kind: 'text'
  text: string
}

export interface LiveTool {
  kind: 'tool'
  id: string
  name: string
  status: 'running' | 'ok' | 'error' | 'stopped'
  preview?: string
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
  status: 'running' | 'waiting' | 'ok' | 'error'
  preview?: string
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
  approval: RunApproval | null
  toolOverrides: Record<string, ToolOverride>
}

export function initialStreamState(retainCompleted: boolean, lastSeq = 0): RunStreamState {
  return { lastSeq, pending: [], completed: [], retainCompleted, failure: null, finishedStatus: null, approval: null, toolOverrides: {} }
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')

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

function applyToPending(state: RunStreamState, event: RunEvent): RunStreamState {
  const { payload } = event

  switch (event.kind) {
    case RUN_EVENT.textDelta:
      return { ...state, pending: appendText(state.pending, text(payload.text)) }
    case RUN_EVENT.toolStarted:
      return { ...state, pending: upsertTool(state.pending, text(payload.id), { name: text(payload.name), status: 'running' }) }
    case RUN_EVENT.toolFinished:
      if (!isKnown(state, text(payload.id))) return { ...state, toolOverrides: { ...state.toolOverrides, [text(payload.id)]: { status: payload.isError ? 'error' : 'ok', preview: text(payload.preview) } } }

      return { ...state, pending: upsertTool(state.pending, text(payload.id), { name: text(payload.name), status: payload.isError ? 'error' : 'ok', preview: text(payload.preview) }) }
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

function requestApproval(state: RunStreamState, event: RunEvent): RunStreamState {
  const { payload } = event
  const planId = text(payload.planId)

  if (state.approval?.planId === planId) return state

  const toolCallId = text(payload.toolCallId)
  const approval: RunApproval = { planId, toolCallId, expiresAt: text(payload.expiresAt), confirmation: payload.confirmation as PlanConfirmation, outcome: null }

  return { ...state, approval, toolOverrides: { ...state.toolOverrides, [toolCallId]: { status: 'waiting' } } }
}

/** Idempotent: the server may send the same decision twice after a retry, and a decision already shown is never changed. */
function decideApproval(state: RunStreamState, outcome: unknown, planId: string): RunStreamState {
  if (!state.approval || state.approval.planId !== planId || state.approval.outcome) return state
  if (outcome !== 'approved' && outcome !== 'rejected' && outcome !== 'expired') return state

  return { ...state, approval: { ...state.approval, outcome } }
}

/** The person decided on the card itself: shown at once, and the stream's own decision that follows changes nothing. */
export function decideLocally(state: RunStreamState, planId: string, outcome: ApprovalOutcome): RunStreamState {
  return decideApproval(state, outcome, planId)
}

/** Waiting for a decision when the run ended means the run was stopped, and with it the approval. */
function endApproval(state: RunStreamState): RunStreamState {
  return state.approval && !state.approval.outcome ? { ...state, approval: { ...state.approval, outcome: 'stopped' } } : state
}

/**
 * Applies one event. `run.resumed` means another worker took the run over and starts its unfinished turn again from the saved
 * conversation, so what this turn showed so far is dropped; turns already completed are saved and stay.
 */
export function applyRunEvent(state: RunStreamState, event: RunEvent): RunStreamState {
  if (event.seq <= state.lastSeq) return state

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
  return state.approval != null && state.approval.outcome == null
}
