import { get, post, type RequestConfig } from 'utils/request'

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
  count: number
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

export function getProjectTriggerTypes(params: ProjectTriggerScope, config?: RequestConfig) {
  return get<ProjectTriggerType[]>('/project-triggers/types', { ...config, params })
}

export function getProjectTriggers(params: ProjectTriggerScope & TriggerPageParams, config?: RequestConfig) {
  return get<ProjectTriggerPage<ProjectTriggerSummary>>('/project-triggers/list', { ...config, params })
}

export function getProjectTrigger(params: ProjectTriggerKey, config?: RequestConfig) {
  return get<ProjectTriggerDetail>('/project-triggers/detail', { ...config, params })
}

export function getProjectTriggerHistory(params: ProjectTriggerKey & TriggerPageParams, config?: RequestConfig) {
  return get<ProjectTriggerPage<ProjectTriggerRun>>('/project-triggers/history', { ...config, params })
}

export function createProjectTrigger(command: ProjectTriggerWrite & { isDisabled: boolean }) {
  return post<ProjectTriggerChange>('/project-triggers/create', command)
}

export function updateProjectTrigger(command: ProjectTriggerWrite & ProjectTriggerRevision) {
  return post<ProjectTriggerChange>('/project-triggers/update', command)
}

export function changeProjectTrigger(action: ProjectTriggerAction, command: ProjectTriggerRevision) {
  return post<ProjectTriggerChange>(`/project-triggers/${action}`, command)
}
