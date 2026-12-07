export interface FavoriteProject {
  name: string
  slug: string
}

const CHANGE_EVENT = 'squid:favorites-changed'

function storageKey(spaceSlug: string) {
  return `squid:favoriteProjects:${spaceSlug}`
}

export function getFavoriteProjects(spaceSlug: string): FavoriteProject[] {
  try {
    const raw = window.localStorage.getItem(storageKey(spaceSlug))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is FavoriteProject =>
        Boolean(item && typeof item.name === 'string' && typeof item.slug === 'string'),
    )
  } catch {
    return []
  }
}

export function isProjectFavorited(spaceSlug: string, slugOrName: string): boolean {
  const normalized = slugOrName.trim().toLowerCase()
  return getFavoriteProjects(spaceSlug).some(
    (item) => item.slug.toLowerCase() === normalized || item.name.toLowerCase() === normalized,
  )
}

export function toggleFavoriteProject(spaceSlug: string, project: FavoriteProject): boolean {
  const current = getFavoriteProjects(spaceSlug)
  const normalizedSlug = project.slug.trim().toLowerCase()
  const exists = current.some((item) => item.slug.toLowerCase() === normalizedSlug)
  const next = exists
    ? current.filter((item) => item.slug.toLowerCase() !== normalizedSlug)
    : [project, ...current].slice(0, 12)

  try {
    window.localStorage.setItem(storageKey(spaceSlug), JSON.stringify(next))
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { spaceSlug } }))
  } catch {
    // ignore storage failures
  }

  return !exists
}

export function subscribeFavoriteProjects(listener: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener)
    window.removeEventListener('storage', listener)
  }
}
