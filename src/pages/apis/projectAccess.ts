import { apiV2, getPage, type PagedResult, type PageWindow } from 'utils/request'

/** Who a project is open to, besides the people and teams given a role on it. */
export type ProjectAccessSetting = 'Private' | 'FollowsSpace' | 'Open'

/** Where something counts: `environmentIds` are the only environments, unless it counts in all of them. */
export interface EnvironmentLimits {
  allEnvironments: boolean
  environmentIds: number[]
}

export interface MyProjectPermissions {
  projectId: number
  /** What the caller's roles give. */
  permissions: Array<EnvironmentLimits & { permission: string }>
  /** What being a member of the space of an open project adds, in every environment. */
  asMember: string[]
}

/** A role held on this project alone, by a person or a team. */
export interface ProjectRole extends EnvironmentLimits {
  id: number
  userId?: number | null
  teamId?: number | null
  holderName: string
  userRoleId: number
  userRoleName: string
}

/** A role that counts on a project for one person, and where it comes from. */
export interface AccessSource extends EnvironmentLimits {
  id: number
  userRoleId: number
  userRoleName: string
  teamId?: number | null
  teamName?: string | null
  /** Held on this project by name, so it counts whoever the project is open to. */
  namesTheProject: boolean
  permissions: string[]
}

export interface ProjectPerson {
  userId: number
  name: string
  isService: boolean
  roles: AccessSource[]
  asMember: string[]
}

/** What another setting would change for one person. */
export interface ProjectAccessChange {
  userId: number
  name: string
  isService: boolean
  seesItNow: boolean
  wouldSeeIt: boolean
  lostRoles: AccessSource[]
  gainedRoles: AccessSource[]
  lostAsMember: string[]
  gainedAsMember: string[]
}

/** A role the caller may give on a project, and where. */
export interface AvailableProjectRole extends EnvironmentLimits {
  userRoleId: number
  name: string
  description?: string | null
  isBuiltIn: boolean
  permissions: string[]
}

export interface ProjectRoleSettings extends EnvironmentLimits {
  userRoleId: number
}

const pathOf = (projectId: number) => `/v2/projects/${projectId}`

export function getMyProjectPermissions(projectId: number, spaceId?: number) {
  return apiV2.get<MyProjectPermissions>(`${pathOf(projectId)}/my-permissions`, { silentLoading: true, params: { spaceId } })
}

export async function getProjectAccess(projectId: number): Promise<ProjectAccessSetting> {
  return (await apiV2.get<{ access: ProjectAccessSetting }>(`${pathOf(projectId)}/access`)).access
}

export function setProjectAccess(projectId: number, access: ProjectAccessSetting) {
  return apiV2.put(`${pathOf(projectId)}/access`, { access })
}

/** Everybody for whom the setting would change something, by name. Nothing is changed. */
export function getProjectAccessChanges(projectId: number, access: ProjectAccessSetting, page: PageWindow): Promise<PagedResult<ProjectAccessChange>> {
  return getPage(`${pathOf(projectId)}/access/changes`, page, { access })
}

export function getProjectPeople(projectId: number, page: PageWindow): Promise<PagedResult<ProjectPerson>> {
  return getPage(`${pathOf(projectId)}/access/people`, page)
}

/** One person on the project; undefined when they do not see it. */
export async function getProjectPerson(projectId: number, userId: number): Promise<ProjectPerson | undefined> {
  return (await getPage<ProjectPerson>(`${pathOf(projectId)}/access/people`, { skip: 0, take: 1 }, { userId })).items.find((person) => person.userId === userId)
}

/** What the setting would change for one person; undefined when nothing. */
export async function getProjectAccessChange(projectId: number, access: ProjectAccessSetting, userId: number): Promise<ProjectAccessChange | undefined> {
  return (await getPage<ProjectAccessChange>(`${pathOf(projectId)}/access/changes`, { skip: 0, take: 1 }, { access, userId })).items.find((change) => change.userId === userId)
}

export function getProjectRoles(projectId: number, page: PageWindow): Promise<PagedResult<ProjectRole>> {
  return getPage(`${pathOf(projectId)}/access/roles`, page)
}

/** Null when the server is older than the question. */
export async function getAvailableProjectRoles(projectId: number): Promise<AvailableProjectRole[] | null> {
  return (await apiV2.getOrNull<{ roles: AvailableProjectRole[] }>(`${pathOf(projectId)}/access/available-roles`))?.roles ?? null
}

export function addProjectRole(projectId: number, holder: Pick<ProjectRole, 'userId' | 'teamId'>, settings: ProjectRoleSettings) {
  return apiV2.post(`${pathOf(projectId)}/access/roles`, { userIds: holder.userId ? [holder.userId] : [], teamIds: holder.teamId ? [holder.teamId] : [], ...settings })
}

export function updateProjectRole(projectId: number, roleId: number, settings: ProjectRoleSettings) {
  return apiV2.put<ProjectRole>(`${pathOf(projectId)}/access/roles/${roleId}`, settings)
}

export function removeProjectRole(projectId: number, roleId: number) {
  return apiV2.delete(`${pathOf(projectId)}/access/roles/${roleId}`)
}
