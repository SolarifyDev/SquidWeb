// Space-scoped in-memory read cache, in-flight GET deduplication, and SWR view snapshots.
// Disabled automatically under Vitest (`MODE === 'test'`) so unit tests stay 100% isolated.

const IS_TEST = import.meta.env.MODE === 'test'
const LOOKUP_TTL_MS = 20_000
const MAX_VIEW_CACHE_ENTRIES = 80

/** Lists that many pages read, as `normalizeApiPath` names them: without `/api` and without the version. */
const CACHEABLE_LOOKUP_PATHS = new Set(['/projects', '/project-groups', '/environments', '/lifecycles', '/channels', '/spaces', '/users/me/permissions'])

interface TimedEntry<T> {
  value: T
  expiresAt: number
}

const lookupCache = new Map<string, TimedEntry<unknown>>()
const inFlightGets = new Map<string, Promise<unknown>>()
const viewCache = new Map<string, unknown>()

export function isReadCacheEnabled(): boolean {
  return !IS_TEST
}

export function isCacheableLookupPath(normalizedPath: string): boolean {
  return CACHEABLE_LOOKUP_PATHS.has(normalizedPath)
}

function stableSerialize(value: unknown): string {
  if (value == null) return ''
  if (typeof value !== 'object') return String(value)
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${k}:${stableSerialize(v)}`).join(',')}}`
}

export function buildGetCacheKey(spaceId: number | null, url: string, params?: unknown): string {
  return `${spaceId ?? 0}|${url}|${stableSerialize(params)}`
}

export function getLookupCache<T>(key: string): T | undefined {
  if (!isReadCacheEnabled()) return undefined
  const entry = lookupCache.get(key)
  if (!entry) return undefined
  if (Date.now() > entry.expiresAt) {
    lookupCache.delete(key)
    return undefined
  }
  return entry.value as T
}

export function setLookupCache<T>(key: string, value: T, ttlMs = LOOKUP_TTL_MS): void {
  if (!isReadCacheEnabled()) return
  lookupCache.set(key, { value, expiresAt: Date.now() + ttlMs })
}

export function getInFlightGet<T>(key: string): Promise<T> | undefined {
  if (!isReadCacheEnabled()) return undefined
  return inFlightGets.get(key) as Promise<T> | undefined
}

export function setInFlightGet<T>(key: string, promise: Promise<T>): void {
  if (!isReadCacheEnabled()) return
  inFlightGets.set(key, promise)
}

export function clearInFlightGet(key: string, promise: Promise<unknown>): void {
  if (inFlightGets.get(key) === promise) inFlightGets.delete(key)
}

/**
 * Synchronous SWR snapshot peek for instant, zero-skeleton page revisits.
 * Pages render cached data immediately on mount and silently revalidate in the background.
 */
export function peekViewCache<T>(key: string): T | undefined {
  if (!isReadCacheEnabled()) return undefined
  if (!viewCache.has(key)) return undefined
  const value = viewCache.get(key) as T
  // Refresh LRU order
  viewCache.delete(key)
  viewCache.set(key, value)
  return value
}

export function writeViewCache<T>(key: string, value: T): void {
  if (!isReadCacheEnabled()) return
  if (viewCache.has(key)) viewCache.delete(key)
  viewCache.set(key, value)
  if (viewCache.size > MAX_VIEW_CACHE_ENTRIES) {
    const oldestKey = viewCache.keys().next().value
    if (oldestKey !== undefined) viewCache.delete(oldestKey)
  }
}

export function invalidateViewCache(prefix?: string): void {
  if (!prefix) {
    viewCache.clear()
    return
  }
  for (const key of viewCache.keys()) {
    if (key.startsWith(prefix)) viewCache.delete(key)
  }
}

/** After any write and on sign-out: the next reads must reach the server, and must not join a read that started before. */
export function clearAllReadCaches(): void {
  lookupCache.clear()
  inFlightGets.clear()
  viewCache.clear()
}
