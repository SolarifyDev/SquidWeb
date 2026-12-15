import type { AssistantMessage } from 'pages/apis/assistantConversation'
import type { LiveItem, RunApproval, ToolOverride } from './streamReducer'

export interface UserEntry {
  key: string
  kind: 'user'
  text: string
}

export interface AssistantEntry {
  key: string
  kind: 'assistant'
  text: string
}

export interface ToolEntry {
  key: string
  callId?: string
  kind: 'tool'
  name: string
  status: 'running' | 'waiting' | 'ok' | 'error' | 'stopped'
  preview?: string
  argumentsJson?: string
}

/** The approval the run stopped for: a card while it waits, a line once decided. */
export interface ApprovalEntry {
  key: string
  kind: 'approval'
  approval: RunApproval
  /** The run has ended: an approved plan is no longer "deploying". */
  finished: boolean
}

export type ThreadEntry = UserEntry | AssistantEntry | ToolEntry | ApprovalEntry

/** The saved messages as rows: a tool's result message is folded into the row of the call it answers. */
export function buildThread(messages: AssistantMessage[], overrides: Record<string, ToolOverride> = {}): ThreadEntry[] {
  const entries: ThreadEntry[] = []
  const toolRows = new Map<string, ToolEntry>()

  for (const message of messages) {
    const key = `m${message.seq}`

    if (message.role === 'user') entries.push({ key, kind: 'user', text: message.text ?? '' })

    if (message.role === 'assistant') {
      if (message.text) entries.push({ key, kind: 'assistant', text: message.text })

      for (const call of message.toolCalls ?? []) {
        const row: ToolEntry = { key: `${key}-${call.id}`, callId: call.id, kind: 'tool', name: call.name, status: 'ok', argumentsJson: call.argumentsJson ?? undefined }
        toolRows.set(call.id, row)
        entries.push(row)
      }
    }

    const answered = message.role === 'tool' && message.toolCallId ? toolRows.get(message.toolCallId) : undefined

    if (answered) {
      answered.status = message.isError ? 'error' : 'ok'
      answered.preview = message.text ?? undefined
    }
  }

  return entries.map((entry) => (entry.kind === 'tool' && entry.callId && overrides[entry.callId] ? { ...entry, ...overrides[entry.callId] } : entry))
}

export function liveThread(items: LiveItem[], overrides: Record<string, ToolOverride> = {}): ThreadEntry[] {
  return items.map((item, index) => (
    item.kind === 'text'
      ? { key: `live-${index}`, kind: 'assistant', text: item.text } as AssistantEntry
      : { key: `live-${index}-${item.id}`, callId: item.id, kind: 'tool', name: item.name, ...{ status: item.status, preview: item.preview }, ...overrides[item.id] } as ToolEntry
  ))
}

/** A readable label for a tool's wire name: `squid_list_environments` becomes `List environments`. */
export function toolLabel(name: string): string {
  const words = name.replace(/^squid_/, '').replace(/[_-]+/g, ' ').trim()

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Tool'
}

/** Puts the approval right after the call that waited for it, so the card sits where the conversation stopped; at the end when that call is not shown. */
export function withApproval(entries: ThreadEntry[], approval: RunApproval | null, finished = false): ThreadEntry[] {
  if (!approval) return entries

  const entry: ApprovalEntry = { key: `approval-${approval.planId}`, kind: 'approval', approval, finished }
  const at = entries.findIndex((item) => item.kind === 'tool' && item.callId === approval.toolCallId)

  return at === -1 ? [...entries, entry] : [...entries.slice(0, at + 1), entry, ...entries.slice(at + 1)]
}
