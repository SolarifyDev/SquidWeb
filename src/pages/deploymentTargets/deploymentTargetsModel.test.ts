import { describe, expect, it } from 'vitest'
import type { MachineDto } from 'pages/apis/machine'
import { EMPTY_FILTERS, activeFilterCount, buildEnvironmentLookup, buildTargetTagLookup, communicationStyleLabel, groupByHealth, healthGroupOf, mapMachineToTarget, matchesFilters, matchesSearch, resolveEnvironmentName, scopeSummary, sortForDisplay, typeFilterOptions, type DeploymentTarget } from './deploymentTargetsModel'

function target(overrides: Partial<DeploymentTarget>): DeploymentTarget {
  return { id: 1, name: 'web-01', rawCommunicationStyle: 'KubernetesApi', communicationStyle: 'Kubernetes API', agentVersion: '', summary: 'https://k', environmentNames: ['Production'], tags: ['web'], healthState: 'Healthy', ...overrides }
}

const envLookup = buildEnvironmentLookup([{ id: 7, name: 'Production', slug: 'production' } as never])
const tagLookup = buildTargetTagLookup([{ id: 3, name: 'web' } as never])

describe('communicationStyleLabel', () => {
  it.each([
    ['KubernetesApi', 'Kubernetes API'],
    ['TentaclePassive', 'Listening Tentacle'],
    ['LinuxTentaclePolling', 'Polling Tentacle'],
    ['Ssh', 'SSH Connection'],
    ['OpenClaw', 'OpenClaw'],
  ])('%s → %s', (style, label) => {
    expect(communicationStyleLabel(style)).toBe(label)
  })
})

describe('resolveEnvironmentName', () => {
  it.each([
    ['7', 'Production'],
    ['Environments-7', 'Production'],
    ['production', 'Production'],
    ['99', ''],
    ['  ', ''],
  ])('%s → "%s"', (raw, name) => {
    expect(resolveEnvironmentName(raw, envLookup)).toBe(name)
  })
})

describe('mapMachineToTarget', () => {
  it.each([
    [{ CommunicationStyle: 'KubernetesApi', ClusterUrl: 'https://k' }, {}, 'Kubernetes API', 'https://k'],
    [{ CommunicationStyle: 'TentaclePassive', Uri: 'https://host-a:10933/' }, {}, 'Listening Tentacle', 'host-a'],
    [{ CommunicationStyle: 'TentacleActive' }, { uri: 'poll://abc/' }, 'Polling Tentacle', 'poll://abc/'],
    [{ CommunicationStyle: 'TentacleActive' }, { pollingSubscriptionId: 'sub1' }, 'Polling Tentacle', 'poll://sub1/'],
    [{ CommunicationStyle: 'Ssh' }, {}, 'SSH Connection', ''],
  ])('%o → %s / %s', (endpoint, extra, type, summary) => {
    const machine = { id: 1, name: 'm', isDisabled: false, roles: ['3', '42', 'api'], environmentIds: [7, 8], endpoint: JSON.stringify(endpoint), ...extra } as unknown as MachineDto
    const mapped = mapMachineToTarget(machine, envLookup, tagLookup)

    expect(mapped.communicationStyle).toBe(type)
    expect(mapped.summary).toBe(summary)
    expect(mapped.environmentNames).toEqual(['Production'])
    expect(mapped.tags).toEqual(['web', 'api'])
  })
})

describe('matchesSearch', () => {
  it.each([
    ['', true],
    ['WEB', true],
    ['kubernetes', true],
    ['https://k', true],
    ['db', false],
  ])('"%s" → %s', (query, expected) => {
    expect(matchesSearch(target({}), query)).toBe(expected)
  })
})

describe('matchesFilters', () => {
  it.each([
    [EMPTY_FILTERS, true],
    [{ ...EMPTY_FILTERS, environments: ['Production', 'Staging'] }, true],
    [{ ...EMPTY_FILTERS, environments: ['Staging'] }, false],
    [{ ...EMPTY_FILTERS, tags: ['web'] }, true],
    [{ ...EMPTY_FILTERS, tags: ['db'] }, false],
    [{ ...EMPTY_FILTERS, types: ['Kubernetes API'] }, true],
    [{ ...EMPTY_FILTERS, types: ['SSH Connection'] }, false],
    [{ ...EMPTY_FILTERS, health: ['Healthy'] }, true],
    [{ ...EMPTY_FILTERS, health: ['Disabled'] }, false],
  ])('%o → %s', (filters, expected) => {
    expect(matchesFilters(target({}), filters)).toBe(expected)
  })

  it('counts every selected value', () => {
    expect(activeFilterCount({ environments: ['a', 'b'], tags: ['c'], types: [], health: ['Healthy'] })).toBe(4)
  })
})

describe('health grouping', () => {
  it.each([
    ['Healthy', 'Healthy'],
    ['Unhealthy', 'Unhealthy / Unavailable / Unknown'],
    ['Unavailable', 'Unhealthy / Unavailable / Unknown'],
    ['Unknown', 'Unhealthy / Unavailable / Unknown'],
    ['Disabled', 'Disabled'],
  ] as const)('%s → %s', (state, group) => {
    expect(healthGroupOf(state)).toBe(group)
  })

  it('sorts by health group then name, and groups in that order', () => {
    const targets = [target({ id: 1, name: 'b', healthState: 'Disabled' }), target({ id: 2, name: 'z', healthState: 'Healthy' }), target({ id: 3, name: 'a', healthState: 'Unknown' }), target({ id: 4, name: 'c', healthState: 'Healthy' })]
    const sorted = sortForDisplay(targets)

    expect(sorted.map((t) => t.id)).toEqual([4, 2, 3, 1])
    expect(groupByHealth(sorted).map((group) => [group.title, group.items.length])).toEqual([['Healthy', 2], ['Unhealthy / Unavailable / Unknown', 1], ['Disabled', 1]])
  })
})

describe('scopeSummary and type options', () => {
  it.each([
    [[], [], ''],
    [['Production'], [], 'Production'],
    [['Production'], ['web', 'api'], 'Production · web, api'],
    [['a', 'b', 'c', 'd'], [], 'a, b, c +1'],
  ])('%o + %o → "%s"', (environmentNames, tags, expected) => {
    expect(scopeSummary(target({ environmentNames, tags }))).toBe(expected)
  })

  it('offers each loaded type once, sorted', () => {
    expect(typeFilterOptions([target({ communicationStyle: 'SSH Connection' }), target({}), target({})])).toEqual(['Kubernetes API', 'SSH Connection'])
  })
})
