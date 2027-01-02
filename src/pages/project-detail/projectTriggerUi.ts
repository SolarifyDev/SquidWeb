import { isAxiosError } from 'axios'
import type { StatusTone } from 'components/listPage/ListPage'
import { ApiError } from 'utils/request'

export const TRIGGER_PAGE_SIZE = 20

export const triggerRunStates: Record<string, { label: string; tone: StatusTone }> = {
  Pending: { label: 'Pending', tone: 'neutral' },
  AwaitingDispatch: { label: 'Awaiting dispatch', tone: 'info' },
  Dispatched: { label: 'Dispatched', tone: 'info' },
  Skipped: { label: 'Skipped', tone: 'neutral' },
  Failed: { label: 'Failed', tone: 'danger' },
  ReleaseCreated: { label: 'Release created', tone: 'success' },
}

export function formatTriggerLabel(value: string) {
  if (value === 'AutoDeploy') return 'Auto-deploy'
  const label = value.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  return label.charAt(0).toUpperCase() + label.slice(1).toLowerCase()
}

export function triggerErrorCode(error: unknown) {
  if (error instanceof ApiError) return error.code
  if (isAxiosError(error)) return error.response?.status
}

export function triggerErrorBody(error: unknown) {
  return error instanceof ApiError ? error.raw : isAxiosError(error) ? error.response?.data : null
}

export function triggerErrorMessage(error: unknown, fallback: string) {
  const info = triggerErrorBody(error) as { msg?: string; missingPermission?: string; suggestedRoles?: string[] } | null
  const text = info?.msg || (error instanceof Error ? error.message : fallback)
  const permission = info?.missingPermission
  const roles = info?.suggestedRoles?.join(', ')
  return [
    text,
    permission && !text.includes(permission) ? `Missing permission: ${permission}.` : '',
    roles && !text.includes(roles) ? `Suggested roles: ${roles}.` : '',
  ].filter(Boolean).join(' ')
}

export function formatTriggerDate(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString() : '—'
}

/**
 * Extra permissions the backend checks when a trigger action is created, updated or enabled, on top of ProjectEdit.
 * ExternalFeed CreateRelease reads bound feeds, so it needs FeedView; GitRepository CreateRelease only needs
 * ReleaseCreate on the frontend (packages are optional); deployment actions need DeploymentCreate.
 */
export function triggerActionPermissions(actionType: string, triggerType?: string): string[] {
  switch (actionType) {
    case 'CreateRelease':
      return triggerType === 'GitRepository' ? ['ReleaseCreate'] : ['ReleaseCreate', 'FeedView']
    case 'AutoDeploy':
    case 'DeployLatestRelease':
    case 'DeployLatestReleaseToEnvironment':
      return ['DeploymentCreate']
    case 'DeployNewRelease':
      return ['DeploymentCreate', 'ReleaseCreate']
    default:
      return []
  }
}

export function missingTriggerActionPermissions(
  hasPermission: (permission: string) => boolean,
  actionType: string,
  triggerType?: string,
): string[] {
  return triggerActionPermissions(actionType, triggerType).filter((permission) => !hasPermission(permission))
}
