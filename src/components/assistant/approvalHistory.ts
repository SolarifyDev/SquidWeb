import type { RunApproval } from './streamReducer'

const PREFIX = 'squid:assistant:approvals:v1:'
const INDEX_KEY = `${PREFIX}index`
const END_STATUS_PREFIX = 'squid:assistant:endStatus:v1:'
const END_STATUS_INDEX_KEY = `${END_STATUS_PREFIX}index`
const MAX_STORED = 20
export const MAX_STORED_CONVERSATIONS = 25

export interface StoredRunEndStatus {
  kind: 'stopped' | 'failed'
  errorKind?: string
  lastMessageSeq: number
}

function keyOf(spaceId: number, conversationId: string) {
  return `${PREFIX}${spaceId}:${conversationId}`
}

function endStatusKeyOf(spaceId: number, conversationId: string) {
  return `${END_STATUS_PREFIX}${spaceId}:${conversationId}`
}

function readIndex(indexKey: string): string[] {
  try {
    const raw = window.sessionStorage.getItem(indexKey)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

function recordKeyInIndex(indexKey: string, entryKey: string) {
  const existing = readIndex(indexKey).filter((k) => k !== entryKey)
  existing.push(entryKey)

  while (existing.length > MAX_STORED_CONVERSATIONS) {
    const evicted = existing.shift()
    if (evicted) window.sessionStorage.removeItem(evicted)
  }

  window.sessionStorage.setItem(indexKey, JSON.stringify(existing))
}

function removeKeyFromIndex(indexKey: string, entryKey: string) {
  const next = readIndex(indexKey).filter((k) => k !== entryKey)
  window.sessionStorage.setItem(indexKey, JSON.stringify(next))
}

function sameApproval(a: RunApproval, b: RunApproval): boolean {
  return (
    a.planId === b.planId &&
    a.toolCallId === b.toolCallId &&
    a.outcome === b.outcome &&
    a.expiresAt === b.expiresAt &&
    a.confirmation === b.confirmation
  )
}

function sameApprovalContent(a: RunApproval, b: RunApproval): boolean {
  if (sameApproval(a, b)) return true
  if (a.planId !== b.planId || a.toolCallId !== b.toolCallId || a.outcome !== b.outcome || a.expiresAt !== b.expiresAt) return false

  try {
    return JSON.stringify(a.confirmation) === JSON.stringify(b.confirmation)
  } catch {
    return false
  }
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

/**
 * Merges approval records by planId while preserving chronological order.
 * Incoming entries from the live run take precedence over cached ones.
 * Short-circuits and returns `existing` by reference when nothing changed.
 */
export function mergeApprovals(existing: RunApproval[], incoming: RunApproval[]): RunApproval[] {
  if (incoming.length === 0) return existing
  if (existing.length === 0) return incoming.length > MAX_STORED ? incoming.slice(-MAX_STORED) : incoming

  const byId = new Map<string, RunApproval>()
  const order: string[] = []

  const push = (item: RunApproval, preferIncoming: boolean) => {
    const previous = byId.get(item.planId)

    if (!previous) {
      order.push(item.planId)
      byId.set(item.planId, item)
      return
    }

    const nextOutcome = preferIncoming ? item.outcome : (previous.outcome ?? item.outcome)
    const candidate: RunApproval = {
      ...previous,
      ...item,
      outcome: nextOutcome,
    }

    byId.set(item.planId, sameApprovalContent(previous, candidate) ? previous : candidate)
  }

  for (const item of existing) push(item, false)
  for (const item of incoming) push(item, true)

  const merged = order.map((id) => byId.get(id)!).slice(-MAX_STORED)

  if (merged.length === existing.length && merged.every((item, idx) => sameApprovalContent(item, existing[idx]))) {
    return existing
  }

  return merged
}

export function saveApprovalHistory(spaceId: number, conversationId: string, approvals: RunApproval[]) {
  try {
    const key = keyOf(spaceId, conversationId)

    if (approvals.length === 0) {
      window.sessionStorage.removeItem(key)
      removeKeyFromIndex(INDEX_KEY, key)
      return
    }

    window.sessionStorage.setItem(key, JSON.stringify(approvals.slice(-MAX_STORED)))
    recordKeyInIndex(INDEX_KEY, key)
  } catch {
    // Private browsing or storage quota exceeded: in-memory state still works for the session.
  }
}

export function loadRunEndStatus(spaceId: number, conversationId: string): StoredRunEndStatus | null {
  try {
    const raw = window.sessionStorage.getItem(endStatusKeyOf(spaceId, conversationId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredRunEndStatus> | null

    if (!parsed || (parsed.kind !== 'stopped' && parsed.kind !== 'failed') || typeof parsed.lastMessageSeq !== 'number') {
      return null
    }

    return { kind: parsed.kind, errorKind: typeof parsed.errorKind === 'string' ? parsed.errorKind : undefined, lastMessageSeq: parsed.lastMessageSeq }
  } catch {
    return null
  }
}

export function saveRunEndStatus(spaceId: number, conversationId: string, status: StoredRunEndStatus) {
  try {
    const key = endStatusKeyOf(spaceId, conversationId)
    window.sessionStorage.setItem(key, JSON.stringify(status))
    recordKeyInIndex(END_STATUS_INDEX_KEY, key)
  } catch {
    // Ignore storage errors in private mode.
  }
}

export function clearRunEndStatus(spaceId: number, conversationId: string) {
  try {
    const key = endStatusKeyOf(spaceId, conversationId)
    window.sessionStorage.removeItem(key)
    removeKeyFromIndex(END_STATUS_INDEX_KEY, key)
  } catch {
    // Ignore storage errors in private mode.
  }
}
