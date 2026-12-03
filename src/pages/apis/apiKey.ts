import { apiV2, type PagedResult } from 'utils/request'

export const API_KEY_KIND_USER = 1
export const API_KEY_KIND_BOOTSTRAP = 2
export const API_KEY_KIND_AI_AGENT = 3

export interface ApiKeyItem {
  id: number
  ownerUserId: number
  ownerDisplayName: string
  ownerIsServiceAccount: boolean
  purpose: string
  /** `API-H0G4` for newer keys, four characters for older ones; never the key itself. */
  hint: string
  /** The server's `ApiKeyKind`, sent as a number: 1 = a user's key, 2 = a tentacle bootstrap key (cannot be deleted here), 3 = an AI agent's key. */
  kind: number
  createdDate: string
  expiresAt: string | null
  lastUsedAt: string | null
  isExpired: boolean
}

/** The create answer: the new key's row plus the raw key, which the server returns this one time only. */
export interface CreatedApiKey extends ApiKeyItem {
  apiKey: string
}

/** At most one of `expiresAt` / `expiresInDays`; neither means the key never expires. */
export interface CreateApiKeyCommand {
  purpose: string
  expiresAt?: string | null
  expiresInDays?: number | null
  /** `API_KEY_KIND_USER` (the server's default when absent) or `API_KEY_KIND_AI_AGENT`; fixed once the key exists. */
  kind?: number
}

/** Whose keys a list shows and where create/delete go: the signed-in user, one user, or every user's keys. */
export type ApiKeySource = { scope: 'me' } | { scope: 'user'; userId: number } | { scope: 'all' }

/** The sources a key can be created for (the all-keys view has no single owner to create for). */
export type ApiKeyOwnerSource = Exclude<ApiKeySource, { scope: 'all' }>

export const MY_API_KEYS: ApiKeyOwnerSource = { scope: 'me' }
export const ALL_API_KEYS: ApiKeySource = { scope: 'all' }

export type ApiKeyState = 'active' | 'expired' | 'expiring'

export interface ApiKeyPage {
  skip: number
  take: number
}

/** Filters only the all-keys list understands; a per-user list ignores them. */
export interface ApiKeyFilter {
  purpose?: string
  userId?: number
  state?: ApiKeyState
  expiringWithinDays?: number
}

function ownerSegment(source: ApiKeyOwnerSource) {
  return source.scope === 'me' ? 'me' : String(source.userId)
}

function filterParams(filter: ApiKeyFilter) {
  return {
    ...(filter.purpose?.trim() ? { purpose: filter.purpose.trim() } : {}),
    ...(filter.userId != null ? { userId: filter.userId } : {}),
    ...(filter.state ? { state: filter.state } : {}),
    ...(filter.state === 'expiring' && filter.expiringWithinDays != null ? { expiringWithinDays: filter.expiringWithinDays } : {}),
  }
}

export function listApiKeys(source: ApiKeySource, page: ApiKeyPage, filter: ApiKeyFilter = {}): Promise<PagedResult<ApiKeyItem>> {
  if (source.scope === 'all') return apiV2.get('/v2/api-keys', { params: { ...page, ...filterParams(filter) } })

  return apiV2.get(`/v2/users/${ownerSegment(source)}/api-keys`, { params: page })
}

export function createApiKey(source: ApiKeyOwnerSource, command: CreateApiKeyCommand): Promise<CreatedApiKey> {
  return apiV2.post(`/v2/users/${ownerSegment(source)}/api-keys`, command)
}

/** In the all-keys view a key is deleted through its owner's route. */
export function deleteApiKey(source: ApiKeySource, key: ApiKeyItem): Promise<void> {
  const owner: ApiKeyOwnerSource = source.scope === 'all' ? { scope: 'user', userId: key.ownerUserId } : source

  return apiV2.delete(`/v2/users/${ownerSegment(owner)}/api-keys/${key.id}`)
}
