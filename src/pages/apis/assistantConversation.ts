import { apiV2, getPage, type PagedResult } from 'utils/request'

/** Who answers a conversation. Only `kind` is set for the built-in engine; absent on a server from before computers could be paired. */
export interface AssistantConversationEngine {
  kind: 'builtin' | 'local' | string
  runnerId?: string | null
  runnerName?: string | null
  harness?: string | null
  harnessName?: string | null
  /** Whether the computer was seen recently; null for the built-in engine. */
  online?: boolean | null
}

/** The engine a new conversation asks for. Left out, it is the built-in one. */
export interface LocalEngineRequest {
  kind: 'local'
  runnerId: string
  harness: string
}

export interface AssistantConversation {
  id: string
  spaceId: number
  title: string
  createdDate: string
  updatedDate: string
  /** Present when the server includes the status of an active run on list items. */
  activeRunStatus?: AssistantRunStatus | null
  /** Who answers the conversation; fixed when it starts. */
  engine?: AssistantConversationEngine | null
}

export interface AssistantToolCall {
  id: string
  name: string
  argumentsJson?: string | null
}

export interface AssistantMessage {
  seq: number
  /** `user`, `assistant` or `tool`. */
  role: string
  text?: string | null
  toolCalls?: AssistantToolCall[] | null
  toolCallId?: string | null
  isError: boolean
  createdDate: string
}

export type AssistantRunStatus = 'Queued' | 'Running' | 'Cancelling' | 'AwaitingApproval' | 'Completed' | 'Failed' | 'Cancelled'

export interface AssistantRun {
  id: string
  conversationId: string
  status: AssistantRunStatus
  errorKind?: string | null
  errorMessage?: string | null
  createdDate: string
}

export interface AssistantLastRun {
  id: string
  status: AssistantRunStatus
  errorKind?: string | null
  finishedDate?: string | null
}

export interface AssistantConversationDetail extends AssistantConversation {
  messages: AssistantMessage[]
  /** The run that is active in the conversation now, if any. */
  activeRun?: AssistantRun | null
  /** The most recent run in the conversation, when provided by the server (including terminal Failed or Cancelled status). */
  lastRun?: AssistantLastRun | null
}

export interface AssistantMessageSent {
  message: AssistantMessage
  run: AssistantRun
}

const BASE = '/v2/assistant-conversations'

/** What can answer on this server. */
export interface AssistantAvailability {
  /** Some engine can answer: the built-in one or a person's own computer. */
  available: boolean
  /** The built-in assistant is set up and switched on. */
  builtin: boolean
  /** An administrator allows people to run the assistant on their own computer. */
  localEngines: boolean
  /** False for a server from before computers could be paired: it has no such thing, and `localEngines` says nothing. */
  supportsLocal: boolean
}

/** Whether this server has the assistant on at all. Older servers do not know the route and answer 404. */
export async function getAssistantAvailability(): Promise<AssistantAvailability> {
  const result = await apiV2.get<{ available?: boolean; builtin?: boolean; localEngines?: boolean }>(`${BASE}/availability`, { noCache: true })
  const supportsLocal = typeof result?.localEngines === 'boolean'
  // `available` means the built-in assistant can answer; a person's own computer is the other way in.
  const builtinOnly = result?.available === true
  const available = builtinOnly || result?.localEngines === true

  // A server from before computers could be paired sends `available` only, and there it means the built-in assistant.
  return { available, builtin: typeof result?.builtin === 'boolean' ? result.builtin : builtinOnly, localEngines: result?.localEngines === true, supportsLocal }
}

export function listAssistantConversations(skip: number, take: number): Promise<PagedResult<AssistantConversation>> {
  return getPage<AssistantConversation>(BASE, { skip, take }, {}, { noCache: true })
}

/** Starts a conversation. The built-in engine is the default, so only a computer is named, and a server from before them never sees the field. */
export function createAssistantConversation(spaceId: number, engine?: LocalEngineRequest) {
  return apiV2.post<AssistantConversation, { spaceId: number; engine?: LocalEngineRequest }>(BASE, engine ? { spaceId, engine } : { spaceId })
}

export async function getAssistantConversation(id: string) {
  const detail = await apiV2.get<AssistantConversationDetail>(`${BASE}/${id}`, { noCache: true })

  return { ...detail, messages: detail.messages ?? [] }
}

/** Deletes a conversation with its messages and runs. 404 means it is already gone; 409 `AssistantRunActive` means a run is still active. */
export function deleteAssistantConversation(id: string) {
  return apiV2.delete<void>(`${BASE}/${id}`)
}

export function sendAssistantMessage(conversationId: string, text: string) {
  return apiV2.post<AssistantMessageSent, { conversationId: string; text: string }>(`${BASE}/${conversationId}/messages`, { conversationId, text })
}

export function cancelAssistantRun(conversationId: string, runId: string) {
  return apiV2.post<AssistantRun, { conversationId: string; runId: string }>(`${BASE}/${conversationId}/runs/${runId}/cancel`, { conversationId, runId })
}

export function getAssistantRun(conversationId: string, runId: string) {
  return apiV2.get<AssistantRun>(`${BASE}/${conversationId}/runs/${runId}`, { noCache: true })
}

/** The URL of a run's event stream, from the first event after `after`. */
export function assistantEventsPath(conversationId: string, runId: string, after: number) {
  return `${BASE}/${conversationId}/runs/${runId}/events?after=${after}`
}
