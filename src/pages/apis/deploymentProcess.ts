import { apiV2, deleteEach, get, getPage, pageWindow, post, type RequestConfig } from 'utils/request'

// --- DTOs ---

export interface DeploymentStepPropertyDto {
  id: number
  stepId: number
  propertyName: string
  propertyValue: string
}

export interface DeploymentActionPropertyDto {
  id: number
  actionId: number
  propertyName: string
  propertyValue: string
}

export interface DeploymentActionDto {
  id: number
  stepId: number
  actionOrder: number
  name: string
  actionType: string
  workerPoolId: number | null
  isDisabled: boolean
  isRequired: boolean
  canBeUsedForProjectVersioning: boolean
  createdAt: string
  properties: DeploymentActionPropertyDto[]
  environments: number[]
  excludedEnvironments: number[]
  channels: number[]
}

export interface DeploymentStepDto {
  id: number
  processId: number
  stepOrder: number
  name: string
  stepType: string
  condition: string
  startTrigger: string
  packageRequirement: string
  isDisabled: boolean
  isRequired: boolean
  createdAt: string
  properties: DeploymentStepPropertyDto[]
  actions: DeploymentActionDto[]
}

export interface DeploymentProcessDto {
  id: number
  version: number
  spaceId: number
  lastModified: string
  lastModifiedBy: string
  steps: DeploymentStepDto[]
}

// --- Property helpers ---

export function getStepProperty(
  step: DeploymentStepDto,
  name: string,
): string | undefined {
  return step.properties.find((p) => p.propertyName === name)?.propertyValue
}

export function setStepProperty(
  step: DeploymentStepDto,
  name: string,
  value: string,
): DeploymentStepDto {
  const existing = step.properties.find((p) => p.propertyName === name)
  if (existing) {
    return {
      ...step,
      properties: step.properties.map((p) =>
        p.propertyName === name ? { ...p, propertyValue: value } : p,
      ),
    }
  }
  return {
    ...step,
    properties: [
      ...step.properties,
      { id: 0, stepId: step.id, propertyName: name, propertyValue: value },
    ],
  }
}

export function getActionProperty(
  action: DeploymentActionDto,
  name: string,
): string | undefined {
  return action.properties.find((p) => p.propertyName === name)?.propertyValue
}

export function getTargetRoles(step: DeploymentStepDto): string[] {
  const value = getStepProperty(step, 'Squid.Action.TargetRoles') ?? getStepProperty(step, 'TargetRoles')
  return value
    ? value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : []
}

// --- Request / Response types ---

export interface GetDeploymentStepsRequest {
  processId: number
  spaceId?: number
  projectId?: number
  runbookId?: number
  pageIndex?: number
  pageSize?: number
}

export interface GetDeploymentStepsResponseData {
  count: number
  steps: DeploymentStepDto[]
}

export interface CreateDeploymentStepCommand {
  processId: number
  projectId?: number | null
  runbookId?: number | null
  spaceId?: number | null
  step: DeploymentStepDto
}

export interface UpdateDeploymentStepCommand {
  id: number
  projectId?: number | null
  runbookId?: number | null
  spaceId?: number | null
  step: DeploymentStepDto
}

export interface DeleteDeploymentStepResponseData {
  failIds: number[]
}

export interface StepOrderItem {
  stepId: number
  stepOrder: number
}

export interface ReorderDeploymentStepsCommand {
  processId: number
  projectId?: number | null
  runbookId?: number | null
  spaceId?: number | null
  stepOrders: StepOrderItem[]
}

// --- API functions ---

export function getDeploymentProcess(id: number) {
  return get<DeploymentProcessDto>(`/deploymentprocess/${id}`)
}

// The legacy list answered 20 steps when no page size was sent.
const DEFAULT_STEP_PAGE_SIZE = 20

export async function getDeploymentSteps(params: GetDeploymentStepsRequest, signal?: AbortSignal): Promise<GetDeploymentStepsResponseData> {
  if (params.runbookId != null) {
    return get<GetDeploymentStepsResponseData>('/deployment-steps/list', {
      params: {
        ...params,
        pageIndex: params.pageIndex ?? 1,
        pageSize: params.pageSize ?? DEFAULT_STEP_PAGE_SIZE,
      },
      ...(signal ? { signal } : {}),
    })
  }

  const page = await getPage<DeploymentStepDto>(`/v2/deployment-processes/${params.processId}/steps`, pageWindow(params.pageIndex ?? 1, params.pageSize ?? DEFAULT_STEP_PAGE_SIZE))

  return { count: page.totalCount, steps: page.items }
}

export function getDeploymentStep(processId: number, id: number) {
  return apiV2.get<DeploymentStepDto>(`/v2/deployment-processes/${processId}/steps/${id}`)
}

export function createDeploymentStep(command: CreateDeploymentStepCommand) {
  if (command.runbookId != null) return post<DeploymentStepDto>('/deployment-steps/create', command)
  return apiV2.post<DeploymentStepDto>(`/v2/deployment-processes/${command.processId}/steps`, command)
}

/** The step is replaced under the process it belongs to (`step.processId`). */
export function updateDeploymentStep(command: UpdateDeploymentStepCommand) {
  if (command.runbookId != null) return post<DeploymentStepDto>('/deployment-steps/update', command)
  return apiV2.put<DeploymentStepDto>(`/v2/deployment-processes/${command.step.processId}/steps/${command.id}`, command)
}

/** The canonical order answers `{ steps }`; callers keep getting the steps in their new order. */
export function reorderDeploymentSteps(command: ReorderDeploymentStepsCommand) {
  if (command.runbookId != null) return post<DeploymentStepDto[]>('/deployment-steps/reorder', command)
  return apiV2.put<{ steps: DeploymentStepDto[] }>(`/v2/deployment-processes/${command.processId}/step-order`, command).then((res) => res?.steps ?? [])
}

/** One canonical DELETE per step of the process; steps the server did not find come back as failIds, as the legacy bulk delete answered. */
export function deleteDeploymentSteps(processId: number, ids: number[], options?: { projectId?: number | null; runbookId?: number | null; spaceId?: number | null }): Promise<DeleteDeploymentStepResponseData> {
  if (options?.runbookId != null) {
    return post<DeleteDeploymentStepResponseData>('/deployment-steps/delete', {
      ids,
      projectId: options.projectId,
      runbookId: options.runbookId,
      ...(options.spaceId != null ? { spaceId: options.spaceId } : {}),
    })
  }
  return deleteEach(ids, (id) => `/v2/deployment-processes/${processId}/steps/${id}`)
}

// --- Package References ---

export interface PackageReferenceItem {
  actionName: string
  packageReferenceName: string
  packageId: string
  feedId: number
  feedName: string | null
  lastReleaseVersion?: string | null
  published?: string | null
  platform?: string | null
  stepIsDisabled?: boolean
}

export interface GetPackageReferencesResponseData {
  packageReferences: PackageReferenceItem[]
}

export interface GetPackageReferencesRequest {
  channelId?: number
}

export function getPackageReferences(projectId: number, params?: GetPackageReferencesRequest, config?: RequestConfig) {
  const query = typeof params?.channelId === 'number' ? { channelId: params.channelId } : undefined
  return apiV2.get<GetPackageReferencesResponseData>(`/v2/projects/${projectId}/package-references`, {
    ...config,
    params: query,
  })
}
