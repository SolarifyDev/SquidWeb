import type { AssistantMessage } from 'pages/apis/assistantConversation'
import type { LiveItem } from './streamReducer'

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
  kind: 'tool'
  name: string
  status: 'running' | 'ok' | 'error' | 'stopped'
  preview?: string
  argumentsJson?: string
}

export type ThreadEntry = UserEntry | AssistantEntry | ToolEntry

/** The saved messages as rows: a tool's result message is folded into the row of the call it answers. */
export function buildThread(messages: AssistantMessage[]): ThreadEntry[] {
  const entries: ThreadEntry[] = []
  const toolRows = new Map<string, ToolEntry>()

  for (const message of messages) {
    const key = `m${message.seq}`

    if (message.role === 'user') entries.push({ key, kind: 'user', text: message.text ?? '' })

    if (message.role === 'assistant') {
      if (message.text) entries.push({ key, kind: 'assistant', text: message.text })

      for (const call of message.toolCalls ?? []) {
        const row: ToolEntry = { key: `${key}-${call.id}`, kind: 'tool', name: call.name, status: 'ok', argumentsJson: call.argumentsJson ?? undefined }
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

  return entries
}

export function liveThread(items: LiveItem[]): ThreadEntry[] {
  return items.map((item, index) => (
    item.kind === 'text'
      ? { key: `live-${index}`, kind: 'assistant', text: item.text } as AssistantEntry
      : { key: `live-${index}-${item.id}`, kind: 'tool', name: item.name, status: item.status, preview: item.preview } as ToolEntry
  ))
}

/** A readable label for a tool's wire name: `squid_list_environments` becomes `List environments`. */
export function toolLabel(name: string): string {
  const words = name.replace(/^squid_/, '').replace(/[_-]+/g, ' ').trim()

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Tool'
}
