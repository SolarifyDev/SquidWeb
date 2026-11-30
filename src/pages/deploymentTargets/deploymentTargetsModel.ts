import type { MachineDto } from 'pages/apis/machine'
import type { EnvironmentDto } from 'pages/apis/environment'
import type { TargetTagDto } from 'pages/apis/targetTag'

// Pure logic behind the Deployment Targets list: machine → row mapping, health, filters and grouping.

// ── Types ────────────────────────────────────────────────────────────────────

// Matches Squid.Message endpoint DTOs (PascalCase from System.Text.Json); only the fields the list reads.
interface MachineEndpoint {
  CommunicationStyle: string
  ClusterUrl?: string
  Thumbprint?: string
  Uri?: string
  uri?: string
  HostName?: string
  Hostname?: string
  hostName?: string
  host?: string
  SubscriptionId?: string
  subscriptionId?: string
}

export type TargetHealthState = 'Healthy' | 'Unhealthy' | 'Unavailable' | 'Unknown' | 'Disabled'

export interface DeploymentTarget {
  id: number
  name: string
  rawCommunicationStyle: string
  communicationStyle: string
  agentVersion: string
  summary: string
  environmentNames: string[]
  tags: string[]
  healthState: TargetHealthState
}

export interface TargetFilters {
  environments: string[]
  tags: string[]
  types: string[]
  health: string[]
}

export const EMPTY_FILTERS: TargetFilters = { environments: [], tags: [], types: [], health: [] }

export const HEALTH_FILTER_OPTIONS: TargetHealthState[] = ['Healthy', 'Unhealthy', 'Unavailable', 'Disabled', 'Unknown']

// ── Communication style ──────────────────────────────────────────────────────

const STYLE_LABELS: Record<string, string> = {
  KubernetesApi: 'Kubernetes API',
  KubernetesAgent: 'Kubernetes Agent',
  TentaclePassive: 'Listening Tentacle',
  TentacleListening: 'Listening Tentacle',
  LinuxListening: 'Listening Tentacle',
  LinuxTentacleListening: 'Listening Tentacle',
  LinuxTentacle: 'Listening Tentacle',
  TentacleActive: 'Polling Tentacle',
  TentaclePolling: 'Polling Tentacle',
  LinuxPolling: 'Polling Tentacle',
  LinuxTentaclePolling: 'Polling Tentacle',
  Ssh: 'SSH Connection',
}

export function communicationStyleLabel(style: string): string {
  return STYLE_LABELS[style] || style
}

const LISTENING_STYLES = ['tentaclepassive', 'tentaclelistening', 'linuxlistening', 'linuxtentaclelistening', 'linuxtentacle']
const POLLING_STYLES = ['tentacleactive', 'tentaclepolling', 'linuxpolling', 'linuxtentaclepolling']

export function isLinuxListeningStyle(style: string): boolean {
  return LISTENING_STYLES.includes(style.trim().toLowerCase())
}

export function isPollingTentacleStyle(style: string): boolean {
  return POLLING_STYLES.includes(style.trim().toLowerCase())
}

export function isTentacleAgentStyle(style: string): boolean {
  return isLinuxListeningStyle(style) || isPollingTentacleStyle(style)
}

// ── Endpoint summary ─────────────────────────────────────────────────────────

function parseEndpointJson(json: string): MachineEndpoint | null {
  try {
    return JSON.parse(json) as MachineEndpoint
  } catch {
    return null
  }
}

function extractPollingSubscriptionIdFromUri(rawValue: string): string {
  const value = rawValue.trim()
  if (!value || !value.toLowerCase().startsWith('poll://')) return ''

  return value.slice('poll://'.length).replace(/^\/+|\/+$/g, '')
}

function formatPollingSubscriptionUri(subscriptionId: string): string {
  const value = subscriptionId.trim()
  return value ? `poll://${value}/` : ''
}

function readLinuxListeningHostname(endpoint: MachineEndpoint): string {
  const direct = (endpoint.HostName ?? endpoint.Hostname ?? endpoint.hostName ?? endpoint.host ?? '').trim()
  if (direct) return direct

  const uri = (endpoint.Uri ?? endpoint.uri ?? '').trim()
  if (!uri) return ''

  try {
    return new URL(uri).hostname
  } catch {
    return ''
  }
}

