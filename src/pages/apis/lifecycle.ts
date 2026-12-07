import { apiV2, deleteEach, getPage, pageWindow, type RequestConfig } from 'utils/request'

export type RetentionPolicyUnit = 0 | 1 | 2 | 3 | 4

export interface LifecycleSummaryDto {
  id: number
  name: string
  description?: string | null
  dataVersion?: number[] | null
  spaceId: number
  slug: string
  releaseRetentionUnit: RetentionPolicyUnit
  releaseRetentionQuantity: number
  releaseRetentionKeepForever: boolean
  tentacleRetentionUnit: RetentionPolicyUnit
  tentacleRetentionQuantity: number
  tentacleRetentionKeepForever: boolean
}

export interface LifecyclePhaseDto {
  id: number
  lifecycleId: number
  name: string
  sortOrder: number
  automaticDeploymentTargetIds: number[]
  optionalDeploymentTargetIds: number[]
  minimumEnvironmentsBeforePromotion: number
  isOptionalPhase: boolean
  isPriorityPhase: boolean
  releaseRetentionUnit?: RetentionPolicyUnit | null
  releaseRetentionQuantity?: number | null
  releaseRetentionKeepForever?: boolean | null
  tentacleRetentionUnit?: RetentionPolicyUnit | null
  tentacleRetentionQuantity?: number | null
  tentacleRetentionKeepForever?: boolean | null
}

export interface LifecycleDetailDto {
  lifecycle: LifecycleSummaryDto
  phases: LifecyclePhaseDto[]
}

export interface LifecycleDto {
  id: number
  name: string
  slug: string
  description: string | null
  spaceId: number
  json: string
  lastModifiedOn: string | null
  lastModifiedBy: string
  phases: LifecyclePhaseDto[]
  lifecycle: LifecycleSummaryDto
}

export interface GetLifecyclesResponseData {
  count: number
  lifecycles: LifecycleDto[]
}

export interface GetLifecyclesRequest {
  pageIndex?: number
  pageSize?: number
}

export function getLifecycles(params?: GetLifecyclesRequest, config?: RequestConfig) {
  return getPage<LifecycleDetailDto>('/v2/lifecycles', pageWindow(params?.pageIndex ?? 1, params?.pageSize ?? 100), {}, config)
    .then((res) => ({
      count: res.totalCount ?? 0,
      lifecycles: (res.items ?? []).map((item) => {
        const phases = item.phases ?? []
        return {
          id: item.lifecycle?.id ?? 0,
          name: item.lifecycle?.name ?? '',
          slug: item.lifecycle?.slug ?? '',
          description: item.lifecycle?.description ?? null,
          spaceId: item.lifecycle?.spaceId ?? 0,
          json: JSON.stringify({
            phases: phases.map((p) => ({
              name: p.name,
              isOptionalPhase: p.isOptionalPhase,
            })),
          }),
          lastModifiedOn: null,
          lastModifiedBy: '',
          phases,
          lifecycle: item.lifecycle,
        }
      }),
    }))
}

// ── Create / Update ───────────────────────────────────────────────────────────

export interface CreateLifecycleCommand {
  lifecyclePhase: LifecycleDetailDto
}

export function createLifecycle(command: CreateLifecycleCommand) {
  return apiV2.post<{ lifecyclePhase: LifecycleDetailDto }>('/v2/lifecycles', command)
    .then((res) => res.lifecyclePhase)
}

export interface UpdateLifecycleCommand {
  id: number
  lifecyclePhase: LifecycleDetailDto
}

export function updateLifecycle(command: UpdateLifecycleCommand) {
  return apiV2.put<{ lifecyclePhase: LifecycleDetailDto }>(`/v2/lifecycles/${command.id}`, command)
    .then((res) => res.lifecyclePhase)
}

/** One canonical DELETE per id; the ids the server did not find are returned, as the legacy bulk delete answered. */
export function deleteLifecycles(ids: number[]) {
  return deleteEach(ids, (id) => `/v2/lifecycles/${id}`).then((res) => res.failIds)
}
