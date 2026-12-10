import { apiV2, deleteEach, getPage, pageWindow, type RequestConfig } from 'utils/request'

export interface ProjectGroupDto {
  id: number
  name: string
  description: string
  spaceId: number
  slug: string
  dataVersion?: number[] | null
}

export interface GetProjectGroupsRequest {
  pageIndex?: number
  pageSize?: number
  spaceId?: number
}

export interface GetProjectGroupsResponseData {
  count: number
  projectGroups: ProjectGroupDto[]
}

export async function getProjectGroups(params?: GetProjectGroupsRequest, config?: RequestConfig): Promise<GetProjectGroupsResponseData> {
  const filters = params?.spaceId ? { spaceId: params.spaceId } : {}
  const page = await getPage<ProjectGroupDto>('/v2/project-groups', pageWindow(params?.pageIndex ?? 1, params?.pageSize ?? 1000), filters, config)

  return { count: page.totalCount, projectGroups: page.items }
}

export interface CreateProjectGroupCommand {
  projectGroup: ProjectGroupDto
}

export function createProjectGroup(command: CreateProjectGroupCommand) {
  return apiV2.post<ProjectGroupDto>('/v2/project-groups', command)
}

export interface UpdateProjectGroupCommand {
  id?: number
  projectGroup: ProjectGroupDto
}

export function updateProjectGroup(command: UpdateProjectGroupCommand) {
  return apiV2.put<ProjectGroupDto>(`/v2/project-groups/${command.id ?? command.projectGroup.id}`, command)
}

export interface DeleteProjectGroupsCommand {
  ids: number[]
  spaceId?: number
}

export interface DeleteProjectGroupsResponseData {
  failIds: number[]
}

/** One canonical DELETE per id; ids the server did not find come back as failIds, as the legacy bulk delete answered. */
export function deleteProjectGroups(command: DeleteProjectGroupsCommand): Promise<DeleteProjectGroupsResponseData> {
  return deleteEach(command.ids, (id) => `/v2/project-groups/${id}`)
}
