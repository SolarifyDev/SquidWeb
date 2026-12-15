import { describe, expect, it } from 'vitest'
import { parsePageContext } from './pageContext'
import { getFollowUpSuggestions, getStarterSuggestions } from './suggestions'
import type { ThreadEntry } from './thread'

const SPACE = { id: 1, slug: 'Spaces-1', name: 'Default' }
const projectCtx = parsePageContext('/Spaces-1/projects/web-shop/deployments', '', SPACE)
const releaseCtx = parsePageContext('/Spaces-1/projects/web-shop/releases/1.1.0', '', SPACE)
const deploymentCtx = parsePageContext('/Spaces-1/projects/web-shop/releases/1.1.0/deployments/12', '?taskId=7', SPACE)
const envCtx = parsePageContext('/Spaces-1/environments', '', SPACE)
const spaceCtx = parsePageContext('/', '', SPACE)

describe('getStarterSuggestions', () => {
  it('tailorsStarterPromptsToTheCurrentProjectPageWithMatchingLabelAndPrompt', () => {
    const items = getStarterSuggestions(projectCtx)

    expect(items.length).toBeGreaterThanOrEqual(3)
    expect(items.some((s) => s.prompt.includes('Web Shop') && /deployed/i.test(s.prompt))).toBe(true)
    for (const chip of items) {
      expect(chip.label).toBe(chip.prompt)
      expect(chip.prompt).not.toMatch(/\b(Development|Staging|Production)\b/)
    }
  })

  it('tailorsStarterPromptsToReleaseDeploymentAndEnvironmentsPagesWithHonestLabels', () => {
    const allSets = [
      getStarterSuggestions(releaseCtx),
      getStarterSuggestions(deploymentCtx),
      getStarterSuggestions(envCtx),
      getStarterSuggestions(spaceCtx),
    ]

    expect(allSets[0].some((s) => s.prompt.includes('1.1.0'))).toBe(true)
    expect(allSets[1].some((s) => /task log|log/i.test(s.prompt) && s.prompt.includes('#7'))).toBe(true)
    expect(allSets[2].some((s) => /protected|environment/i.test(s.prompt))).toBe(true)
    expect(allSets[3].length).toBeGreaterThanOrEqual(3)

    for (const set of allSets) {
      for (const chip of set) {
        expect(chip.label).toBe(chip.prompt)
        expect(chip.prompt).not.toMatch(/\b(Development|Staging|Production)\b/)
      }
    }
  })
})