function pollingSummary(endpoint: MachineEndpoint, machine?: MachineDto): string {
  const machineUriId = extractPollingSubscriptionIdFromUri(machine?.uri ?? '')
  if (machineUriId) return formatPollingSubscriptionUri(machineUriId)

  const endpointUriId = extractPollingSubscriptionIdFromUri(String(endpoint.Uri ?? endpoint.uri ?? ''))
  if (endpointUriId) return formatPollingSubscriptionUri(endpointUriId)

  return formatPollingSubscriptionUri(String(machine?.pollingSubscriptionId ?? endpoint.SubscriptionId ?? endpoint.subscriptionId ?? ''))
}

export function endpointSummary(endpoint: MachineEndpoint | null, machine?: MachineDto): string {
  if (!endpoint) return ''
  if (endpoint.CommunicationStyle === 'KubernetesApi') return endpoint.ClusterUrl || ''
  if (endpoint.CommunicationStyle === 'KubernetesAgent') return endpoint.Thumbprint || ''
  if (isLinuxListeningStyle(endpoint.CommunicationStyle)) return readLinuxListeningHostname(endpoint)
  if (isPollingTentacleStyle(endpoint.CommunicationStyle)) return pollingSummary(endpoint, machine)

  return ''
}

// ── Lookups ──────────────────────────────────────────────────────────────────

export function buildTargetTagLookup(tags: TargetTagDto[]): Map<string, string> {
  const lookup = new Map<string, string>()

  tags.forEach((tag) => {
    lookup.set(String(tag.id), tag.name)
    lookup.set(tag.name, tag.name)
    lookup.set(tag.name.toLowerCase(), tag.name)
  })

  return lookup
}

function setBothCases(lookup: Map<string, string>, key: string, name: string) {
  lookup.set(key, name)
  lookup.set(key.toLowerCase(), name)
}

function addEnvironmentLookupKey(lookup: Map<string, string>, rawKey: string | number | undefined, name: string) {
  const key = String(rawKey ?? '').trim()
  if (!key) return

  setBothCases(lookup, key, name)

  const tail = /^environments?-(.+)$/i.exec(key)?.[1]?.trim()
  if (tail) setBothCases(lookup, tail, name)

  if (/^\d+$/.test(key)) setBothCases(lookup, `Environments-${key}`, name)
}

export function buildEnvironmentLookup(environments: EnvironmentDto[]): Map<string, string> {
  const lookup = new Map<string, string>()

  environments.forEach((env) => {
    addEnvironmentLookupKey(lookup, env.id, env.name)
    addEnvironmentLookupKey(lookup, env.slug, env.name)
    addEnvironmentLookupKey(lookup, env.name, env.name)
  })

  return lookup
}

function lookupEitherCase(lookup: Map<string, string>, key: string): string | undefined {
  return lookup.get(key) ?? lookup.get(key.toLowerCase())
}

// Only names resolved from the environment list are shown; unknown ids are dropped.
export function resolveEnvironmentName(raw: string, envLookup: Map<string, string>): string {
  const value = raw.trim()
  if (!value) return ''

  const direct = lookupEitherCase(envLookup, value)
  if (direct) return direct

  const prefixed = /^environments?-(.+)$/i.exec(value)
  const byId = prefixed ? lookupEitherCase(envLookup, prefixed[1]) : undefined
  if (byId) return byId

  if (/^\d+$/.test(value)) return lookupEitherCase(envLookup, `Environments-${value}`) ?? ''

  return ''
}

function unique(items: string[]): string[] {
  return Array.from(new Set(items))
}

// Free-form tags stay; numeric ids that don't resolve to a tag are hidden.
function resolveTagName(role: string, tagLookup: Map<string, string>): string {
  return lookupEitherCase(tagLookup, role) ?? (/^\d+$/.test(role) ? '' : role)
}

// ── Health ───────────────────────────────────────────────────────────────────

function readRawHealth(machine: MachineDto): unknown {
  const loose = machine as MachineDto & { machineHealthStatus?: unknown; MachineHealthStatus?: unknown }
  return machine.healthStatus ?? machine.HealthStatus ?? loose.machineHealthStatus ?? loose.MachineHealthStatus ?? null
}

// Mirrors the server MachineHealthStatus enum: Unknown=0, Healthy=1, HasWarnings=2, Unhealthy=3, Unavailable=4.
// "Disabled" is not a health value — it comes only from isDisabled.
function healthFromNumber(value: number): TargetHealthState {
  if (value === 1) return 'Healthy'
  if (value === 2 || value === 3) return 'Unhealthy'
  if (value === 4) return 'Unavailable'

  return 'Unknown'
}

const UNHEALTHY_WORDS = ['unhealthy', 'warning', 'warn', 'fail', 'error']
const HEALTHY_WORDS = ['healthy', 'success', 'ok']

