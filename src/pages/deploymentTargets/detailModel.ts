import type { GenerateKubernetesAgentUpgradeScriptData, MachineDto, MachineHealthCheckData } from 'pages/apis/machine'

// Pure logic behind the target page: endpoint reading, health interpretation and the settings form (load → edit → update payload).

// ── Endpoint types ───────────────────────────────────────────────────────────

// Matches Squid.Message KubernetesApiEndpointDto (PascalCase from System.Text.Json)
export interface KubernetesApiEndpoint {
  CommunicationStyle: string
  ClusterUrl: string
  Namespace: string
  SkipTlsVerification: string
  ClusterCertificatePath?: string
  ResourceReferences?: { Type: number; ResourceId: number }[]
}

// Matches Squid.Message KubernetesAgentEndpointDto
export interface KubernetesAgentEndpoint {
  CommunicationStyle: string
  SubscriptionId: string
  Thumbprint: string
  Namespace: string
  ReleaseName?: string
  HelmNamespace?: string
  ChartRef?: string
}

export interface OpenClawEndpoint {
  CommunicationStyle: string
  BaseUrl?: string
  ResourceReferences?: { Type: number; ResourceId: number }[]
}

export type MachineEndpoint = KubernetesApiEndpoint | KubernetesAgentEndpoint | OpenClawEndpoint | SshEndpoint
export type OpenClawAuthMode = 'account' | 'inline'

// ── Helpers ──────────────────────────────────────────────────────────────────

export function parseEndpointJson(json: string): MachineEndpoint | null {
  try {
    return JSON.parse(json) as MachineEndpoint
  } catch {
    return null
  }
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function isNotFoundError(error: unknown): boolean {
  const status = (error as any)?.response?.status
  if (status === 404) return true

  if (error instanceof Error && error.message.includes('404'))
    return true

  return false
}

export function buildLegacyUpgradeData(machine: MachineDto, endpoint: KubernetesAgentEndpoint, latestVersion: string): GenerateKubernetesAgentUpgradeScriptData {
  const chartRef = endpoint.ChartRef || 'oci://registry-1.docker.io/squidcd/kubernetes-agent'
  const helmNamespace = endpoint.HelmNamespace || 'squid-agent'
  const releaseName = endpoint.ReleaseName
    || (endpoint.SubscriptionId ? `squid-agent-${endpoint.SubscriptionId.slice(0, 8)}` : 'squid-agent')

  const upgradeScript = [
    'helm upgrade --install --rollback-on-failure',
    '--version "1.*.*"',
    '--reuse-values',
    `--namespace ${helmNamespace}`,
    releaseName,
    chartRef,
  ].join(' \\\n')

  return {
    machineId: machine.id,
    currentVersion: machine.agentVersion ?? '',
    latestVersion,
    needsUpgrade: machine.agentVersion ? machine.agentVersion !== latestVersion : true,
    releaseName,
    helmNamespace,
    chartRef,
    upgradeScript,
  }
}

export function communicationStyleLabel(style: string): string {
  const map: Record<string, string> = {
    KubernetesApi: 'Kubernetes API',
    KubernetesAgent: 'Kubernetes Agent',
    OpenClaw: 'OpenClaw',
    TentaclePassive: 'Listening Tentacle',
    TentacleListening: 'Listening Tentacle',
    TentacleActive: 'Polling Tentacle',
    TentaclePolling: 'Polling Tentacle',
    Ssh: 'SSH Connection',
  }
  return map[style] || style
}

export function isTentacleAgentStyle(style: string | undefined | null): boolean {
  const normalized = String(style ?? '').trim().toLowerCase()
  return normalized === 'tentaclepassive'
    || normalized === 'tentaclelistening'
    || normalized === 'tentacleactive'
    || normalized === 'tentaclepolling'
    || normalized === 'linuxlistening'
    || normalized === 'linuxpolling'
    || normalized === 'linuxtentaclelistening'
    || normalized === 'linuxtentaclepolling'
    || normalized === 'linuxtentacle'
}

export function isOpenClawStyle(style: string | undefined | null): boolean {
  return String(style ?? '').toLowerCase().includes('openclaw')
}

/** Whether published apps can run on it: a server with Squid's agent, or one reached by SSH. */
export function runsApps(style: string | undefined | null): boolean {
  return ['tentaclepolling', 'tentaclelistening', 'ssh'].includes(String(style ?? '').toLowerCase())
}

export function readOpenClawEndpointBaseUrl(endpoint: MachineEndpoint | null): string {
  if (!endpoint || !isOpenClawStyle((endpoint as any).CommunicationStyle)) return ''
  const value = (endpoint as any).BaseUrl ?? (endpoint as any).baseUrl ?? ''
  return typeof value === 'string' ? value : ''
}

export function readAuthAccountId(endpoint: MachineEndpoint | null): number | null {
  const refs = ((endpoint as any)?.ResourceReferences ?? (endpoint as any)?.resourceReferences) as Array<{ Type?: number; type?: number; ResourceId?: number; resourceId?: number }> | undefined
  if (!Array.isArray(refs)) return null
  const found = refs.find((ref) => (ref.Type ?? ref.type) === 1)
  if (!found) return null
  const id = Number(found.ResourceId ?? found.resourceId ?? 0)
  return Number.isFinite(id) && id > 0 ? id : null
}

export function normalizeStringArray(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b))
}

