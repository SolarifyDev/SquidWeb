import type { AssistantMessage } from 'pages/apis/assistantConversation'
import type { LiveItem, RunApproval, ToolOverride, ToolTiming } from './streamReducer'
import { inferToolStatus, parseLeadingJson, type ToolStatus } from './toolStatus'

export { inferToolStatus, parseLeadingJson, type ToolStatus }

export interface UserEntry {
  key: string
  kind: 'user'
  text: string
  createdDate?: string
}

export interface AssistantEntry {
  key: string
  kind: 'assistant'
  text: string
  createdDate?: string
}

export interface ToolEntry {
  key: string
  callId?: string
  kind: 'tool'
  name: string
  status: ToolStatus
  preview?: string
  argumentsJson?: string
  startedAt?: number
  finishedAt?: number
  /** The task this call waits for: its progress is shown live below the call. */
  taskId?: number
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

    if (message.role === 'user') entries.push({ key, kind: 'user', text: message.text ?? '', createdDate: message.createdDate || undefined })

    if (message.role === 'assistant') {
      if (message.text) entries.push({ key, kind: 'assistant', text: message.text, createdDate: message.createdDate || undefined })

      for (const call of message.toolCalls ?? []) {
        const row: ToolEntry = { key: `${key}-${call.id}`, callId: call.id, kind: 'tool', name: call.name, status: 'ok', argumentsJson: call.argumentsJson ?? undefined, taskId: waitedTaskId(call.name, call.argumentsJson) }
        toolRows.set(call.id, row)
        entries.push(row)
      }
    }

    const answered = message.role === 'tool' && message.toolCallId ? toolRows.get(message.toolCallId) : undefined

    if (answered) {
      answered.status = inferToolStatus(answered.name, message.isError, message.text)
      answered.preview = message.text ?? undefined
    }
  }

  return entries.map((entry) => (entry.kind === 'tool' && entry.callId && overrides[entry.callId] ? { ...entry, ...overrides[entry.callId] } : entry))
}

export function liveThread(items: LiveItem[], overrides: Record<string, ToolOverride> = {}, timings: Record<string, ToolTiming> = {}): ThreadEntry[] {
  return items.map((item, index) => (
    item.kind === 'text'
      ? { key: `live-${index}`, kind: 'assistant', text: item.text } as AssistantEntry
      : {
          key: `live-${index}-${item.id}`,
          callId: item.id,
          kind: 'tool',
          name: item.name,
          ...(timings[item.id] ?? {}),
          ...{ status: item.status, preview: item.preview, taskId: item.taskId },
          ...overrides[item.id],
        } as ToolEntry
  ))
}

function waitedTaskId(name: string, argumentsJson?: string | null): number | undefined {
  const taskId = name === 'squid_wait_task' ? parseLeadingJson(argumentsJson)?.taskId : undefined

  return typeof taskId === 'number' ? taskId : undefined
}

/** A readable label for a tool's wire name: `squid_list_environments` becomes `List environments`. */
export function toolLabel(name: string): string {
  const words = name.replace(/^squid_/, '').replace(/[_-]+/g, ' ').trim()

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Tool'
}

function humanizeOperationId(operationId: string): string {
  const afterUnderscore = operationId.includes('_') ? operationId.slice(operationId.indexOf('_') + 1) : operationId
  const words = afterUnderscore.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : operationId
}

/** Extracts a concise human-readable subtitle from known Squid tool arguments, e.g. `List releases` or `Task #42`. */
export function toolSubtitle(name: string, argumentsJson?: string | null): string | null {
  if (!argumentsJson) return null

  const args = parseLeadingJson(argumentsJson)

  if (!args) return null

  if (name === 'squid_call_read' && typeof args.operationId === 'string' && args.operationId.trim()) {
    return humanizeOperationId(args.operationId.trim())
  }

  if (name === 'squid_plan_deploy' && typeof args.name === 'string' && args.name.trim()) {
    return args.name.trim()
  }

  if (name === 'squid_apply_plan' && Array.isArray(args.operations)) {
    const first = args.operations[0] as { body?: { name?: unknown }; operationId?: unknown } | undefined

    if (typeof first?.body?.name === 'string' && first.body.name.trim()) return first.body.name.trim()
    if (typeof first?.operationId === 'string' && first.operationId.trim()) return humanizeOperationId(first.operationId.trim())
  }

  if (name === 'squid_wait_task' && (typeof args.taskId === 'number' || typeof args.taskId === 'string')) {
    return `Task #${args.taskId}`
  }

  if (name === 'squid_search_operations' && typeof args.query === 'string' && args.query.trim()) {
    return args.query.trim()
  }

  return null
}

