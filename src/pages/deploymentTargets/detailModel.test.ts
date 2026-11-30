import { describe, expect, it } from 'vitest'
import type { MachineDto, MachineUpgradeEventItem } from 'pages/apis/machine'
import { buildUpdatePayload, environmentNamesFor, formatHealthLastCheckedRelative, resolveConnectivityHealthState, settingsFromMachine, type TargetSettingsForm } from './detailModel'
import { computeStageStates, getUpgradeVerdict } from './upgradeEventsModel'

const openClawEndpoint = JSON.stringify({ CommunicationStyle: 'OpenClaw', BaseUrl: 'https://claw:1', ResourceReferences: [{ Type: 1, ResourceId: 4 }] })
const openClaw = { id: 9, name: 'claw', isDisabled: false, roles: ['web'], environmentIds: [1], endpoint: openClawEndpoint } as unknown as MachineDto
const k8s = { id: 3, name: 'k8s', isDisabled: false, roles: ['web'], environmentIds: [1], endpoint: JSON.stringify({ CommunicationStyle: 'KubernetesApi' }) } as unknown as MachineDto

function edit(machine: MachineDto, patch: Partial<TargetSettingsForm>): TargetSettingsForm {
  return { ...settingsFromMachine(machine), ...patch }
}

describe('settingsFromMachine', () => {
  it('reads the OpenClaw account mode from the endpoint', () => {
    expect(settingsFromMachine(openClaw)).toEqual({ name: 'claw', enabled: true, environmentIds: [1], targetTags: ['web'], baseUrl: 'https://claw:1', authMode: 'account', accountId: '4', gatewayToken: '', hooksToken: '' })
  })

  it('treats a target without an account reference as inline', () => {
    expect(settingsFromMachine(k8s)).toMatchObject({ authMode: 'inline', accountId: undefined, baseUrl: '' })
  })
})

describe('buildUpdatePayload', () => {
  it.each([
    ['unchanged', k8s, {}, null],
    ['renamed', k8s, { name: ' k8s-2 ' }, { machineId: 3, name: 'k8s-2' }],
    ['disabled', k8s, { enabled: false }, { machineId: 3, isDisabled: true }],
    ['blank name is ignored', k8s, { name: '  ' }, null],
    ['changed environments and tags', k8s, { environmentIds: [2], targetTags: ['api'] }, { machineId: 3, environmentIds: [2], roles: ['api'] }],
    ['removed all environments', k8s, { environmentIds: [] }, 'Please select at least one environment'],
    ['removed all target tags', k8s, { targetTags: [] }, 'Please add at least one target tag'],
    ['openclaw unchanged', openClaw, {}, null],
    ['openclaw new tags', openClaw, { targetTags: ['web', 'api'] }, { machineId: 9, roles: ['api', 'web'] }],
    ['openclaw new url', openClaw, { baseUrl: 'https://claw:2' }, { machineId: 9, baseUrl: 'https://claw:2' }],
    ['openclaw new account', openClaw, { accountId: '5' }, { machineId: 9, resourceReferences: [{ type: 1, resourceId: 5 }] }],
    ['openclaw to inline', openClaw, { authMode: 'inline', gatewayToken: 'g' }, { machineId: 9, resourceReferences: [], inlineGatewayToken: 'g' }],
  ] as const)('%s', (_, machine, patch, expected) => {
    expect(buildUpdatePayload(machine, edit(machine, patch as Partial<TargetSettingsForm>))).toEqual(expected)
  })

  it.each([
    [{ baseUrl: ' ' }, 'Please enter the OpenClaw URL'],
    [{ environmentIds: [] }, 'Please select at least one environment'],
    [{ targetTags: [] }, 'Please add at least one target tag'],
    [{ accountId: undefined }, 'Please select an OpenClaw account'],
    [{ authMode: 'inline' }, 'Please provide an inline gateway token when switching from account mode'],
  ] as const)('openclaw %o → "%s"', (patch, problem) => {
    expect(buildUpdatePayload(openClaw, edit(openClaw, patch as Partial<TargetSettingsForm>))).toBe(problem)
  })
})

describe('health', () => {
  it.each([
    [{ isDisabled: true }, null, 'Disabled'],
    [{}, null, 'Healthy'],
    [{}, { HealthStatus: 'Unavailable' }, 'Unavailable'],
    [{}, { HealthStatus: 'HasWarnings' }, 'Unhealthy'],
    [{}, { HealthStatus: 1 }, 'Healthy'],
  ])('%o + %o → %s', (machine, data, state) => {
    expect(resolveConnectivityHealthState({ isDisabled: false, ...machine } as MachineDto, data as never)).toBe(state)
  })

  it.each([
    [null, 'Last health check unknown'],
    ['5 minutes ago', 'Last health check 5 minutes ago'],
    ['2026-01-01 10:00', 'Last health check 2026-01-01 10:00'],
  ])('last checked %s → %s', (raw, text) => {
    expect(formatHealthLastCheckedRelative(raw)).toBe(text)
  })

  it('names environments, falling back to the id', () => {
    expect(environmentNamesFor([1, 2], [{ id: 1, name: 'Production' }])).toEqual(['Production', '2'])
  })
})

describe('upgrade verdict', () => {
  const event = (kind: string, message = ''): MachineUpgradeEventItem => ({ kind, message, phase: 'B', timestamp: '2026-11-30T00:00:00Z' } as MachineUpgradeEventItem)

  it.each([
    [[], false, null, null],
    [[event('start'), event('success', 'Upgrade to 1.2.0 complete')], false, null, '✓'],
    [[event('start'), event('rollback-ok')], false, null, '↩'],
    [[event('start'), event('healthz-fail', 'boom')], false, null, '✗'],
    [[event('start')], true, '1.2.0', '⟳'],
    [[event('success', 'Upgrade to 1.1.0 complete')], true, '1.2.0', '⟳'],
    [[event('start')], false, null, 'ℹ'],
  ])('%#: verdict icon', (events, active, target, icon) => {
    expect(getUpgradeVerdict(events, active, target)?.icon ?? null).toBe(icon)
  })

  it('marks every stage done after success', () => {
    const events = [event('start'), event('swapped'), event('success', 'Upgrade to 1.2.0 complete')]
    expect(computeStageStates(events, false, getUpgradeVerdict(events, false, null))).toEqual(['done', 'done', 'done', 'done', 'done'])
  })
})
