import { ApiError, apiV2, getPage, isNotFound, type PageWindow } from 'utils/request'

// The legacy team, member and role-assignment lists answered every row, so the canonical pages are read to the end.
const ALL_ROWS: PageWindow = { skip: 0, take: Number.POSITIVE_INFINITY }

export interface TeamDto {
  id: number
  name: string
  description: string
  slug?: string
  spaceId: number
  isBuiltIn?: boolean
}

export interface GetTeamsRequest {
  spaceId?: number
}

export interface GetTeamsResponseData {
  teams: TeamDto[]
}

export interface GetTeamRequest {
  spaceId?: number
}

export interface CreateTeamCommand {
  name: string
  description: string
  spaceId: number
}

export interface UpdateTeamCommand {
  id: number
  name: string
  description: string
  spaceId: number
}

export interface DeleteTeamCommand {
  id: number
}

export interface TeamMemberDto {
  teamId: number
  userId: number
  userName?: string
  displayName?: string
}

export interface GetTeamMembersResponseData {
  members: TeamMemberDto[]
}

export interface UpdateTeamMemberCommand {
  userId: number
}

export interface ScopedUserRoleDto {
  id: number
  teamId: number
  userRoleId: number
  userRoleName: string
  spaceId: number | null
  projectIds: number[]
  environmentIds: number[]
  projectGroupIds: number[]
}

export interface GetTeamRolesResponseData {
  roles: ScopedUserRoleDto[]
}

/** What a role assignment is limited to. An empty list limits nothing. */
export interface RoleLimits {
  projectIds: number[]
  environmentIds: number[]
  projectGroupIds: number[]
}

export interface AssignTeamRoleCommand extends Partial<RoleLimits> {
  userRoleId: number
  spaceId: number | null
}

export interface RemoveTeamRoleCommand {
  scopedUserRoleId: number
}

export type UpdateTeamRoleScopeCommand = RoleLimits

function mapTeam(raw: any): TeamDto | null {
  const id = Number(raw?.id)
  if (!Number.isFinite(id) || id <= 0) return null
  return {
    id,
    name: String(raw?.name ?? '').trim(),
    description: String(raw?.description ?? ''),
    slug: typeof raw?.slug === 'string' ? raw.slug : undefined,
    spaceId: Number(raw?.spaceId ?? 0),
    isBuiltIn: typeof raw?.isBuiltIn === 'boolean' ? raw.isBuiltIn : undefined,
  }
}

function mapTeamList(payload: any): TeamDto[] {
  const source = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.teams)
      ? payload.teams
      : []

  const mapped = source
    .map(mapTeam)
    .filter((team: TeamDto | null): team is TeamDto => team != null)
  return mapped.sort((a: TeamDto, b: TeamDto) => a.name.localeCompare(b.name))
}

function mapSingleTeam(payload: any): TeamDto {
  const mapped = mapTeam(payload?.team ?? payload)
  if (mapped) return mapped
  throw new Error('Invalid team payload returned by server')
}

function mapScopedUserRole(raw: any): ScopedUserRoleDto | null {
  const id = Number(raw?.id)
  if (!Number.isFinite(id) || id <= 0) return null
  return {
    id,
    teamId: Number(raw?.teamId ?? 0),
    userRoleId: Number(raw?.userRoleId ?? 0),
    userRoleName: String(raw?.userRoleName ?? ''),
    spaceId: raw?.spaceId == null ? null : Number(raw.spaceId),
    projectIds: Array.isArray(raw?.projectIds) ? raw.projectIds.map((v: any) => Number(v)).filter((v: number) => Number.isFinite(v)) : [],
    environmentIds: Array.isArray(raw?.environmentIds) ? raw.environmentIds.map((v: any) => Number(v)).filter((v: number) => Number.isFinite(v)) : [],
    projectGroupIds: Array.isArray(raw?.projectGroupIds) ? raw.projectGroupIds.map((v: any) => Number(v)).filter((v: number) => Number.isFinite(v)) : [],
  }
}

function mapTeamRoles(payload: any): ScopedUserRoleDto[] {
  const source = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.roles)
      ? payload.roles
      : []
  return source
    .map(mapScopedUserRole)
    .filter((role: ScopedUserRoleDto | null): role is ScopedUserRoleDto => role != null)
}

export async function getTeams(params?: GetTeamsRequest) {
  const page = await getPage<any>('/v2/teams', ALL_ROWS, params?.spaceId != null ? { spaceId: params.spaceId } : {})

  return { teams: mapTeamList(page.items) }
}

/**
 * The legacy route answered a missing team with HTTP 200 and the not-found only in the envelope's code, so the error carried no 404 status
 * and the Teams page showed the server's message. A canonical 404 is rethrown without its HTTP status to keep that.
 */
function asLegacyNotFound(error: unknown): never {
  if (isNotFound(error)) {
    const apiError = error as ApiError
    throw new ApiError(apiError.message, apiError.code, undefined, apiError.raw)
  }

  throw error
}