export function normalizeNumberArray(values: number[]): number[] {
  return Array.from(new Set(values.filter((v) => Number.isFinite(v) && v > 0))).sort((a, b) => a - b)
}

export function arraysEqual<T>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

export type ConnectivityHealthState = 'Healthy' | 'Unhealthy' | 'Unavailable' | 'Disabled' | 'Unknown'

export function getHealthStatusValue(healthData: MachineHealthCheckData | null): string | null {
  if (!healthData) return null
  const candidates: unknown[] = [
    healthData.HealthStatus,
    healthData.healthStatus,
    (healthData as any).MachineHealthStatus,
    (healthData as any).machineHealthStatus,
    (healthData as any).Status,
    (healthData as any).status,
    (healthData as any).Health,
    (healthData as any).health,
  ]
  const value = candidates.find((v) => v !== undefined && v !== null)
  if (value === undefined || value === null) return null

  if (typeof value === 'number') {
    // Compatibility for enum-like numeric status values.
    if (value === 1) return 'Healthy'
    if (value === 2) return 'Unhealthy'
    if (value === 3) return 'Unavailable'
    if (value === 4) return 'Disabled'
    return 'Unknown'
  }

  if (typeof value === 'boolean') {
    return value ? 'Healthy' : 'Unhealthy'
  }

  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim()
  }

  return null
}

export function getHealthDetailValue(healthData: MachineHealthCheckData | null): string | null {
  if (!healthData) return null
  const value = healthData.HealthDetail ?? healthData.healthDetail
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

export function getHealthLastCheckedValue(healthData: MachineHealthCheckData | null): string | null {
  if (!healthData) return null
  const candidates: unknown[] = [
    healthData.HealthLastChecked,
    healthData.healthLastChecked,
    (healthData as any).LastChecked,
    (healthData as any).lastChecked,
    (healthData as any).HealthCheckTime,
    (healthData as any).healthCheckTime,
  ]
  const value = candidates.find((v) => v !== undefined && v !== null)
  if (value === undefined || value === null) return null

  if (typeof value === 'number' && Number.isFinite(value)) {
    const millis = value > 1_000_000_000_000 ? value : value * 1000
    return new Date(millis).toISOString()
  }

  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim()
  }

  return null
}

export function resolveConnectivityHealthState(machine: MachineDto, healthData: MachineHealthCheckData | null): ConnectivityHealthState {
  if (machine.isDisabled) return 'Disabled'
  const statusRaw = getHealthStatusValue(healthData)
  if (!statusRaw) return 'Healthy'

  const normalized = statusRaw.toLowerCase()
  if (normalized.includes('disabled')) return 'Disabled'
  if (normalized.includes('unavailable')) {
    return 'Unavailable'
  }
  if (
    normalized.includes('unhealthy')
    || normalized.includes('fail')
    || normalized.includes('error')
    || normalized.includes('warning')
  ) {
    return 'Unhealthy'
  }
  if (normalized.includes('healthy') || normalized.includes('success') || normalized.includes('ok')) {
    return 'Healthy'
  }

  return 'Healthy'
}

export function formatHealthLastCheckedRelative(healthLastChecked: string | null): string {
  if (!healthLastChecked) return 'Last health check unknown'
  const raw = healthLastChecked.trim()
  if (!raw) return 'Last health check unknown'

  // If backend already returns relative text, display it directly.
  const relativeTextPattern = /(ago|just now|minute|hour|day|week|month|year|分鐘前|小時前|小时前|天前|剛剛|刚刚)/i
  if (relativeTextPattern.test(raw)) return `Last health check ${raw}`

  // Only convert to relative time when timezone is explicit to avoid local/UTC drift.
  const hasExplicitTimezone = /([zZ]|[+-]\d{2}:\d{2})$/.test(raw)
  if (!hasExplicitTimezone) return `Last health check ${raw}`

  const ts = Date.parse(raw)
  if (Number.isNaN(ts)) return `Last health check ${healthLastChecked}`

  const diffMs = Math.max(0, Date.now() - ts)
  const diffMinutes = Math.floor(diffMs / (60 * 1000))
  if (diffMinutes < 1) return 'Last health check just now'
  if (diffMinutes < 60) {
    return `Last health check ${diffMinutes} minute${diffMinutes > 1 ? 's' : ''} ago`
  }

  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) {
    return `Last health check ${diffHours} hour${diffHours > 1 ? 's' : ''} ago`
  }

  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 30) {
    return `Last health check ${diffDays} day${diffDays > 1 ? 's' : ''} ago`
  }

  return `Last health check ${new Date(ts).toLocaleString()}`
}

// ── Settings form ────────────────────────────────────────────────────────────

