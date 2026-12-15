import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadApprovalHistory, MAX_STORED_CONVERSATIONS, mergeApprovals, saveApprovalHistory } from './approvalHistory'
import type { RunApproval } from './streamReducer'

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()

  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null
    },
    key(index: number) {
      return [...store.keys()][index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    },
  }
}

function makeApproval(planId: string, outcome: RunApproval['outcome'] = null): RunApproval {
  return {
    planId,
    toolCallId: `call-${planId}`,
    expiresAt: '2026-12-20T10:00:00Z',
    confirmation: {
      planId,
      risk: 2,
      expiresAt: '2026-12-20T10:00:00Z',
      operations: [{ ref: 'op', operationId: 'Deployment_CreateDeployment', summary: 'Deploy release' }],
    },
    outcome,
  }
}

describe('approvalHistory', () => {
  let originalSessionStorage: PropertyDescriptor | undefined

  beforeEach(() => {
    originalSessionStorage = Object.getOwnPropertyDescriptor(window, 'sessionStorage')
    Object.defineProperty(window, 'sessionStorage', { value: createMemoryStorage(), configurable: true, writable: true })
  })

  afterEach(() => {
    if (originalSessionStorage) Object.defineProperty(window, 'sessionStorage', originalSessionStorage)
    else delete (window as { sessionStorage?: Storage }).sessionStorage
  })

  it('savesAndLoadsApprovalHistoryThroughSessionStorage', () => {
    const items = [makeApproval('p1', 'approved'), makeApproval('p2', 'rejected')]

    saveApprovalHistory(1, 'conv-1', items)

    expect(loadApprovalHistory(1, 'conv-1')).toEqual(items)
  })

  it('shortCircuitsMergeApprovalsToSameReferenceWhenNothingChanged', () => {
    const existing = [makeApproval('p1', 'approved'), makeApproval('p2', 'rejected')]
    const identicalIncoming = [makeApproval('p1', 'approved'), makeApproval('p2', 'rejected')]

    const merged = mergeApprovals(existing, identicalIncoming)

    expect(merged).toBe(existing)
  })

  it('prunesOldestConversationsWhenHistoryExceedsCap', () => {
    const total = MAX_STORED_CONVERSATIONS + 5

    for (let i = 0; i < total; i += 1) {
      saveApprovalHistory(1, `conv-${i}`, [makeApproval(`p-${i}`, 'approved')])
    }

    // Oldest 5 conversations should have been evicted.
    expect(loadApprovalHistory(1, 'conv-0')).toEqual([])
    expect(loadApprovalHistory(1, 'conv-4')).toEqual([])
    // Newest conversations remain intact.
    expect(loadApprovalHistory(1, `conv-${total - 1}`)).toHaveLength(1)
    expect(loadApprovalHistory(1, 'conv-5')).toHaveLength(1)
  })
})