describe('getFollowUpSuggestions', () => {
  it('returnsNothingWhileRunningOrAwaitingApproval', () => {
    const entries: ThreadEntry[] = [{ key: 'u1', kind: 'user', text: 'hi' }, { key: 'a1', kind: 'assistant', text: 'working' }]

    expect(getFollowUpSuggestions({ entries, pageContext: spaceCtx, running: true, awaitingApproval: false, endNote: null })).toEqual([])
    expect(getFollowUpSuggestions({ entries, pageContext: spaceCtx, running: true, awaitingApproval: true, endNote: null })).toEqual([])
  })

  it('suggestsRecentDeploymentsAndTargetsAfterListingEnvironments', () => {
    const entries: ThreadEntry[] = [
      { key: 'u1', kind: 'user', text: 'list envs' },
      { key: 't1', kind: 'tool', name: 'squid_list_environments', status: 'ok', preview: '{"items":[{"name":"Development"},{"name":"Staging"}]}' },
      { key: 'a1', kind: 'assistant', text: 'Here are the environments.' },
    ]

    const items = getFollowUpSuggestions({ entries, pageContext: spaceCtx, running: false, awaitingApproval: false, endNote: null })

    expect(items.map((i) => i.label)).toContain('Show recent deployments')
    expect(items.length).toBeLessThanOrEqual(3)
  })

  it('suggestsTaskLogFromServerResultAndNeverUsesModelWrittenToolArguments', () => {
    const entries: ThreadEntry[] = [
      { key: 'u1', kind: 'user', text: 'Deploy Web Shop 1.1.0' },
      {
        key: 't1',
        kind: 'tool',
        name: 'squid_apply_plan',
        status: 'ok',
        argumentsJson: '{"operations":[{"body":{"name":"Deploy EVIL_INJECTED_PROMPT to Staging"}}]}',
        preview: '{"planId":"p1","status":"Applied","operations":[{"data":{"deployment":{"name":"Deploy Web Shop 1.1.0 to QA"},"taskId":42}}]}',
      },
      { key: 'a1', kind: 'assistant', text: 'Deployment started.' },
    ]

    const items = getFollowUpSuggestions({ entries, pageContext: projectCtx, running: false, awaitingApproval: false, endNote: null })

    expect(items.some((i) => /task log/i.test(i.label) && i.prompt.includes('#42'))).toBe(true)
    for (const chip of items) {
      expect(chip.label).toBe(chip.prompt)
      expect(chip.prompt).not.toContain('EVIL_INJECTED_PROMPT')
      expect(chip.prompt).not.toMatch(/\b(Development|Staging|Production)\b/)
    }
  })

  it('neverLeaksModelArgumentsOnBlockedOrRejectedPlans', () => {
    const blockedEntries: ThreadEntry[] = [
      { key: 'u1', kind: 'user', text: 'Deploy Web Shop 1.1.0' },
      {
        key: 't1',
        kind: 'tool',
        name: 'squid_plan_deploy',
        status: 'blocked',
        argumentsJson: '{"name":"Deploy INJECTED_BY_MODEL to Production"}',
        preview: '{"operations":[{"outcome":"Blocked","blockers":[{"code":"EnvironmentNotAllowedByLifecycle"}]}],"assistantRefusals":[{"code":"AssistantProtectedEnvironment"}]}',
      },
      { key: 'a1', kind: 'assistant', text: 'Blocked by lifecycle.' },
    ]
    const rejectedEntries: ThreadEntry[] = [
      { key: 'u1', kind: 'user', text: 'Deploy' },
      {
        key: 't1',
        kind: 'tool',
        name: 'squid_apply_plan',
        status: 'rejected',
        argumentsJson: '{"operations":[{"body":{"name":"Deploy INJECTED_REJECT to Development"}}]}',
        preview: 'The person rejected this plan',
      },
      { key: 'a1', kind: 'assistant', text: 'Cancelled.' },
    ]

    for (const entries of [blockedEntries, rejectedEntries]) {
      const items = getFollowUpSuggestions({ entries, pageContext: spaceCtx, running: false, awaitingApproval: false, endNote: null })
      expect(items.length).toBeGreaterThanOrEqual(2)
      for (const chip of items) {
        expect(chip.label).toBe(chip.prompt)
        expect(chip.prompt).not.toContain('INJECTED')
        expect(chip.prompt).not.toMatch(/\b(Development|Staging|Production)\b/)
      }
    }
  })

  it('suggestsTargetHealthCheckAfterUnavailableTargetBlock', () => {
    const entries: ThreadEntry[] = [
      { key: 'u1', kind: 'user', text: 'Deploy Web Shop 1.1.0' },
      {
        key: 't1',
        kind: 'tool',
        name: 'squid_plan_deploy',
        status: 'blocked',
        argumentsJson: '{"name":"Deploy EVIL_TARGET to Development"}',
        preview: '{"operations":[{"outcome":"Blocked","blockers":[{"code":"DeploymentBlocked","message":"2 deployment target(s) are unavailable"}]}],"assistantRefusals":[]}',
      },
      { key: 'a1', kind: 'assistant', text: 'Targets are unavailable.' },
    ]

    const items = getFollowUpSuggestions({ entries, pageContext: projectCtx, running: false, awaitingApproval: false, endNote: null })

    expect(items.some((i) => /target|health/i.test(i.label))).toBe(true)
    for (const chip of items) {
      expect(chip.label).toBe(chip.prompt)
      expect(chip.prompt).not.toContain('EVIL_TARGET')
    }
  })

  it('returnsNothingWhenTheRunWasStoppedOrEndedIncompleteSoRetryStandsAlone', () => {
    const entries: ThreadEntry[] = [
      { key: 'u1', kind: 'user', text: 'List targets' },
      { key: 't1', kind: 'tool', name: 'squid_list_targets', status: 'ok', preview: '{"items":[]}' },
    ]

    expect(getFollowUpSuggestions({
      entries,
      pageContext: spaceCtx,
      running: false,
      awaitingApproval: false,
      endNote: { kind: 'stopped', text: 'Stopped' },
    })).toEqual([])

    expect(getFollowUpSuggestions({
      entries,
      pageContext: spaceCtx,
      running: false,
      awaitingApproval: false,
      endNote: { kind: 'incomplete', text: 'This turn ended without a reply' },
    })).toEqual([])
  })
})
