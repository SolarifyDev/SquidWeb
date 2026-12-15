import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useSpace } from 'contexts/SpaceContext'
import { getProjects, type ProjectDto } from 'pages/apis/project'
import { peekViewCache } from 'utils/readCache'
import { parsePageContext, withResolvedProjectName, type PageContext } from './pageContext'

/** Tracks the current Squid route and resolves friendly entity names from Squid's read cache or project list once open. */
export function usePageContext(enabled = true): PageContext {
  const location = useLocation()
  const { space } = useSpace()
  const [resolvedNames, setResolvedNames] = useState<Record<string, string>>({})

  const state = (location.state ?? null) as { taskId?: number | string } | null
  const parsed = useMemo(
    () => parsePageContext(location.pathname, location.search, space, state),
    [location.pathname, location.search, space, state],
  )

  const cacheKey = parsed.projectSlug ? `project-shell:${space.slug}:${parsed.projectSlug}` : ''
  const cachedProjectName = cacheKey
    ? peekViewCache<{ project: ProjectDto | null }>(cacheKey)?.project?.name
    : undefined

  const slugKey = parsed.projectSlug ? `${space.id}:${parsed.projectSlug}` : ''

  useEffect(() => {
    const slug = parsed.projectSlug

    if (!enabled || !slug || cachedProjectName || resolvedNames[slugKey]) return

    let active = true

    getProjects({ pageSize: 500, spaceId: space.id }, { silentLoading: true })
      .then((res) => {
        if (!active) return
        const found = res.projects.find((item) => item.slug === slug || item.name === slug)

        if (found?.name) setResolvedNames((prev) => ({ ...prev, [slugKey]: found.name }))
      })
      .catch(() => {
        // Fallback humanized slug stays in place silently.
      })

    return () => { active = false }
  }, [cachedProjectName, enabled, parsed.projectSlug, resolvedNames, slugKey, space.id])

  const resolvedName = cachedProjectName ?? (slugKey ? resolvedNames[slugKey] : undefined)

  return useMemo(() => withResolvedProjectName(parsed, resolvedName), [parsed, resolvedName])
}
