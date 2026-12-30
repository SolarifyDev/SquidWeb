import { useEffect, useState } from 'react'
import { usePermissions } from 'contexts/PermissionContext'
import { getAssistantModelSettings } from 'pages/apis/assistantModel'

/**
 * Reads the configured built-in model name each time the drawer opens for admins.
 * Skips the admin-only endpoint for non-admins so the engine picker gracefully shows "Built-in",
 * and never caches failed reads so transient errors recover on next open.
 */
export function useBuiltinModelName(active: boolean): string | null {
  const { hasPermission } = usePermissions()
  const isAdmin = hasPermission('AdministerSystem')
  const [modelName, setModelName] = useState<string | null>(null)

  useEffect(() => {
    if (!active || !isAdmin) return

    let mounted = true

    getAssistantModelSettings()
      .then((settings) => {
        if (!mounted) return
        setModelName(settings.model?.trim() || null)
      })
      .catch(() => {
        // Never cache failures: retry automatically the next time the drawer opens.
      })

    return () => { mounted = false }
  }, [active, isAdmin])

  return isAdmin ? modelName : null
}