// Everything the Settings tab edits. OpenClaw targets edit their scope and connection here; other types edit name and enabled only.
export interface TargetSettingsForm {
  name: string
  enabled: boolean
  environmentIds: number[]
  targetTags: string[]
  baseUrl: string
  authMode: OpenClawAuthMode
  accountId?: string
  gatewayToken: string
  hooksToken: string
}

export function readEndpoint(machine: MachineDto): MachineEndpoint | null {
  return parseEndpointJson(machine.endpoint || '{}')
}

export function settingsFromMachine(machine: MachineDto): TargetSettingsForm {
  const endpoint = readEndpoint(machine)
  const accountId = readAuthAccountId(endpoint)

  return {
    name: machine.name,
    enabled: !machine.isDisabled,
    environmentIds: machine.environmentIds ?? [],
    targetTags: machine.roles ?? [],
    baseUrl: readOpenClawEndpointBaseUrl(endpoint),
    authMode: accountId ? 'account' : 'inline',
    accountId: accountId ? String(accountId) : undefined,
    gatewayToken: '',
    hooksToken: '',
  }
}

export type UpdatePayload = { machineId: number } & Record<string, unknown>

// What changed in the OpenClaw scope and connection, or why it can't be saved.
function openClawChanges(machine: MachineDto, form: TargetSettingsForm): Record<string, unknown> | string {
  const endpoint = readEndpoint(machine)
  const roles = normalizeStringArray(form.targetTags)
  const environmentIds = normalizeNumberArray(form.environmentIds)
  const baseUrl = form.baseUrl.trim()

  if (!baseUrl) return 'Please enter the OpenClaw URL'
  if (environmentIds.length === 0) return 'Please select at least one environment'
  if (roles.length === 0) return 'Please add at least one target tag'

  const auth = openClawAuthChanges(readAuthAccountId(endpoint), form)
  if (typeof auth === 'string') return auth

  return {
    ...(arraysEqual(normalizeStringArray(machine.roles ?? []), roles) ? {} : { roles }),
    ...(arraysEqual(normalizeNumberArray(machine.environmentIds ?? []), environmentIds) ? {} : { environmentIds }),
    ...(baseUrl === readOpenClawEndpointBaseUrl(endpoint).trim() ? {} : { baseUrl }),
    ...auth,
  }
}

function openClawAuthChanges(existingAccountId: number | null, form: TargetSettingsForm): Record<string, unknown> | string {
  if (form.authMode === 'account') {
    const accountId = Number(form.accountId)
    if (!Number.isFinite(accountId) || accountId <= 0) return 'Please select an OpenClaw account'

    return existingAccountId === accountId ? {} : { resourceReferences: [{ type: 1, resourceId: accountId }] }
  }

  const gatewayToken = form.gatewayToken.trim()
  const hooksToken = form.hooksToken.trim()
  if (existingAccountId && !gatewayToken) return 'Please provide an inline gateway token when switching from account mode'
  if (!gatewayToken && hooksToken) return 'Inline gateway token is required when setting inline hooks token'

  return { ...(existingAccountId ? { resourceReferences: [] } : {}), ...(gatewayToken ? { inlineGatewayToken: gatewayToken } : {}), ...(hooksToken ? { inlineHooksToken: hooksToken } : {}) }
}

// The update body (only changed fields), null when nothing changed, or the first problem to show.
export function buildUpdatePayload(machine: MachineDto, form: TargetSettingsForm): UpdatePayload | string | null {
  const name = form.name.trim()
  const isDisabled = !form.enabled
  const payload: UpdatePayload = { machineId: machine.id, ...(name && name !== machine.name ? { name } : {}), ...(isDisabled !== machine.isDisabled ? { isDisabled } : {}) }

  if (isOpenClawStyle(readEndpoint(machine)?.CommunicationStyle)) {
    const changes = openClawChanges(machine, form)
    if (typeof changes === 'string') return changes
    Object.assign(payload, changes)
  }

  return Object.keys(payload).length === 1 ? null : payload
}

export function environmentNamesFor(ids: Array<number | string>, environments: Array<{ id: number; name: string }>): string[] {
  return ids.map((id) => environments.find((env) => String(env.id) === String(id))?.name ?? String(id))
}

// ── SSH host key copy (shared by the add form and the detail page) ───────────

// Matches Squid.Message SshEndpointDto (only the fields the page reads).
export interface SshEndpoint {
  CommunicationStyle: string
  Host?: string
  Fingerprint?: string
  LearnedFingerprint?: string
}

export const SSH_FINGERPRINT_PLACEHOLDER = 'SHA256:xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'
export const SSH_FINGERPRINT_HELP = 'Optional. Leave empty and Squid learns the host key on the first connection and warns if it later changes. Type a SHA256 fingerprint (e.g. from ssh-keygen -lf) to enforce it: the connection is refused unless the host key matches.'
export const SSH_LEARNED_FINGERPRINT_HELP = 'Learned on the first connection because no fingerprint was entered. A later change is reported as a warning but does not block deployments. To enforce a specific key, set a SHA256 fingerprint on the target.'
