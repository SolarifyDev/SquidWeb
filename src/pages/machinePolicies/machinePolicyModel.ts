import type { AgentUpdateBehavior, CalamariUpdateBehavior, DeleteMachinesBehavior, HealthCheckScheduleType, MachineConnectivityBehavior, MachinePolicyDto, PolicyHealthCheckType, ScriptPolicyDto, ScriptPolicyRunType } from 'pages/apis/machinePolicy'
import { matchesQuery } from 'components/listPage/listModel'

// Pure logic behind the machine policy list + editor: defaults, normalisation, patches, summaries, validation.

export type ScriptSyntax = 'Bash' | 'PowerShell'
export type SectionKey = 'machineHealthCheckPolicy' | 'machineConnectivityPolicy' | 'machineCleanupPolicy' | 'machineUpdatePolicy' | 'machineRpcCallRetryPolicy'
export type SectionPatcher = <K extends SectionKey>(key: K, value: Partial<MachinePolicyDto[K]>) => void
export type DurationField = 'days' | 'hours' | 'minutes' | 'seconds'

export interface Option<T extends string> {
  value: T
  label: string
  help?: string
}

export interface PolicyErrors {
  name?: string
  cron?: string
}

export const DEFAULT_POLLING_QUEUE_TIMEOUT_SECONDS = 600

// ── Options (labels shared by the radios and the collapsed summaries) ────────

export const SCHEDULE_OPTIONS: Option<HealthCheckScheduleType>[] = [
  { value: 'Interval', label: 'Interval', help: 'Run health checks a set time apart.' },
  { value: 'Cron', label: 'Cron expression', help: 'Run health checks on a cron schedule.' },
  { value: 'Never', label: 'Never', help: 'Do not run automatic health checks.' },
]

export const HEALTH_CHECK_TYPE_OPTIONS: Option<PolicyHealthCheckType>[] = [
  { value: 'RunScript', label: 'Run health check scripts' },
  { value: 'OnlyConnectivity', label: 'Only test the connection' },
]

export const SCRIPT_RUN_TYPE_OPTIONS: Option<ScriptPolicyRunType>[] = [
  { value: 'InheritFromDefault', label: 'Inherit from the default machine policy' },
  { value: 'CustomScript', label: 'Use a custom script' },
]

export const CONNECTIVITY_OPTIONS: Option<MachineConnectivityBehavior>[] = [
  { value: 'ExpectedToBeOnline', label: 'Unavailable targets fail the health check' },
  { value: 'MayBeOfflineAndCanBeSkipped', label: 'Unavailable targets are skipped' },
]

export const CALAMARI_OPTIONS: Option<CalamariUpdateBehavior>[] = [
  { value: 'UpdateOnDeployment', label: 'Update when a target is involved in a deployment' },
  { value: 'UpdateOnNewMachine', label: 'Update on the first deployment to a new target, then on deployment' },
  { value: 'UpdateAlways', label: 'Always keep Calamari up to date' },
]

export const TENTACLE_UPDATE_OPTIONS: Option<AgentUpdateBehavior>[] = [
  { value: 'NeverUpdate', label: 'Manually, from Deployment Targets' },
  { value: 'Update', label: 'Automatically' },
]

export const KUBERNETES_UPDATE_OPTIONS: Option<AgentUpdateBehavior>[] = [
  { value: 'NeverUpdate', label: 'Manually' },
  { value: 'Update', label: 'Automatically' },
]

export const CLEANUP_OPTIONS: Option<DeleteMachinesBehavior>[] = [
  { value: 'DoNotDelete', label: 'Never delete targets automatically' },
  { value: 'DeleteUnavailableMachines', label: 'Delete targets that stay unavailable' },
]

export function optionLabel<T extends string>(options: Option<T>[], value: T | null | undefined): string {
  return options.find((option) => option.value === value)?.label ?? String(value ?? '')
}

// ── Defaults + normalisation ─────────────────────────────────────────────────

