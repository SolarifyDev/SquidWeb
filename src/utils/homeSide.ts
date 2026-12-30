import { getAuthUser } from './auth'

export type HomeSide = 'apps' | 'deploy'

// Per space too: a space opened for the first time chooses by what it holds.
const storageKey = (spaceId: number) => `squid:homeSide:${getAuthUser()?.id ?? 0}:${spaceId}`

export function getHomeSide(spaceId: number): HomeSide | null {
  try {
    const side = localStorage.getItem(storageKey(spaceId))

    return side === 'apps' || side === 'deploy' ? side : null
  } catch {
    return null
  }
}

export function rememberHomeSide(spaceId: number, side: HomeSide): void {
  try {
    localStorage.setItem(storageKey(spaceId), side)
  } catch {
    // Ignore storage failures (private mode, quota exceeded).
  }
}
