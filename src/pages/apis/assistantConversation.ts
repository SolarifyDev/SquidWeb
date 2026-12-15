import { apiV2, getPage, type PagedResult } from 'utils/request'

export interface AssistantConversation {
  id: string
  spaceId: number
  title: string
  createdDate: string
  updatedDate: string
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

export interface AssistantConversationDetail extends AssistantConversation {
  messages: AssistantMessage[]
  /** The run that is active in the conversation now, if any. */
  activeRun?: AssistantRun | null
}

export interface AssistantMessageSent {
  message: AssistantMessage
  run: AssistantRun
}

const BASE = '/v2/assistant-conversations'

export function listAssistantConversations(skip: number, take: number): Promise<PagedResult<AssistantConversation>> {
  return getPage<AssistantConversation>(BASE, { skip, take }, {}, { noCache: true })
}

export function createAssistantConversation(spaceId: number) {
  return apiV2.post<AssistantConversation, { spaceId: number }>(BASE, { spaceId })
}

export async function getAssistantConversation(id: string) {
  const detail = await apiV2.get<AssistantConversationDetail>(`${BASE}/${id}`, { noCache: true })

  return { ...detail, messages: detail.messages ?? [] }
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
