/** The kinds of event a run writes, as the server names them (they are on the wire). */
export const RUN_EVENT = {
  started: 'run.started',
  resumed: 'run.resumed',
  textDelta: 'text.delta',
  toolStarted: 'tool.started',
  toolFinished: 'tool.finished',
  turnCompleted: 'turn.completed',
  approvalRequested: 'approval.requested',
  approvalDecided: 'approval.decided',
  modelRetrying: 'model.retrying',
  failed: 'run.failed',
  finished: 'run.finished',
} as const

/** One event of a run's stream, as the server sends it in an SSE `data:` line. */
export interface RunEvent {
  seq: number
  kind: string
  payload: Record<string, unknown>
  createdDate?: string
}

/** Reads an SSE `data` line into an event; anything that is not an event with a numeric `seq` and a `kind` is not one. */
export function parseRunEvent(data: string, eventName?: string): RunEvent | null {
  try {
    const raw = JSON.parse(data) as Partial<RunEvent> | null
    const kind = typeof raw?.kind === 'string' ? raw.kind : eventName

    if (!raw || typeof raw.seq !== 'number' || !kind) return null

    return { seq: raw.seq, kind, payload: raw.payload && typeof raw.payload === 'object' ? raw.payload : {}, createdDate: raw.createdDate }
  } catch {
    return null
  }
}
