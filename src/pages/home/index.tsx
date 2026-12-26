import { useEffect, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { PageFallback } from 'components/ui/PageFallback'
import { usePermissions } from 'contexts/PermissionContext'
import { canOpenApps, onlyPublishesApps } from 'pages/apps/access'
import { getProjects } from 'pages/apis/project'
import { getHomeSide, type HomeSide } from 'utils/homeSide'

const PATHS: Record<HomeSide, string> = { apps: 'apps', deploy: 'projects' }

/** The side to open without asking what the space holds; null while that is still open. */
function knownSide(access: ReturnType<typeof usePermissions>, spaceId: number): HomeSide | null {
  if (access.error !== null) return getHomeSide(spaceId) ?? 'deploy'
  if (!access.loaded) return null
  if (!canOpenApps(access)) return 'deploy'

  return onlyPublishesApps(access) ? 'apps' : getHomeSide(spaceId)
}

/** Opens the side of a space that fits the person: the one they used last, or Apps while the space has no projects. */
function SpaceHome({ slug, spaceId }: { slug: string; spaceId: number }) {
  const access = usePermissions()
  const [firstSide, setFirstSide] = useState<HomeSide | null>(null)
  const known = knownSide(access, spaceId)
  const asksProjects = access.loaded && known === null

  useEffect(() => {
    if (!asksProjects) return

    let current = true

    getProjects({ pageIndex: 1, pageSize: 1, spaceId }, { noCache: true, silentLoading: true })
      .then(({ count }) => current && setFirstSide(count === 0 ? 'apps' : 'deploy'))
      .catch(() => current && setFirstSide('deploy'))

    return () => { current = false }
  }, [asksProjects, spaceId])

  const side = known ?? firstSide

  return side ? <Navigate to={`/${slug}/${PATHS[side]}`} replace /> : <PageFallback />
}

const spaceIdOf = (slug: string) => Number(/^Spaces-(\d+)$/i.exec(slug)?.[1])

/** Where a space most likely opens, known before the permissions are. Only good for loading that page's code early. */
export const likelyHomePath = (slug: string) => `/${slug}/${PATHS[getHomeSide(spaceIdOf(slug)) ?? 'deploy']}`

const Home = () => {
  const slug = useParams().spaceId ?? ''
  const spaceId = spaceIdOf(slug)

  // An old link by the space's name: the shell turns the name into the space's own address.
  if (!spaceId) return <Navigate to={`/${slug}/projects`} replace />

  return <SpaceHome key={spaceId} slug={slug} spaceId={spaceId} />
}

export default Home
