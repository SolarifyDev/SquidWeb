import { isAxiosError } from 'axios'
import { ApiError } from 'utils/request'

export const TRIGGER_PAGE_SIZE = 20

export const triggerRunStates: Record<string, { label: string; color?: string }> = {
  Pending: { label: 'Pending' },
  AwaitingDispatch: { label: 'Awaiting dispatch', color: 'blue' },
  Dispatched: { label: 'Dispatched', color: 'blue' },
  Skipped: { label: 'Skipped' },
  Failed: { label: 'Failed', color: 'red' },
  ReleaseCreated: { label: 'Release created', color: 'green' },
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
