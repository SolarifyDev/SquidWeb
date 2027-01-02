import { useCallback } from 'react'
import { usePermissions } from 'contexts/PermissionContext'
import type { MyProjectPermissions } from 'pages/apis/projectAccess'
import { useProjectContext } from './ProjectContext'

const PROJECT_SCOPED_PERMISSIONS = new Set([
  'ProjectView',
  'ProjectEdit',
  'ProjectDelete',
  'ReleaseView',
  'ReleaseCreate',
  'DeploymentView',
  'DeploymentCreate',
])

export function hasProjectTriggerPermission(
  permission: string,
  projectId: number | undefined,
  mine: MyProjectPermissions | null | undefined,
  hasGlobalPermission: (permission: string) => boolean,
  hasProjectContext: boolean,
): boolean {
  if (!PROJECT_SCOPED_PERMISSIONS.has(permission)) return hasGlobalPermission(permission)
  if (!hasProjectContext || mine === null) return hasGlobalPermission(permission)
  if (!mine || (projectId != null && mine.projectId !== projectId)) return false
  return mine.permissions.some((entry) => entry.permission === permission) || mine.asMember.includes(permission)
}

/**
 * Checks project-scoped permissions (ProjectEdit, ReleaseCreate, ReleaseView, DeploymentCreate)
 * against the active project's `mine` permissions when available, falling back to space permissions
 * when the server does not report per-project permissions (`mine === null`) or outside ProjectDetail.
 */
export function useProjectTriggerPermissions(projectId?: number) {
  const { hasPermission: hasGlobalPermission, loading: globalLoading } = usePermissions()
  const { mine, reloadMine } = useProjectContext()
  const hasProjectContext = mine !== undefined || reloadMine != null

  const hasPermission = useCallback(
    (permission: string) => hasProjectTriggerPermission(permission, projectId, mine, hasGlobalPermission, hasProjectContext),
    [projectId, mine, hasGlobalPermission, hasProjectContext],
  )

  return {
    hasPermission,
    loading: globalLoading || (hasProjectContext && mine === undefined),
  }
}