export function createDefaultMachinePolicy(spaceId: number): MachinePolicyDto {
  return {
    id: 0,
    spaceId,
    name: '',
    description: '',
    isDefault: false,
    machineHealthCheckPolicy: { healthCheckScheduleType: 'Interval', healthCheckIntervalSeconds: 3600, healthCheckCronExpression: null, healthCheckType: 'RunScript', scriptPolicies: { Bash: { runType: 'InheritFromDefault', scriptBody: null }, PowerShell: { runType: 'InheritFromDefault', scriptBody: null } } },
    machineConnectivityPolicy: { machineConnectivityBehavior: 'ExpectedToBeOnline', connectTimeoutSeconds: 60, retryAttempts: 5, retryWaitIntervalSeconds: 1, retryTimeLimitSeconds: 300, pollingRequestQueueTimeoutSeconds: DEFAULT_POLLING_QUEUE_TIMEOUT_SECONDS },
    machineCleanupPolicy: { deleteMachinesBehavior: 'DoNotDelete', deleteMachinesAfterSeconds: 86400 },
    machineUpdatePolicy: { calamariUpdateBehavior: 'UpdateOnDeployment', tentacleUpdateBehavior: 'NeverUpdate', kubernetesAgentUpdateBehavior: 'NeverUpdate', tentacleUpdateAccountId: null },
    machineRpcCallRetryPolicy: { enabled: true, deploymentRetryDurationSeconds: 150, healthCheckRetryDurationSeconds: 150 },
  }
}

export const POLICY_DEFAULTS = createDefaultMachinePolicy(0)

// Fills anything the server left out with the defaults, so every control has a value.
export function normalizePolicy(policy: MachinePolicyDto, spaceId: number): MachinePolicyDto {
  const fallback = createDefaultMachinePolicy(spaceId)
  const health = { ...fallback.machineHealthCheckPolicy, ...(policy.machineHealthCheckPolicy ?? {}) }

  return {
    ...fallback,
    ...policy,
    spaceId,
    machineHealthCheckPolicy: { ...health, scriptPolicies: { ...fallback.machineHealthCheckPolicy.scriptPolicies, ...(policy.machineHealthCheckPolicy?.scriptPolicies ?? {}) } },
    machineConnectivityPolicy: { ...fallback.machineConnectivityPolicy, ...(policy.machineConnectivityPolicy ?? {}) },
    machineCleanupPolicy: { ...fallback.machineCleanupPolicy, ...(policy.machineCleanupPolicy ?? {}) },
    machineUpdatePolicy: { ...fallback.machineUpdatePolicy, ...(policy.machineUpdatePolicy ?? {}) },
    machineRpcCallRetryPolicy: { ...fallback.machineRpcCallRetryPolicy, ...(policy.machineRpcCallRetryPolicy ?? {}) },
  }
}

