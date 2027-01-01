import { apiV2, getPage, pageWindow } from 'utils/request'
import type { VariableDto } from './variableSet'

export interface ReleaseDto {
  id: number
  version: string
  channelId: number
  projectId: number
  projectVariableSetSnapshotId?: number
  projectDeploymentProcessSnapshotId?: number
  spaceId: number
  assembled: string
  lastModified?: string
  releaseNote?: string
  selectedPackages?: ReleaseSelectedPackageDto[]
}

export interface ReleaseSelectedPackageDto {
  actionName: string
  version: string
  packageReferenceName: string
  feedId?: number
  packageId?: string
  /** A built-in package uploaded with "Delete after deployment" whose file is gone: upload the same file again to deploy this release. Absent from an older server. */
  packageNoLongerStored?: boolean | null
}

export interface GetReleasesRequest {
  pageIndex?: number
  pageSize?: number
  channelId?: number
  projectId?: number
  /** Only releases of exactly this version. */
  version?: string
}

export interface GetReleasesResponseData {
  count: number
  releases: ReleaseDto[]
  currentDeployedReleaseIds: number[]
}

export interface ReleaseDeleteImpact {
  deploymentCount?: number
  deploymentVersion?: string
  deploymentEnvironments?: string[]
  hasHiddenEnvironments?: boolean
  canDelete?: boolean
  deletionBlockedReason?: string
  isImportedRelease?: boolean
}

interface GetReleaseByIdResponseDto extends ReleaseDeleteImpact {
  id: number
  version: string
  channelId: number
  projectId: number
  projectVariableSetSnapshotId?: number
  projectDeploymentProcessSnapshotId?: number
  spaceId: number
  assembled?: string
  createdDate?: string
  lastModified?: string
  lastModifiedDate?: string
  releaseNote?: string
  selectedPackages?: ReleaseSelectedPackageDto[]
}

export interface CreateReleaseSelectedPackageDto {
  actionName: string
  version: string
  packageReferenceName: string
  feedId: number
}

export interface CreateReleaseCommand {
  version: string
  channelId: number
  projectId: number
  releaseNote: string
  selectedPackages: CreateReleaseSelectedPackageDto[]
  ignoreChannelRules?: boolean
}

/** A release of the canonical list, flagged when it is what an environment currently runs. */
type ReleaseListItemDto = ReleaseDto & { isCurrentlyDeployed?: boolean }

export async function getReleases(params?: GetReleasesRequest): Promise<GetReleasesResponseData> {
  const filters = {
    ...(typeof params?.projectId === 'number' ? { projectId: params.projectId } : {}),
    ...(typeof params?.channelId === 'number' ? { channelId: params.channelId } : {}),
    ...(params?.version ? { version: params.version } : {}),
  }

  const page = await getPage<ReleaseListItemDto>('/v2/releases', pageWindow(params?.pageIndex ?? 1, params?.pageSize ?? 30), filters)

  return { count: page.totalCount, releases: page.items, currentDeployedReleaseIds: page.items.filter((release) => release.isCurrentlyDeployed).map((release) => release.id) }
}

export async function getRelease(releaseId: number, options?: { includeDeploymentSummary: boolean }) {
  const response = await apiV2.get<GetReleaseByIdResponseDto>(`/v2/releases/${releaseId}`, options?.includeDeploymentSummary
    ? { params: { includeDeploymentSummary: true }, noCache: true }
    : undefined)
  return {
    ...response,
    assembled: response.assembled ?? response.createdDate ?? '',
    lastModified: response.lastModified ?? response.lastModifiedDate,
  } satisfies ReleaseDto
}

export async function createRelease(command: CreateReleaseCommand) {
  return apiV2.post<ReleaseDto>('/v2/releases', command)
}

export type DeleteReleaseCommand =
  | { releaseId: number; deleteDeployments?: false }
  | { releaseId: number; deleteDeployments: true; expectedDeploymentCount: number; expectedDeploymentVersion: string }

export async function deleteRelease(command: DeleteReleaseCommand): Promise<void> {
  const params = command.deleteDeployments ? {
    deleteDeployments: true,
    expectedDeploymentCount: command.expectedDeploymentCount,
    expectedDeploymentVersion: command.expectedDeploymentVersion,
  } : undefined
  await apiV2.delete(`/v2/releases/${command.releaseId}`, { params })
}

export interface UpdateReleaseVariablesCommand {
  releaseId: number
}

export async function updateReleaseVariables(command: UpdateReleaseVariablesCommand) {
  await apiV2.put(`/v2/releases/${command.releaseId}/variable-snapshot`)
}

export interface VariableSetSnapshotDataDto {
  variables: VariableDto[]
}

export interface VariableSetSnapshotDto {
  id: number
  data: VariableSetSnapshotDataDto
  createdAt: string
  createdBy: string
}

export interface GetReleaseVariableSnapshotResponseData {
  variableSnapshot: VariableSetSnapshotDto
}

export async function getReleaseVariableSnapshot(releaseId: number) {
  return apiV2.get<GetReleaseVariableSnapshotResponseData>(`/v2/releases/${releaseId}/variable-snapshot`)
}

export type ReleaseLifecycleProgressionValue = 'Complete' | 'Current' | 'Pending'

export interface ReleaseLifecycleProgressionDeploymentDto {
  deploymentId: number
  state: string
  createdDate: string
  completedTime: string | null
}

export interface ReleaseLifecycleProgressionEnvironmentDto {
  environmentId: number
  environmentName: string
  isAutomatic: boolean
  canDeploy: boolean
  deployment: ReleaseLifecycleProgressionDeploymentDto | null
}

export interface ReleaseLifecycleProgressionPhaseDto {
  phaseId: number
  phaseName: string
  sortOrder: number
  isComplete: boolean
  isOptional: boolean
  progress: ReleaseLifecycleProgressionValue
  environments: ReleaseLifecycleProgressionEnvironmentDto[]
}

export interface ReleaseLifecycleProgressionDto {
  releaseId: number
  releaseVersion: string
  lifecycleId: number
  lifecycleName: string
  phases: ReleaseLifecycleProgressionPhaseDto[]
}

export function getReleaseLifecycleProgression(releaseId: number) {
  return apiV2.get<ReleaseLifecycleProgressionDto>(`/v2/releases/${releaseId}/progression`)
}
