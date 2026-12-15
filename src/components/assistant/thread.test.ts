import { describe, expect, it } from 'vitest'
import { buildThread, toolLabel, withApproval, type ThreadEntry } from './thread'
import type { RunApproval } from './streamReducer'

describe('toolLabel', () => {
  it.each([
    ['squid_list_environments', 'List environments'],
    ['get_project', 'Get project'],
    ['squid_', 'Tool'],
    ['', 'Tool'],
  ])('labels %s', (name, label) => {
    expect(toolLabel(name)).toBe(label)
  })
})

const APPROVAL: RunApproval = { planId: 'p1', toolCallId: 'call-1', expiresAt: '', confirmation: { planId: 'p1', risk: 3, expiresAt: '', operations: [] }, outcome: null }
const message = (seq: number, role: string, extra: object = {}) => ({ seq, role, text: '', isError: false, createdDate: '', ...extra })

describe('withApproval', () => {
  it('putsTheApprovalRightAfterTheCallThatWaited_NotAtTheEndOfLaterText', () => {
    const entries = buildThread([
      message(1, 'user', { text: 'deploy' }),
      message(2, 'assistant', { toolCalls: [{ id: 'call-1', name: 'apply' }] }),
      message(3, 'tool', { toolCallId: 'call-1', text: 'waiting' }),
      message(4, 'assistant', { text: 'later text' }),
    ])

    expect(withApproval(entries, APPROVAL).map((entry: ThreadEntry) => entry.kind)).toEqual(['user', 'tool', 'approval', 'assistant'])
  })

  it('goesAtTheEndWhenItsCallIsNotShown_AndNowhereWhenThereIsNone', () => {
    expect(withApproval([{ key: 'u', kind: 'user', text: 'hi' }], APPROVAL).map((entry) => entry.kind)).toEqual(['user', 'approval'])
    expect(withApproval([{ key: 'u', kind: 'user', text: 'hi' }], null)).toHaveLength(1)
  })

  it('showsTheLateResultOnTheToolRowOfASavedTurn', () => {
    const entries = buildThread([message(2, 'assistant', { toolCalls: [{ id: 'call-1', name: 'apply' }] }), message(3, 'tool', { toolCallId: 'call-1', text: 'waiting' })], { 'call-1': { status: 'ok', preview: 'Deployed' } })

    expect(entries[0]).toMatchObject({ kind: 'tool', status: 'ok', preview: 'Deployed' })
  })
})
