import { usePermissions } from 'contexts/PermissionContext'

export function useRunbookAccess() {
  const { hasPermission, loading, error, refreshPermissions } = usePermissions()
  const known = !loading && !error

  return {
    loading,
    error,
    refreshPermissions,
    known,
    canView: known && hasPermission('RunbookView'),
    canEdit: known && hasPermission('RunbookEdit'),
    canRun: known && hasPermission('RunbookRun'),
    canPublish: known && hasPermission('RunbookPublish'),
  }
}
