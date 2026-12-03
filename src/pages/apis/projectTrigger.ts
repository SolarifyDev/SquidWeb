import { del, get, post, put, type RequestConfig } from 'utils/request'

const PROJECT_TRIGGERS_PATH = '/v2/project-triggers'

export interface ProjectTriggerType {
  triggerType: string
  actionType: string
}

export interface ProjectTriggerScope {
  projectId: number
  spaceId: number
}

export interface ProjectTriggerKey extends ProjectTriggerScope {
  triggerId: number
}

export interface ProjectTriggerSummary extends ProjectTriggerType {
  id: number
  projectId: number
  spaceId: number
  name: string
  description: string | null
  isAvailable: boolean
  isDisabled: boolean
  revision: number
  executionUserId: number
  lastCheckedAt: string | null
  lastOutcome: string | null
  nextDueAt: string | null
  createdDate: string
  createdBy: number
  lastModifiedDate: string
  lastModifiedBy: number
}

export interface ProjectTriggerDetail extends ProjectTriggerSummary {
  configuration: Record<string, unknown> | null
}

export interface ProjectTriggerRun extends ProjectTriggerType {
  id: number
  triggerId: number
  revision: number
  executionUserId: number
  scheduledAt?: string | null
  observedAt: string
  completedAt: string | null
  status: string
  reason: string | null
  attempts: number
  environmentId: number | null
  machineId: number | null
  baselineDeploymentId: number | null
  releaseId: number | null
  deploymentId: number | null
  taskId: number | null
}

export interface ProjectTriggerPage<T> {
  totalCount: number
  items: T[]
}

interface TriggerPageParams {
  pageIndex: number
  pageSize: number
}

interface ProjectTriggerWrite extends ProjectTriggerScope, ProjectTriggerType {
  name: string
  description: string | null
  configuration: Record<string, unknown>
}

interface ProjectTriggerRevision extends ProjectTriggerKey {
  expectedRevision: number
}

export interface ProjectTriggerChange {
  id: number
  revision: number
  executionUserId: number
  isDisabled: boolean
  isDeleted: boolean
}

export type ProjectTriggerAction = 'enable' | 'disable' | 'delete'

export async function getProjectTriggerTypes(params: ProjectTriggerScope, config?: RequestConfig) {
  const { items } = await get<ProjectTriggerPage<ProjectTriggerType>>(`${PROJECT_TRIGGERS_PATH}/types`, { ...config, params })
  return items
}

export interface TriggerTimeZone {
  id: string
  displayName: string
  standardOffsetMinutes: number
}

export function getTriggerTimeZones(params: ProjectTriggerScope, config?: RequestConfig) {
  return get<TriggerTimeZone[]>(`${PROJECT_TRIGGERS_PATH}/time-zones`, { ...config, params })
}

export function getProjectTriggers(params: ProjectTriggerScope & TriggerPageParams, config?: RequestConfig) {
  return get<ProjectTriggerPage<ProjectTriggerSummary>>(PROJECT_TRIGGERS_PATH, { ...config, params })
}

export function getProjectTrigger({ triggerId, ...params }: ProjectTriggerKey, config?: RequestConfig) {
  return get<ProjectTriggerDetail>(`${PROJECT_TRIGGERS_PATH}/${triggerId}`, { ...config, params })
}

export function getProjectTriggerHistory({ triggerId, ...params }: ProjectTriggerKey & TriggerPageParams, config?: RequestConfig) {
  return get<ProjectTriggerPage<ProjectTriggerRun>>(`${PROJECT_TRIGGERS_PATH}/${triggerId}/history`, { ...config, params })
}

export function createProjectTrigger(command: ProjectTriggerWrite & { isDisabled: boolean }) {
  return post<ProjectTriggerChange>(PROJECT_TRIGGERS_PATH, command)
}

export function updateProjectTrigger({ triggerId, ...command }: ProjectTriggerWrite & ProjectTriggerRevision) {
  return put<ProjectTriggerChange>(`${PROJECT_TRIGGERS_PATH}/${triggerId}`, command)
}

export function changeProjectTrigger(action: ProjectTriggerAction, { triggerId, ...command }: ProjectTriggerRevision) {
  const path = `${PROJECT_TRIGGERS_PATH}/${triggerId}`
  if (action === 'delete') return del<ProjectTriggerChange>(path, { params: command })
  return post<ProjectTriggerChange>(`${path}/${action}`, command)
}
