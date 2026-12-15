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
  it('tailorsStarterPromptsToTheCurrentProjectPage', () => {
    const items = getStarterSuggestions(projectCtx)

    expect(items.length).toBeGreaterThanOrEqual(3)
    expect(items.some((s) => s.prompt.includes('Web Shop') && /deployed/i.test(s.prompt))).toBe(true)
    expect(items.some((s) => s.prompt.includes('Web Shop') && /deploy/i.test(s.prompt))).toBe(true)
  })

  it('tailorsStarterPromptsToReleaseDeploymentAndEnvironmentsPages', () => {
    expect(getStarterSuggestions(releaseCtx).some((s) => s.prompt.includes('1.1.0'))).toBe(true)
    expect(getStarterSuggestions(deploymentCtx).some((s) => /task log|log/i.test(s.prompt))).toBe(true)
    expect(getStarterSuggestions(envCtx).some((s) => /protected|environment/i.test(s.prompt))).toBe(true)
    expect(getStarterSuggestions(spaceCtx).length).toBeGreaterThanOrEqual(3)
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

  it('suggestsTaskLogAndStagingPromotionAfterSuccessfulDevelopmentDeploy', () => {
    const entries: ThreadEntry[] = [
      { key: 'u1', kind: 'user', text: 'Deploy Web Shop 1.1.0 to Development' },
      {
        key: 't1',
        kind: 'tool',
        name: 'squid_apply_plan',
        status: 'ok',
        argumentsJson: '{"operations":[{"body":{"name":"Deploy Web Shop 1.1.0 to Development"}}]}',
        preview: '{"planId":"p1","status":"Applied","operations":[{"data":{"deployment":{"name":"Deploy Web Shop 1.1.0 to Development","taskId":42},"taskId":42}}]}',
      },
      { key: 'a1', kind: 'assistant', text: 'Deployment started.' },
    ]

    const items = getFollowUpSuggestions({ entries, pageContext: projectCtx, running: false, awaitingApproval: false, endNote: null })

    expect(items.some((i) => /task log/i.test(i.label) && i.prompt.includes('42'))).toBe(true)
    expect(items.some((i) => /staging/i.test(i.label) && i.prompt.includes('Web Shop 1.1.0'))).toBe(true)
  })

  it('suggestsStagingAndLifecycleCheckAfterProtectedProductionRefusal', () => {
    const entries: ThreadEntry[] = [
      { key: 'u1', kind: 'user', text: 'Deploy Web Shop 1.1.0 to Production' },
      {
        key: 't1',
        kind: 'tool',
        name: 'squid_plan_deploy',
        status: 'blocked',
        argumentsJson: '{"name":"Deploy Web Shop 1.1.0 to Production"}',
        preview: '{"operations":[{"outcome":"Blocked","blockers":[{"code":"EnvironmentNotAllowedByLifecycle"}]}],"assistantRefusals":[{"code":"AssistantProtectedEnvironment"}]}',
      },
      { key: 'a1', kind: 'assistant', text: 'Production is protected and blocked by lifecycle.' },
    ]

    const items = getFollowUpSuggestions({ entries, pageContext: projectCtx, running: false, awaitingApproval: false, endNote: null })

    expect(items.some((i) => /staging/i.test(i.label))).toBe(true)
    expect(items.some((i) => /production|lifecycle/i.test(i.label))).toBe(true)
  })

  it('suggestsTargetHealthCheckAfterUnavailableTargetBlock', () => {
    const entries: ThreadEntry[] = [
      { key: 'u1', kind: 'user', text: 'Deploy Web Shop 1.1.0 to Development' },
      {
        key: 't1',
        kind: 'tool',
        name: 'squid_plan_deploy',
        status: 'blocked',
        argumentsJson: '{"name":"Deploy Web Shop 1.1.0 to Development"}',
        preview: '{"operations":[{"outcome":"Blocked","blockers":[{"code":"DeploymentBlocked","message":"2 deployment target(s) are unavailable"}]}],"assistantRefusals":[]}',
      },
      { key: 'a1', kind: 'assistant', text: 'Targets are unavailable.' },
    ]

    const items = getFollowUpSuggestions({ entries, pageContext: projectCtx, running: false, awaitingApproval: false, endNote: null })

    expect(items.some((i) => /target|health/i.test(i.label))).toBe(true)
  })

  it('suggestsSensibleNextStepsAfterRejection', () => {
    const entries: ThreadEntry[] = [
      { key: 'u1', kind: 'user', text: 'Deploy Billing API 2.3.0 to Development' },
      { key: 't1', kind: 'tool', name: 'squid_apply_plan', status: 'rejected', preview: 'The person rejected this plan' },
      { key: 'a1', kind: 'assistant', text: 'Understood, nothing was deployed.' },
    ]

    const items = getFollowUpSuggestions({ entries, pageContext: spaceCtx, running: false, awaitingApproval: false, endNote: null })

    expect(items.length).toBeGreaterThanOrEqual(2)
    expect(items.some((i) => /deployed|deployments/i.test(i.label))).toBe(true)
  })
})