function historicalApprovalFromTool(entry: ToolEntry): RunApproval | null {
  if (entry.name !== 'squid_apply_plan' || !entry.callId) return null

  const parsed = parseLeadingJson(entry.preview)
  const planId = typeof parsed?.planId === 'string' ? parsed.planId : `hist-${entry.callId}`
  const summary = toolSubtitle(entry.name, entry.argumentsJson) ?? 'Deployment plan'

  if (entry.status === 'rejected') {
    return {
      planId,
      toolCallId: entry.callId,
      expiresAt: '',
      confirmation: { planId, risk: 'High', expiresAt: '', operations: [{ ref: 'op', operationId: 'Deployment_CreateDeployment', summary }] },
      outcome: 'rejected',
    }
  }

  if (entry.status === 'expired') {
    return {
      planId,
      toolCallId: entry.callId,
      expiresAt: '',
      confirmation: { planId, risk: 'High', expiresAt: '', operations: [{ ref: 'op', operationId: 'Deployment_CreateDeployment', summary }] },
      outcome: 'expired',
    }
  }

  if (entry.status === 'ok' && typeof parsed?.status === 'string' && parsed.status.toLowerCase() === 'applied') {
    return {
      planId,
      toolCallId: entry.callId,
      expiresAt: '',
      confirmation: { planId, risk: 'High', expiresAt: '', operations: [{ ref: 'op', operationId: 'Deployment_CreateDeployment', summary }] },
      outcome: 'approved',
    }
  }

  return null
}

/** Puts every approval right after the call that waited for it, preserving earlier outcomes across turns and reloads. */
export function withApprovals(
  entries: ThreadEntry[],
  approvals: RunApproval[],
  activeRunFinished = false,
  options: { includeHistoricalFallback?: boolean; activePlanIds?: ReadonlySet<string> } = {},
): ThreadEntry[] {
  const { includeHistoricalFallback = true, activePlanIds } = options
  const byToolCall = new Map<string, ApprovalEntry[]>()
  const trailing: ApprovalEntry[] = []
  const seenPlanIds = new Set<string>()
  const coveredToolCalls = new Set<string>()

  const register = (approval: RunApproval, finished: boolean) => {
    if (seenPlanIds.has(approval.planId)) return
    seenPlanIds.add(approval.planId)

    const approvalEntry: ApprovalEntry = { key: `approval-${approval.planId}`, kind: 'approval', approval, finished }

    if (approval.toolCallId && entries.some((item) => item.kind === 'tool' && item.callId === approval.toolCallId)) {
      coveredToolCalls.add(approval.toolCallId)
      const bucket = byToolCall.get(approval.toolCallId) ?? []
      bucket.push(approvalEntry)
      byToolCall.set(approval.toolCallId, bucket)
    } else {
      trailing.push(approvalEntry)
    }
  }

  for (const approval of approvals) {
    const isInActiveRun = activePlanIds ? activePlanIds.has(approval.planId) : true
    const finished = !isInActiveRun || activeRunFinished

    register(approval, finished)
  }

  if (includeHistoricalFallback) {
    for (const entry of entries) {
      if (entry.kind !== 'tool' || !entry.callId || coveredToolCalls.has(entry.callId)) continue
      const historical = historicalApprovalFromTool(entry)

      if (historical) register(historical, true)
    }
  }

  if (byToolCall.size === 0 && trailing.length === 0) return entries

  const result: ThreadEntry[] = []

  for (const entry of entries) {
    result.push(entry)
    if (entry.kind === 'tool' && entry.callId) {
      const attached = byToolCall.get(entry.callId)

      if (attached) result.push(...attached)
    }
  }

  return trailing.length > 0 ? [...result, ...trailing] : result
}

/** Puts the approval right after the call that waited for it, so the card sits where the conversation stopped; at the end when that call is not shown. */
export function withApproval(entries: ThreadEntry[], approval: RunApproval | null, finished = false): ThreadEntry[] {
  return withApprovals(entries, approval ? [approval] : [], finished, { includeHistoricalFallback: false })
}
