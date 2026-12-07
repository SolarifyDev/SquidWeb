import { apiV2, getPage, type PageWindow, type RequestConfig } from 'utils/request'

export type HealthCheckScheduleType = 'Interval' | 'Never' | 'Cron'
export type PolicyHealthCheckType = 'RunScript' | 'OnlyConnectivity'
export type ScriptPolicyRunType = 'InheritFromDefault' | 'CustomScript'
export type MachineConnectivityBehavior = 'ExpectedToBeOnline' | 'MayBeOfflineAndCanBeSkipped'
export type DeleteMachinesBehavior = 'DoNotDelete' | 'DeleteUnavailableMachines'
export type CalamariUpdateBehavior = 'UpdateOnDeployment' | 'UpdateOnNewMachine' | 'UpdateAlways'
export type AgentUpdateBehavior = 'NeverUpdate' | 'Update'

export interface ScriptPolicyDto {
  runType: ScriptPolicyRunType
  scriptBody?: string | null
}

export interface MachineHealthCheckPolicyDto {
  healthCheckScheduleType: HealthCheckScheduleType
  healthCheckIntervalSeconds?: number | null
  healthCheckCronExpression?: string | null
  healthCheckType: PolicyHealthCheckType
  scriptPolicies?: Record<string, ScriptPolicyDto>
}

export interface MachineConnectivityPolicyDto {
  machineConnectivityBehavior: MachineConnectivityBehavior
  connectTimeoutSeconds: number
  retryAttempts: number
  retryWaitIntervalSeconds: number
  retryTimeLimitSeconds: number
  pollingRequestQueueTimeoutSeconds: number
}

export interface MachineCleanupPolicyDto {
  deleteMachinesBehavior: DeleteMachinesBehavior
  deleteMachinesAfterSeconds: number
}

export interface MachineUpdatePolicyDto {
  calamariUpdateBehavior: CalamariUpdateBehavior
  tentacleUpdateBehavior: AgentUpdateBehavior
  kubernetesAgentUpdateBehavior: AgentUpdateBehavior
  tentacleUpdateAccountId?: number | null
}

export interface MachineRpcCallRetryPolicyDto {
  enabled: boolean
  deploymentRetryDurationSeconds: number
  healthCheckRetryDurationSeconds: number
}

export interface MachinePolicyDto {
  id?: number
  spaceId: number
  name: string
  description?: string | null
  isDefault?: boolean
  machineHealthCheckPolicy: MachineHealthCheckPolicyDto
  machineConnectivityPolicy: MachineConnectivityPolicyDto
  machineCleanupPolicy: MachineCleanupPolicyDto
  machineUpdatePolicy: MachineUpdatePolicyDto
  machineRpcCallRetryPolicy: MachineRpcCallRetryPolicyDto
}

export interface GetMachinePoliciesResponseData {
  machinePolicies: MachinePolicyDto[]
}

export interface SaveMachinePolicyCommand {
  machinePolicy: MachinePolicyDto
}

export interface DeleteMachinePolicyCommand {
  id: number
  spaceId?: number
}

// The legacy list answered every policy at once; the canonical list pages, so read pages until one comes back short.
const EVERY_POLICY: PageWindow = { skip: 0, take: Number.MAX_SAFE_INTEGER }

export async function getMachinePolicies(config?: RequestConfig): Promise<GetMachinePoliciesResponseData> {
  const page = await getPage<MachinePolicyDto>('/v2/machine-policies', EVERY_POLICY, {}, config)

  return { machinePolicies: page.items }
}

export function getMachinePolicy(id: number) {
  return apiV2.get<MachinePolicyDto>(`/v2/machine-policies/${id}`)
}

/** Saves as the legacy save did: a policy with an id updates it (PUT), one without creates it (POST). */
export function saveMachinePolicy(command: SaveMachinePolicyCommand) {
  const id = command.machinePolicy.id

  if (id != null && id > 0) return apiV2.put<MachinePolicyDto>(`/v2/machine-policies/${id}`, { id, machinePolicy: command.machinePolicy })

  return apiV2.post<MachinePolicyDto>('/v2/machine-policies', command)
}

export function deleteMachinePolicy(command: DeleteMachinePolicyCommand) {
  return apiV2.delete<void>(`/v2/machine-policies/${command.id}`)
}