// "new" → null; "12" / "MachinePolicies-12" → 12.
export function parseMachinePolicyId(raw?: string): number | null {
  if (!raw || raw.toLowerCase() === 'new') return null

  const matched = raw.match(/(\d+)$/)
  if (!matched) return null

  const parsed = Number(matched[1])
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

export function policyPath(spaceSlug: string, id?: number): string {
  return `/${spaceSlug}/infrastructure/machinepolicies/MachinePolicies-${id}`
}

// ── Patches ──────────────────────────────────────────────────────────────────

export function patchSection<K extends SectionKey>(policy: MachinePolicyDto, key: K, value: Partial<MachinePolicyDto[K]>): MachinePolicyDto {
  return { ...policy, [key]: { ...policy[key], ...value } }
}

export function getScriptPolicy(policy: MachinePolicyDto, syntax: ScriptSyntax): ScriptPolicyDto {
  return policy.machineHealthCheckPolicy.scriptPolicies?.[syntax] ?? { runType: 'InheritFromDefault', scriptBody: null }
}

export function withScriptPolicy(policy: MachinePolicyDto, syntax: ScriptSyntax, value: Partial<ScriptPolicyDto>): MachinePolicyDto {
  const next = { ...getScriptPolicy(policy, syntax), ...value }
  const scriptPolicies = { ...(policy.machineHealthCheckPolicy.scriptPolicies ?? {}), [syntax]: next }

  return patchSection(policy, 'machineHealthCheckPolicy', { scriptPolicies })
}

// Switching to a custom script keeps any body already typed; inheriting clears it.
export function withScriptRunType(policy: MachinePolicyDto, syntax: ScriptSyntax, runType: ScriptPolicyRunType): MachinePolicyDto {
  const scriptBody = runType === 'CustomScript' ? (getScriptPolicy(policy, syntax).scriptBody ?? '') : null
  return withScriptPolicy(policy, syntax, { runType, scriptBody })
}

// ── Durations ────────────────────────────────────────────────────────────────

export function clampNonNegativeInt(value: number | null | undefined, fallback = 0): number {
  const parsed = Number(value)
  if (value == null || !Number.isFinite(parsed)) return fallback

  return Math.max(0, Math.floor(parsed))
}

const ALL_DURATION_FIELDS: DurationField[] = ['days', 'hours', 'minutes', 'seconds']
const UNIT_SECONDS: Record<DurationField, number> = { days: 86400, hours: 3600, minutes: 60, seconds: 1 }
const UNIT_CAP: Record<DurationField, number> = { days: Infinity, hours: 23, minutes: 59, seconds: 59 }

// Splits into the given units (largest first). The largest unit absorbs everything above it, e.g. 2h in a minutes/seconds editor is 120 minutes.
export function splitDuration(totalSeconds: number | null | undefined, fields: DurationField[] = ALL_DURATION_FIELDS): Record<DurationField, number> {
  const parts: Record<DurationField, number> = { days: 0, hours: 0, minutes: 0, seconds: 0 }
  let remainder = clampNonNegativeInt(totalSeconds)

  for (const field of fields) {
    parts[field] = Math.floor(remainder / UNIT_SECONDS[field])
    remainder -= parts[field] * UNIT_SECONDS[field]
  }

  return parts
}

// The largest unit takes any value; smaller units are capped like a clock.
export function composeDuration(parts: Record<DurationField, number>, fields: DurationField[]): number {
  return fields.reduce((total, field, index) => {
    const value = clampNonNegativeInt(parts[field])
    return total + (index === 0 ? value : Math.min(UNIT_CAP[field], value)) * UNIT_SECONDS[field]
  }, 0)
}

// 3600 → "1 hour", 90 → "1 minute 30 seconds", 0 → "0 seconds".
export function formatDuration(totalSeconds: number | null | undefined): string {
  const parts = splitDuration(totalSeconds)
  const text = ALL_DURATION_FIELDS.filter((field) => parts[field] > 0).map((field) => `${parts[field]} ${parts[field] === 1 ? field.slice(0, -1) : field}`)

  return text.length > 0 ? text.join(' ') : '0 seconds'
}

// ── Summaries ────────────────────────────────────────────────────────────────

export function scheduleSummary(policy: MachinePolicyDto): string {
  const health = policy.machineHealthCheckPolicy

  if (health.healthCheckScheduleType === 'Never') return 'No automatic health checks'
  if (health.healthCheckScheduleType === 'Cron') return `Health checks on the schedule ${health.healthCheckCronExpression?.trim() || '(not set)'}`

  return `Health checks every ${formatDuration(health.healthCheckIntervalSeconds ?? 3600)}`
}

export function cleanupSummary(policy: MachinePolicyDto): string {
  const cleanup = policy.machineCleanupPolicy
  if (cleanup.deleteMachinesBehavior !== 'DeleteUnavailableMachines') return optionLabel(CLEANUP_OPTIONS, cleanup.deleteMachinesBehavior)

  return `Delete targets unavailable for ${formatDuration(cleanup.deleteMachinesAfterSeconds)}`
}

// One line for the list row: when health checks run and what an unavailable target does.
export function policyListSummary(policy: MachinePolicyDto): string {
  return `${scheduleSummary(policy)} · ${optionLabel(CONNECTIVITY_OPTIONS, policy.machineConnectivityPolicy.machineConnectivityBehavior)}`
}

// ── List ─────────────────────────────────────────────────────────────────────

// Default policy first, then by name.
export function sortPolicies(policies: MachinePolicyDto[]): MachinePolicyDto[] {
  return [...policies].sort((left, right) => Number(Boolean(right.isDefault)) - Number(Boolean(left.isDefault)) || left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }))
}

export function policyMatches(policy: MachinePolicyDto, query: string): boolean {
  return matchesQuery(query, policy.name, policy.description)
}

// ── Validation + save ────────────────────────────────────────────────────────

export function validatePolicy(policy: MachinePolicyDto): PolicyErrors {
  const errors: PolicyErrors = {}

  if (!policy.name.trim()) errors.name = 'Give the policy a name.'
  if (policy.machineHealthCheckPolicy.healthCheckScheduleType === 'Cron' && !policy.machineHealthCheckPolicy.healthCheckCronExpression?.trim()) errors.cron = 'Enter a cron expression, or choose another schedule.'

  return errors
}

export function hasErrors(errors: PolicyErrors): boolean {
  return Object.keys(errors).length > 0
}

export function toSavePayload(draft: MachinePolicyDto, policyId: number | null, spaceId: number): MachinePolicyDto {
  return { ...draft, id: policyId == null ? 0 : (draft.id ?? policyId), spaceId, name: draft.name.trim(), description: draft.description?.trim() || '' }
}
