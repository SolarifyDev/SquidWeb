import { describe, expect, it } from 'vitest'
import { buildThread, inferToolStatus, toolLabel, toolSubtitle, withApproval, withApprovals, type ApprovalEntry, type ThreadEntry } from './thread'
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

describe('toolSubtitle', () => {
  it('formatsKnownSquidToolArgumentsIntoReadableDetails', () => {
    expect(toolSubtitle('squid_call_read', '{"operationId":"Release_ListReleases","query":{"projectId":1}}')).toBe('List releases')
    expect(toolSubtitle('squid_plan_deploy', '{"releaseId":2,"environmentId":1,"name":"Deploy Web Shop 1.1.0 to Development"}')).toBe('Deploy Web Shop 1.1.0 to Development')
    expect(toolSubtitle('squid_apply_plan', '{"operations":[{"body":{"name":"Deploy Web Shop 1.1.0 to Development"}}]}')).toBe('Deploy Web Shop 1.1.0 to Development')
    expect(toolSubtitle('squid_wait_task', '{"taskId":42}')).toBe('Task #42')
    expect(toolSubtitle('squid_search_operations', '{"query":"releases"}')).toBe('releases')
    expect(toolSubtitle('squid_list_environments', '{}')).toBeNull()
    expect(toolSubtitle('squid_call_read', 'not-json')).toBeNull()
  })
})

describe('inferToolStatus', () => {
  it('marksRejectedAndExpiredApplyCallsClearlyInsteadOfOk', () => {
    expect(inferToolStatus('squid_apply_plan', false, 'The person rejected this plan, so nothing was applied.')).toBe('rejected')
    expect(inferToolStatus('squid_apply_plan', false, 'The approval expired')).toBe('expired')
    expect(inferToolStatus('squid_apply_plan', false, '{"planId":"p1","status":"Applied"}\nNext step: ...')).toBe('ok')
    expect(inferToolStatus('squid_apply_plan', false, 'Deployed', 'rejected')).toBe('rejected')
    expect(inferToolStatus('squid_apply_plan', true, 'boom')).toBe('error')
  })

  it('marksBlockedPlanPreviewsAsBlocked', () => {
    const blocked = '{"operations":[{"outcome":"Blocked","blockers":[{"code":"DeploymentBlocked"}]}],"assistantRefusals":[]}\nNext step: ...'
    const refused = '{"operations":[{"outcome":"Ready"}],"assistantRefusals":[{"code":"AssistantProtectedEnvironment"}]}'
    const ready = '{"operations":[{"outcome":"Ready"}],"assistantRefusals":[]}'

    expect(inferToolStatus('squid_plan_deploy', false, blocked)).toBe('blocked')
    expect(inferToolStatus('squid_plan_deploy', false, refused)).toBe('blocked')
    expect(inferToolStatus('squid_plan_deploy', false, ready)).toBe('ok')
  })
})

const APPROVAL: RunApproval = { planId: 'p1', toolCallId: 'call-1', expiresAt: '', confirmation: { planId: 'p1', risk: 3, expiresAt: '', operations: [] }, outcome: null }
const message = (seq: number, role: string, extra: object = {}) => ({ seq, role, text: '', isError: false, createdDate: '', ...extra })

describe('the task a saved call waited for', () => {
  it.each([
    ['squid_wait_task', '{"taskId":42,"untilDone":true}', 42],
    ['squid_get_task', '{"taskId":42}', undefined],
    ['squid_wait_task', '{"taskId":"42"}', undefined],
    ['squid_wait_task', 'not json', undefined],
    ['squid_wait_task', null, undefined],
  ])('of %s %s is %s', (name, argumentsJson, taskId) => {
    const [entry] = buildThread([message(1, 'assistant', { toolCalls: [{ id: 'c', name, argumentsJson }] })])

    expect(entry).toMatchObject({ kind: 'tool', taskId })
  })
})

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

  it('marksSavedRejectedApplyToolAsRejectedInBuiltThread', () => {
    const entries = buildThread([
      message(1, 'assistant', { toolCalls: [{ id: 'call-r', name: 'squid_apply_plan', argumentsJson: '{}' }] }),
      message(2, 'tool', { toolCallId: 'call-r', text: 'The person rejected this plan, so nothing was applied.' }),
    ])

    expect(entries[0]).toMatchObject({ kind: 'tool', status: 'rejected' })
  })
})

describe('withApprovals', () => {
  it('keepsMultipleApprovalsAnchoredToTheirOwnToolCallsAcrossTurns', () => {
    const entries = buildThread([
      message(1, 'user', { text: 'deploy 1' }),
      message(2, 'assistant', { toolCalls: [{ id: 'c1', name: 'squid_apply_plan' }] }),
      message(3, 'tool', { toolCallId: 'c1', text: '{"planId":"p1","status":"Applied"}' }),
      message(4, 'assistant', { text: 'Done 1' }),
      message(5, 'user', { text: 'deploy 2' }),
      message(6, 'assistant', { toolCalls: [{ id: 'c2', name: 'squid_apply_plan' }] }),
      message(7, 'tool', { toolCallId: 'c2', text: 'The person rejected this plan' }),
      message(8, 'assistant', { text: 'Cancelled 2' }),
    ])
    const first: RunApproval = { ...APPROVAL, planId: 'p1', toolCallId: 'c1', outcome: 'approved' }
    const second: RunApproval = { ...APPROVAL, planId: 'p2', toolCallId: 'c2', outcome: 'rejected' }

    const result = withApprovals(entries, [first, second], true)

    expect(result.map((e) => e.kind)).toEqual(['user', 'tool', 'approval', 'assistant', 'user', 'tool', 'approval', 'assistant'])
    expect((result[2] as ApprovalEntry).approval.outcome).toBe('approved')
    expect((result[6] as ApprovalEntry).approval.outcome).toBe('rejected')
  })

  it('derivesPersistentApprovalOutcomeEntriesForHistoricalSavedApplyCallsWithoutDuplicatingTrackedOnes', () => {
    const entries = buildThread([
      message(1, 'assistant', { toolCalls: [{ id: 'c1', name: 'squid_apply_plan' }] }),
      message(2, 'tool', { toolCallId: 'c1', text: '{"planId":"p1","status":"Applied"}' }),
      message(3, 'assistant', { toolCalls: [{ id: 'c2', name: 'squid_apply_plan' }] }),
      message(4, 'tool', { toolCallId: 'c2', text: 'The person rejected this plan, so nothing was applied.' }),
    ])
    const tracked: RunApproval = { ...APPROVAL, planId: 'p1', toolCallId: 'c1', outcome: 'approved' }

    const result = withApprovals(entries, [tracked], true)
    const approvalEntries = result.filter((e): e is ApprovalEntry => e.kind === 'approval')

    expect(approvalEntries).toHaveLength(2)
    expect(approvalEntries[0].approval).toMatchObject({ planId: 'p1', outcome: 'approved' })
    expect(approvalEntries[1].approval).toMatchObject({ toolCallId: 'c2', outcome: 'rejected' })
  })
})
