import { apiV2, getPage, type PageWindow } from 'utils/request'

// The legacy list answered every role, so the canonical pages are read to the end.
const ALL_ROLES: PageWindow = { skip: 0, take: Number.POSITIVE_INFINITY }

export interface UserRoleDto {
  id: number
  name: string
  description: string
  isBuiltIn: boolean
  permissions: string[]
  canApplyAtSpaceLevel: boolean
  canApplyAtSystemLevel: boolean
}

export interface CreateUserRoleCommand {
  name: string
  description: string
  permissions: string[]
}

export interface UpdateUserRoleCommand {
  id: number
  name: string
  description: string
  permissions: string[]
}

export interface DeleteUserRoleCommand {
  id: number
}

export async function getUserRoles(): Promise<UserRoleDto[]> {
  const page = await getPage<UserRoleDto>('/v2/user-roles', ALL_ROLES)

  return page.items
}

export function getUserRole(id: number) {
  return apiV2.get<UserRoleDto>(`/v2/user-roles/${id}`)
}

export function createUserRole(command: CreateUserRoleCommand) {
  return apiV2.post<UserRoleDto, CreateUserRoleCommand>('/v2/user-roles', command)
}

export function updateUserRole(command: UpdateUserRoleCommand) {
  return apiV2.put<UserRoleDto, UpdateUserRoleCommand>(`/v2/user-roles/${command.id}`, command)
}

export function deleteUserRole(command: DeleteUserRoleCommand) {
  return apiV2.delete<void>(`/v2/user-roles/${command.id}`)
}
