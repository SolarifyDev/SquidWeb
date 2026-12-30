import { apiV2, getPage, pageWindow, type RequestConfig } from 'utils/request'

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

export interface ProjectTriggerSourceSummary {
  actionName: string
  packageReferenceName: string
}

export interface ProjectTriggerSummary extends ProjectTriggerType {
  id: number
  projectId: number
  spaceId: number
  name: string
  description: string | null
  isAvailable: boolean
  isDisabled: boolean
  unavailableReason?: string | null
  channelId?: number | null
  channelName?: string | null
  /** Configured sources for External Feed triggers; null for other trigger types. */
  sources?: ProjectTriggerSourceSummary[] | null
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
  lastReleaseId?: number | null
  lastReleaseVersion?: string | null
  lastReleaseCreatedAt?: string | null
}

/** One repository referenced by the project's deployment process, merged across every step that uses it. */
export interface ProjectTriggerGitSource {
  deploymentActionSlug?: string
  deploymentActionId?: number
  deploymentActionIds?: number[]
  stepId?: number
  stepIds?: number[]
  stepName?: string
  stepNames?: string[]
  actionName?: string
  actionNames?: string[]
  gitDependencyName?: string
  repositoryUrl: string | null
  defaultBranch: string | null
  isAvailable: boolean
  unavailableReason: string | null
}

export interface DiscoveredPackage {
  actionName: string | null
  packageReferenceName: string | null
  packageId: string | null
  feedId: number | null
  version: string | null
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
  gitBranch?: string | null
  gitCommit?: string | null
  gitRepositoryKey?: string | null
  gitRepositoryUrl?: string | null
  discoveredPackages?: DiscoveredPackage[] | null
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
  const page = await apiV2.get<ProjectTriggerPage<ProjectTriggerType>>(`${PROJECT_TRIGGERS_PATH}/types`, { ...config, params })
  return page?.items ?? []
}

export function getProjectTriggers(
  { pageIndex, pageSize, ...scope }: ProjectTriggerScope & TriggerPageParams,
  config?: RequestConfig,
) {
  return getPage<ProjectTriggerSummary>(PROJECT_TRIGGERS_PATH, pageWindow(pageIndex, pageSize), { ...scope }, config)
}

export function getProjectTrigger({ triggerId, ...params }: ProjectTriggerKey, config?: RequestConfig) {
  return apiV2.get<ProjectTriggerDetail>(`${PROJECT_TRIGGERS_PATH}/${triggerId}`, { ...config, params })
}

export function getProjectTriggerHistory(
  { triggerId, pageIndex, pageSize, ...scope }: ProjectTriggerKey & TriggerPageParams,
  config?: RequestConfig,
) {
  return getPage<ProjectTriggerRun>(
    `${PROJECT_TRIGGERS_PATH}/${triggerId}/history`,
    pageWindow(pageIndex, pageSize),
    { ...scope },
    config,
  )
}

/** Canonical aggregate introduced by 3.4.2: one call returns every Git repository the deployment process references. */
export function getProjectGitTriggerSources(
  { projectId, keyword, take = 500 }: { projectId: number; keyword?: string; take?: number },
  config?: RequestConfig,
) {
  return apiV2.get<ProjectTriggerPage<ProjectTriggerGitSource>>(`/v2/projects/${projectId}/git-trigger-sources`, {
    ...config,
    // The canonical route binds projectId from the path; sending it in the query keeps older Engine builds working too.
    params: { projectId, ...(keyword?.trim() ? { keyword: keyword.trim() } : {}), take },
  })
}

// These v2 routes answer with real HTTP statuses (200 create and update), so they go through the
// canonical client: the legacy `{ code: 200 }` helpers would treat a non-200 success envelope as an error.
export function createProjectTrigger(command: ProjectTriggerWrite & { isDisabled: boolean }) {
  return apiV2.post<ProjectTriggerChange>(PROJECT_TRIGGERS_PATH, command)
}

export function updateProjectTrigger({ triggerId, ...command }: ProjectTriggerWrite & ProjectTriggerRevision) {
  return apiV2.put<ProjectTriggerChange>(`${PROJECT_TRIGGERS_PATH}/${triggerId}`, command)
}

export function changeProjectTrigger(action: ProjectTriggerAction, { triggerId, ...command }: ProjectTriggerRevision) {
  const path = `${PROJECT_TRIGGERS_PATH}/${triggerId}`
  if (action === 'delete') return apiV2.delete<ProjectTriggerChange>(path, { params: command })
  return apiV2.post<ProjectTriggerChange>(`${path}/${action}`, command)
}