function healthFromText(value: string): TargetHealthState {
  const normalized = value.trim().toLowerCase()
  if (!normalized) return 'Unknown'
  if (normalized.includes('disabled')) return 'Disabled'
  if (normalized.includes('unavailable')) return 'Unavailable'
  if (UNHEALTHY_WORDS.some((word) => normalized.includes(word))) return 'Unhealthy'
  if (HEALTHY_WORDS.some((word) => normalized.includes(word))) return 'Healthy'

  return 'Unknown'
}

export function resolveMachineHealthState(machine: MachineDto): TargetHealthState {
  if (machine.isDisabled) return 'Disabled'

  const raw = readRawHealth(machine)
  if (raw === null || raw === undefined) return 'Unknown'
  if (typeof raw === 'number') return healthFromNumber(raw)
  if (typeof raw === 'boolean') return raw ? 'Healthy' : 'Unhealthy'

  return healthFromText(String(raw))
}

// ── Mapping ──────────────────────────────────────────────────────────────────

export function mapMachineToTarget(machine: MachineDto, envLookup: Map<string, string>, tagLookup: Map<string, string>): DeploymentTarget {
  const endpoint = parseEndpointJson(machine.endpoint || '{}')
  const style = endpoint?.CommunicationStyle || 'Unknown'

  return {
    id: machine.id,
    name: machine.name,
    rawCommunicationStyle: style,
    communicationStyle: communicationStyleLabel(style),
    agentVersion: String(machine.agentVersion ?? ''),
    summary: endpointSummary(endpoint, machine),
    environmentNames: unique((machine.environmentIds ?? []).map((id) => resolveEnvironmentName(String(id), envLookup)).filter(Boolean)),
    tags: unique((machine.roles ?? []).map((role) => resolveTagName(role, tagLookup)).filter(Boolean)),
    healthState: resolveMachineHealthState(machine),
  }
}

// ── Filters ──────────────────────────────────────────────────────────────────

function anyOf(selected: string[], values: string[]): boolean {
  return selected.length === 0 || selected.some((value) => values.includes(value))
}

export function matchesSearch(target: DeploymentTarget, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true

  return [target.name, target.communicationStyle, target.summary].some((field) => field.toLowerCase().includes(needle))
}

export function matchesFilters(target: DeploymentTarget, filters: TargetFilters): boolean {
  return anyOf(filters.environments, target.environmentNames)
    && anyOf(filters.tags, target.tags)
    && anyOf(filters.types, [target.communicationStyle])
    && anyOf(filters.health, [target.healthState])
}

export function activeFilterCount(filters: TargetFilters): number {
  return Object.values(filters).reduce((sum, values) => sum + values.length, 0)
}

export function typeFilterOptions(targets: DeploymentTarget[]): string[] {
  return unique(targets.map((target) => target.communicationStyle)).sort((a, b) => a.localeCompare(b))
}

// ── Grouping (Octopus groups the list by health) ─────────────────────────────

export type HealthGroupTitle = 'Healthy' | 'Unhealthy / Unavailable / Unknown' | 'Disabled'

export const HEALTH_GROUP_ORDER: HealthGroupTitle[] = ['Healthy', 'Unhealthy / Unavailable / Unknown', 'Disabled']

export function healthGroupOf(state: TargetHealthState): HealthGroupTitle {
  if (state === 'Healthy') return 'Healthy'
  if (state === 'Disabled') return 'Disabled'

  return 'Unhealthy / Unavailable / Unknown'
}

// Health group first, then name — so pages slice through the groups in reading order.
export function sortForDisplay(targets: DeploymentTarget[]): DeploymentTarget[] {
  const rank = (target: DeploymentTarget) => HEALTH_GROUP_ORDER.indexOf(healthGroupOf(target.healthState))
  return targets.slice().sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

export function groupByHealth(targets: DeploymentTarget[]): Array<{ title: HealthGroupTitle; items: DeploymentTarget[] }> {
  return HEALTH_GROUP_ORDER
    .map((title) => ({ title, items: targets.filter((target) => healthGroupOf(target.healthState) === title) }))
    .filter((group) => group.items.length > 0)
}

// "Production, Staging · web, api" — environments then tags, trimmed to a readable length.
export function scopeSummary(target: DeploymentTarget, max = 3): string {
  const clip = (values: string[]) => (values.length > max ? `${values.slice(0, max).join(', ')} +${values.length - max}` : values.join(', '))
  const parts = [clip(target.environmentNames), clip(target.tags)].filter(Boolean)
  return parts.join(' · ')
}
