import { useEffect, useState } from 'react'
import { usePermissions } from 'contexts/PermissionContext'
import { getAssistantModelSettings } from 'pages/apis/assistantModel'

let cachedModelName: string | null | undefined

/** Clears the cached built-in model name (intended for tests). */
export function clearBuiltinModelCache() {
  cachedModelName = undefined
}

/**
 * Reads the configured built-in model name when the drawer opens for admins.
 * Skips the admin-only endpoint for non-admins so the engine picker gracefully shows "Built-in".
 */
export function useBuiltinModelName(active: boolean): string | null {
  const { hasPermission } = usePermissions()
  const isAdmin = hasPermission('AdministerSystem')
  const [modelName, setModelName] = useState<string | null>(() => (cachedModelName !== undefined ? cachedModelName : null))

  useEffect(() => {
    if (!active || !isAdmin) return
    if (cachedModelName !== undefined) {
      setModelName(cachedModelName)
      return
    }

    let mounted = true

    getAssistantModelSettings()
      .then((settings) => {
        const name = settings.model?.trim() || null
        cachedModelName = name
        if (mounted) setModelName(name)
      })
      .catch(() => {
        cachedModelName = null
        if (mounted) setModelName(null)
      })

    return () => { mounted = false }
  }, [active, isAdmin])

  return isAdmin ? modelName : null
}
