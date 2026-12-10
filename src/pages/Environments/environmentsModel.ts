import type { EnvironmentDto } from 'pages/apis/environment';
import type { MachineDto } from 'pages/apis/machine';
import { matchesQuery } from 'components/listPage/listModel';

// Pure logic behind the Environments list: rows with per-health counts, filter, and add-environment validation.

export type HealthState = 'Healthy' | 'Unhealthy' | 'Unavailable' | 'Unknown' | 'Disabled';

export const HEALTH_STATE_ORDER: HealthState[] = ['Healthy', 'Unhealthy', 'Unavailable', 'Unknown', 'Disabled'];

export const ENVIRONMENT_NAME_MAX_LENGTH = 50;

export interface EnvironmentTarget {
  id: number;
  name: string;
  type: string;
  url: string;
  state: HealthState;
  roles: string[];
}

export interface EnvironmentHealthGroup {
  state: HealthState;
  targets: EnvironmentTarget[];
}

export interface EnvironmentRow {
  key: string;
  id: number;
  spaceId: number;
  name: string;
  description: string;
  isProtected: boolean;
  total: number;
  counts: Array<{ state: HealthState; count: number }>;
  groups: EnvironmentHealthGroup[];
}

interface MachineEndpoint {
  CommunicationStyle?: string;
  ClusterUrl?: string;
  Thumbprint?: string;
}

const COMMUNICATION_STYLE_LABEL: Record<string, string> = {
  KubernetesApi: 'Kubernetes API',
  KubernetesAgent: 'Kubernetes Agent',
  TentaclePassive: 'Listening Tentacle',
  TentacleListening: 'Listening Tentacle',
  TentacleActive: 'Polling Tentacle',
  TentaclePolling: 'Polling Tentacle',
  Ssh: 'SSH Connection',
};

export function toEnvironmentSlug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'environment';
}

export function parseEndpointJson(json: string | null | undefined): MachineEndpoint | null {
  try {
    const parsed = JSON.parse(json || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as MachineEndpoint) : null;
  } catch {
    return null;
  }
}

export function communicationStyleLabel(style: string): string {
  return COMMUNICATION_STYLE_LABEL[style] ?? style;
}

export function endpointSummary(endpoint: MachineEndpoint | null): string {
  if (!endpoint) return '';
  if (endpoint.CommunicationStyle === 'KubernetesApi') return endpoint.ClusterUrl ?? '';
  if (endpoint.CommunicationStyle === 'KubernetesAgent') return endpoint.Thumbprint ?? '';

  return '';
}

export function toEnvironmentTarget(machine: MachineDto, resolveState: (machine: MachineDto) => HealthState): EnvironmentTarget {
  const endpoint = parseEndpointJson(machine.endpoint);
  const style = endpoint?.CommunicationStyle || 'Unknown';

  return { id: machine.id, name: machine.name, type: communicationStyleLabel(style), url: endpointSummary(endpoint) || machine.uri || '', state: resolveState(machine), roles: machine.roles ?? [] };
}

export function groupByHealth(targets: EnvironmentTarget[]): EnvironmentHealthGroup[] {
  return HEALTH_STATE_ORDER.map((state) => ({ state, targets: targets.filter((target) => target.state === state) })).filter((group) => group.targets.length > 0);
}

function targetsByEnvironment(machines: MachineDto[]): Map<number, MachineDto[]> {
  const byEnvironment = new Map<number, MachineDto[]>();

  for (const machine of machines) {
    for (const environmentId of machine.environmentIds ?? []) byEnvironment.set(environmentId, [...(byEnvironment.get(environmentId) ?? []), machine]);
  }

  return byEnvironment;
}

function toEnvironmentRow(environment: EnvironmentDto, targets: EnvironmentTarget[]): EnvironmentRow {
  const groups = groupByHealth(targets);

  return { key: String(environment.id), id: environment.id, spaceId: environment.spaceId, name: environment.name, description: environment.description ?? '', isProtected: environment.isProtected === true, total: targets.length, counts: groups.map((group) => ({ state: group.state, count: group.targets.length })), groups };
}

// Environments in their configured order, each with its targets grouped by health (a target in two environments shows in both).
export function buildEnvironmentRows(environments: EnvironmentDto[], machines: MachineDto[], resolveState: (machine: MachineDto) => HealthState): EnvironmentRow[] {
  const byEnvironment = targetsByEnvironment(machines);
  const sorted = [...environments].sort((left, right) => left.sortOrder - right.sortOrder);

  return sorted.map((environment) => toEnvironmentRow(environment, (byEnvironment.get(environment.id) ?? []).map((machine) => toEnvironmentTarget(machine, resolveState))));
}

// Matches the environment itself or any of its targets (name, type, address, target tags).
export function environmentMatches(row: EnvironmentRow, query: string): boolean {
  if (matchesQuery(query, row.name, row.description)) return true;

  return row.groups.some((group) => group.targets.some((target) => matchesQuery(query, target.name, target.type, target.url, ...target.roles)));
}

export function targetCountLabel(total: number): string {
  if (total === 0) return 'No deployment targets yet';

  return `${total} deployment target${total === 1 ? '' : 's'}`;
}

export function nextSortOrder(environments: Array<{ sortOrder: number }>): number {
  return environments.reduce((max, environment) => Math.max(max, environment.sortOrder), 0) + 1;
}

export function validateEnvironmentName(name: string, existingNames: string[]): string | null {
  const trimmed = name.trim();

  if (!trimmed) return 'Give the environment a name.';
  if (trimmed.length > ENVIRONMENT_NAME_MAX_LENGTH) return `Keep the name under ${ENVIRONMENT_NAME_MAX_LENGTH} characters.`;
  if (existingNames.some((existing) => existing.trim().toLowerCase() === trimmed.toLowerCase())) return `An environment called “${trimmed}” already exists.`;

  return null;
}

// The list after one environment came back changed from the server; the others stay as they are.
export function replaceEnvironment(environments: EnvironmentDto[], changed: EnvironmentDto): EnvironmentDto[] {
  return environments.map((environment) => (environment.id === changed.id ? changed : environment));
}

export function allExpanded(rows: EnvironmentRow[], expanded: Set<string>): boolean {
  return rows.length > 0 && rows.every((row) => expanded.has(row.key));
}

export function toggleKey(expanded: Set<string>, key: string): Set<string> {
  const next = new Set(expanded);

  if (next.has(key)) next.delete(key);
  else next.add(key);

  return next;
}
