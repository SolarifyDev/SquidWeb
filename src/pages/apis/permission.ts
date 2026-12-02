import { apiV2, getPage, type PageWindow } from 'utils/request'

// The legacy list answered every permission, so the canonical pages are read to the end.
const ALL_PERMISSIONS: PageWindow = { skip: 0, take: Number.POSITIVE_INFINITY }

export type PermissionScope = 'SystemOnly' | 'SpaceOnly' | 'Mixed'

export interface PermissionDefinitionDto {
  name: string
  scope: PermissionScope | string
}

export interface MyPermissionsDto {
  userId: number
  permissions: string[]
}

export async function getAllPermissions(): Promise<PermissionDefinitionDto[]> {
  const page = await getPage<PermissionDefinitionDto>('/v2/permissions', ALL_PERMISSIONS)

  return page.items
}

export function getMyPermissions() {
  return apiV2.get<MyPermissionsDto>('/v2/users/me/permissions')
}
