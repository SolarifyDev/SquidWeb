import { apiV2, getPage, pageWindow, type RequestConfig } from 'utils/request'

export interface EnvironmentDto {
  id: number
  spaceId: number
  slug: string
  name: string
  description: string
  sortOrder: number
  useGuidedFailure: boolean
  allowDynamicInfrastructure: boolean
  /** AI-agent keys need the user's confirmation in their own tool before changing anything here. Changed only through `updateEnvironmentProtection`. */
  isProtected: boolean
  lastModifiedOn: string | null
  lastModifiedBy: string
}

export interface GetEnvironmentsRequest {
  pageIndex?: number
  pageSize?: number
  spaceId?: number
}

export interface GetEnvironmentsResponseData {
  count: number
  environments: EnvironmentDto[]
}

export async function getEnvironments(params?: GetEnvironmentsRequest, config?: RequestConfig): Promise<GetEnvironmentsResponseData> {
  const filters = params?.spaceId ? { spaceId: params.spaceId } : {}
  const page = await getPage<EnvironmentDto>('/v2/environments', pageWindow(params?.pageIndex ?? 1, params?.pageSize ?? 1000), filters, config)

  return { count: page.totalCount, environments: page.items }
}

export interface CreateEnvironmentCommand {
  spaceId: number
  slug: string
  name: string
  description: string
  sortOrder: number
  useGuidedFailure: boolean
  allowDynamicInfrastructure: boolean
}

export function createEnvironment(command: CreateEnvironmentCommand) {
  return apiV2.post<{ environment: EnvironmentDto }>('/v2/environments', command)
    .then((res) => res.environment)
}

/** The only way to change `isProtected`; the server keeps it out of the normal environment update. */
export function updateEnvironmentProtection(environment: Pick<EnvironmentDto, 'id' | 'spaceId'>, isProtected: boolean) {
  return apiV2.put<{ environment: EnvironmentDto }>(`/v2/environments/${environment.id}/protection`, { id: environment.id, spaceId: environment.spaceId, isProtected })
    .then((res) => res.environment)
}
