import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { usePermissions } from 'contexts/PermissionContext'
import { canOpenApps } from 'pages/apps/access'
import { findApp } from 'pages/apis/apps'

/** The way to a project's page under Apps, for a project that is an app and a person who may open it. */
export function AppPageLink({ spaceSlug, projectId }: { spaceSlug: string; projectId: number }) {
  const access = usePermissions()
  const asks = access.loaded && canOpenApps(access)
  const [isApp, setIsApp] = useState(false)

  useEffect(() => {
    if (!asks) return

    let current = true

    findApp(projectId).then((app) => current && setIsApp(app !== null)).catch(() => {})

    return () => { current = false }
  }, [asks, projectId])

  return isApp ? <Link className="flex-shrink-0 text-[12px] font-medium text-[var(--sq-accent-text)] no-underline hover:underline" to={`/${spaceSlug}/apps/${projectId}`}>View in Apps</Link> : null
}
