import type { RunApproval } from './streamReducer'

const PREFIX = 'squid:assistant:approvals:v1:'
const MAX_STORED = 20

function keyOf(spaceId: number, conversationId: string) {
  return `${PREFIX}${spaceId}:${conversationId}`
}

/** Reads previously recorded approvals for a conversation from sessionStorage, ignoring corrupt or unavailable storage. */
export function loadApprovalHistory(spaceId: number, conversationId: string): RunApproval[] {
  try {
    const raw = window.sessionStorage.getItem(keyOf(spaceId, conversationId))

    if (!raw) return []
    const parsed = JSON.parse(raw)

    if (!Array.isArray(parsed)) return []

    return parsed.filter((item): item is RunApproval => Boolean(item && typeof item === 'object' && typeof item.planId === 'string' && typeof item.toolCallId === 'string'))
  } catch {
    return []
  }
}

/** Merges approval records by planId while preserving chronological order. Incoming entries from the live run take precedence over cached ones. */
export function mergeApprovals(existing: RunApproval[], incoming: RunApproval[]): RunApproval[] {
  if (incoming.length === 0) return existing
  if (existing.length === 0) return incoming

  const byId = new Map<string, RunApproval>()
  const order: string[] = []

  const push = (item: RunApproval, preferIncoming: boolean) => {
    const previous = byId.get(item.planId)

    if (!previous) {
      order.push(item.planId)
      byId.set(item.planId, item)
      return
    }

    byId.set(item.planId, {
      ...previous,
      ...item,
      outcome: preferIncoming ? item.outcome : (previous.outcome ?? item.outcome),
    })
  }

  for (const item of existing) push(item, false)
  for (const item of incoming) push(item, true)

  return order.map((id) => byId.get(id)!).slice(-MAX_STORED)
}

export function saveApprovalHistory(spaceId: number, conversationId: string, approvals: RunApproval[]) {
  try {
    if (approvals.length === 0) return
    window.sessionStorage.setItem(keyOf(spaceId, conversationId), JSON.stringify(approvals.slice(-MAX_STORED)))
  } catch {
    // Private browsing or storage quota exceeded: in-memory state still works for the session.
  }
}
