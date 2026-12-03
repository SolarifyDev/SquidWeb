import type { EnvironmentDto } from 'pages/apis/environment';
import type { MachineDto } from 'pages/apis/machine';
import { allExpanded, buildEnvironmentRows, communicationStyleLabel, endpointSummary, environmentMatches, nextSortOrder, parseEndpointJson, replaceEnvironment, targetCountLabel, toEnvironmentSlug, toggleKey, validateEnvironmentName, type HealthState } from './environmentsModel';

const environment = (id: number, name: string, sortOrder: number, description = ''): EnvironmentDto => ({ id, name, sortOrder, description, spaceId: 1, slug: name.toLowerCase(), useGuidedFailure: false, allowDynamicInfrastructure: false, isProtected: false, lastModifiedOn: null, lastModifiedBy: '' });

const machine = (id: number, name: string, environmentIds: number[], state: HealthState, extra: Partial<MachineDto> = {}): MachineDto => ({ id, name, environmentIds, roles: [], isDisabled: false, json: '', machinePolicyId: null, thumbprint: '', uri: '', hasLatestCalamari: true, endpoint: '{}', spaceId: 1, operatingSystem: '', shellName: '', shellVersion: '', slug: '', agentVersion: null, healthStatus: state, ...extra });

const resolveState = (m: MachineDto) => m.healthStatus as HealthState;

describe('toEnvironmentSlug', () => {
  it.each([
    ['Production', 'production'],
    ['  Pre Prod / EU ', 'pre-prod-eu'],
    ['***', 'environment'],
  ])('%s → %s', (input, expected) => {
    expect(toEnvironmentSlug(input)).toBe(expected);
  });
});

describe('endpoint helpers', () => {
  it.each([
    ['{"CommunicationStyle":"KubernetesApi","ClusterUrl":"https://k8s"}', 'https://k8s'],
    ['{"CommunicationStyle":"KubernetesAgent","Thumbprint":"ABC"}', 'ABC'],
    ['{"CommunicationStyle":"Ssh"}', ''],
    ['not json', ''],
  ])('endpointSummary(%s) → "%s"', (json, expected) => {
    expect(endpointSummary(parseEndpointJson(json))).toBe(expected);
  });

  it.each([
    ['TentacleActive', 'Polling Tentacle'],
    ['KubernetesApi', 'Kubernetes API'],
    ['Custom', 'Custom'],
  ])('communicationStyleLabel(%s) → %s', (style, expected) => {
    expect(communicationStyleLabel(style)).toBe(expected);
  });
});

describe('buildEnvironmentRows', () => {
  const environments = [environment(2, 'Production', 2), environment(1, 'Development', 1)];
  const machines = [
    machine(10, 'web-1', [1, 2], 'Healthy'),
    machine(11, 'web-2', [2], 'Unavailable'),
    machine(12, 'web-3', [2], 'Healthy', { endpoint: '{"CommunicationStyle":"KubernetesApi","ClusterUrl":"https://aks"}' }),
  ];

  const rows = buildEnvironmentRows(environments, machines, resolveState);

  it('orders environments by sort order', () => {
    expect(rows.map((row) => row.name)).toEqual(['Development', 'Production']);
  });

  it('counts targets per health state in the fixed health order', () => {
    expect(rows[1].total).toBe(3);
    expect(rows[1].counts).toEqual([{ state: 'Healthy', count: 2 }, { state: 'Unavailable', count: 1 }]);
  });

  it('maps target type and address', () => {
    const target = rows[1].groups[0].targets.find((t) => t.id === 12);
    expect(target).toMatchObject({ type: 'Kubernetes API', url: 'https://aks' });
  });

  it.each([
    ['prod', ['Production']],
    ['web-2', ['Production']],
    ['web-1', ['Development', 'Production']],
    ['', ['Development', 'Production']],
    ['nothing', []],
  ])('filter "%s" → %j', (query, expected) => {
    expect(rows.filter((row) => environmentMatches(row, query)).map((row) => row.name)).toEqual(expected);
  });
});

describe('validateEnvironmentName', () => {
  it.each([
    ['', 'Give the environment a name.'],
    ['   ', 'Give the environment a name.'],
    ['production', 'An environment called “production” already exists.'],
    ['x'.repeat(51), 'Keep the name under 50 characters.'],
    ['Staging', null],
  ])('"%s" → %s', (name, expected) => {
    expect(validateEnvironmentName(name, ['Production'])).toBe(expected);
  });
});

describe('small helpers', () => {
  it.each([
    [0, 'No deployment targets yet'],
    [1, '1 deployment target'],
    [4, '4 deployment targets'],
  ])('targetCountLabel(%i) → %s', (total, expected) => {
    expect(targetCountLabel(total)).toBe(expected);
  });

  it.each([
    [[], 1],
    [[{ sortOrder: 3 }, { sortOrder: 7 }], 8],
  ])('nextSortOrder(%j) → %i', (environments, expected) => {
    expect(nextSortOrder(environments)).toBe(expected);
  });

  it.each([
    [true, true],
    [false, false],
    [undefined, false],
  ])('carries isProtected=%s through as %s (an older server sends none)', (isProtected, expected) => {
    const [row] = buildEnvironmentRows([{ ...environment(1, 'A', 1), isProtected } as EnvironmentDto], [], resolveState);

    expect(row.isProtected).toBe(expected);
    expect(row.spaceId).toBe(1);
  });

  it('replaces only the changed environment', () => {
    const list = [environment(1, 'A', 1), environment(2, 'B', 2)];
    const changed = { ...environment(2, 'B', 2), isProtected: true };

    expect(replaceEnvironment(list, changed)).toEqual([list[0], changed]);
  });

  it('toggles and detects all-expanded', () => {
    const rows = buildEnvironmentRows([environment(1, 'A', 1), environment(2, 'B', 2)], [], resolveState);
    const one = toggleKey(new Set(), '1');

    expect(allExpanded(rows, one)).toBe(false);
    expect(allExpanded(rows, toggleKey(one, '2'))).toBe(true);
    expect(toggleKey(one, '1').size).toBe(0);
    expect(allExpanded([], new Set())).toBe(false);
  });
});