/** A team the server does not return (missing, or no longer listed) is 'Team not found', after the space's list was checked when one is given. */
export async function getTeam(teamId: number, request?: GetTeamRequest) {
  const data = await apiV2.get<any>(`/v2/teams/${teamId}`).catch(asLegacyNotFound)
  const mapped = mapTeam(data)

  if (mapped) return mapped

  if (request?.spaceId != null) {
    const list = await getTeams({ spaceId: request.spaceId })
    const fallback = list.teams.find((team) => team.id === teamId)
    if (fallback) return fallback
  }

  throw new Error('Team not found')
}

export function createTeam(command: CreateTeamCommand) {
  return apiV2.post<any>('/v2/teams', command).then((res) => mapSingleTeam(res))
}

export function updateTeam(command: UpdateTeamCommand) {
  return apiV2.put<any>(`/v2/teams/${command.id}`, command).then((res) => mapSingleTeam(res))
}

export function deleteTeam(command: DeleteTeamCommand) {
  return apiV2.delete<void>(`/v2/teams/${command.id}`)
}

function mapTeamMember(item: any, teamId: number): TeamMemberDto {
  return {
    teamId: Number(item?.teamId ?? teamId),
    userId: Number(item?.userId),
    userName: typeof (item?.userName ?? item?.UserName) === 'string' ? (item.userName ?? item.UserName) : undefined,
    displayName: typeof (item?.displayName ?? item?.DisplayName) === 'string' ? (item.displayName ?? item.DisplayName) : undefined,
  }
}

export async function getTeamMembers(teamId: number) {
  const page = await getPage<any>(`/v2/teams/${teamId}/members`, ALL_ROWS)
  const members = page.items.map((item) => mapTeamMember(item, teamId)).filter((item: TeamMemberDto) => Number.isFinite(item.userId) && item.userId > 0)

  return { members }
}

export function addTeamMember(teamId: number, command: UpdateTeamMemberCommand) {
  return apiV2.post<void, UpdateTeamMemberCommand>(`/v2/teams/${teamId}/members`, command)
}

export function removeTeamMember(teamId: number, command: UpdateTeamMemberCommand) {
  return apiV2.delete<void>(`/v2/teams/${teamId}/members/${command.userId}`)
}

export async function getTeamRoles(teamId: number) {
  const page = await getPage<any>(`/v2/teams/${teamId}/role-assignments`, ALL_ROWS)

  return { roles: mapTeamRoles(page.items) }
}

export function assignTeamRole(teamId: number, command: AssignTeamRoleCommand) {
  return apiV2.post<ScopedUserRoleDto, AssignTeamRoleCommand>(`/v2/teams/${teamId}/role-assignments`, command)
}

export function removeTeamRole(teamId: number, command: RemoveTeamRoleCommand) {
  return apiV2.delete<void>(`/v2/teams/${teamId}/role-assignments/${command.scopedUserRoleId}`)
}

export function updateTeamRoleScope(teamId: number, scopedRoleId: number, command: UpdateTeamRoleScopeCommand) {
  return apiV2.put<ScopedUserRoleDto, UpdateTeamRoleScopeCommand>(`/v2/teams/${teamId}/role-assignments/${scopedRoleId}/scope`, command)
}

function normalizeIds(ids: number[] | undefined) {
  return Array.from(new Set((ids ?? []).filter((id) => Number.isFinite(id) && id > 0))).sort((a, b) => a - b)
}

/** The three lists alone, each sorted and without duplicates. */
export function limitsOf(limits: Partial<RoleLimits>): RoleLimits {
  return { projectIds: normalizeIds(limits.projectIds), environmentIds: normalizeIds(limits.environmentIds), projectGroupIds: normalizeIds(limits.projectGroupIds) }
}

export function isLimited(limits: Partial<RoleLimits>) {
  return Object.values(limitsOf(limits)).some((ids) => ids.length > 0)
}

export function sameLimits(left: Partial<RoleLimits>, right: Partial<RoleLimits>) {
  return JSON.stringify(limitsOf(left)) === JSON.stringify(limitsOf(right))
}

/** The role stayed on the team without the limits that were asked for. */
export class RoleGivenWithoutLimitsError extends Error {}

/**
 * Gives a team a role with its limits at once. A server older than 1.9.16 ignores the limits and gives the role for the whole space, which
 * its answer shows: the limits are then set with a second request, and the role is taken away again when that fails.
 */
export async function giveTeamRole(teamId: number, userRoleId: number, spaceId: number | null, limits: RoleLimits) {
  if (!isLimited(limits)) return void await assignTeamRole(teamId, { userRoleId, spaceId })

  const given = await assignTeamRole(teamId, { userRoleId, spaceId, ...limitsOf(limits) })

  if (sameLimits(given, limits)) return

  try {
    await updateTeamRoleScope(teamId, given.id, limitsOf(limits))
  } catch (error) {
    await takeBack(teamId, given.id, reasonOf(error))
  }
}

async function takeBack(teamId: number, scopedUserRoleId: number, reason: string): Promise<never> {
  try {
    await removeTeamRole(teamId, { scopedUserRoleId })
  } catch {
    throw new RoleGivenWithoutLimitsError(`The team now has this role for the whole space: its limits could not be set (${reason}), and the role could not be removed again. Remove it from the list.`)
  }

  throw new Error(`The role was not given, because its limits could not be set: ${reason}`)
}

function reasonOf(error: unknown) {
  return error instanceof Error && error.message ? error.message : 'the request failed'
}
