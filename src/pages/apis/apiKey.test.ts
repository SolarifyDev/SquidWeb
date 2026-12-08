import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiV2 } from 'utils/request'
import { ALL_API_KEYS, API_KEY_KIND_AI_AGENT, MY_API_KEYS, createApiKey, deleteApiKey, listApiKeys, type ApiKeyItem } from './apiKey'

vi.mock('utils/request', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/request')>()
  return { ...actual, apiV2: { get: vi.fn().mockResolvedValue({ items: [], totalCount: 0 }), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }
})

const PAGE = { skip: 30, take: 30 }

describe('apiKey api', () => {
  afterEach(() => {
    vi.mocked(apiV2.get).mockClear()
  })

  it.each([
    [{ state: 'expiring' as const, expiringWithinDays: 14 }, { state: 'expiring', expiringWithinDays: 14 }],
    [{ state: 'expired' as const, expiringWithinDays: 14 }, { state: 'expired' }],
    [{ expiringWithinDays: 14 }, {}],
    [{ purpose: '  deploy ', userId: 9 }, { purpose: 'deploy', userId: 9 }],
  ])('sends expiringWithinDays only with state=expiring: %j → %j', async (filter, expected) => {
    await listApiKeys(ALL_API_KEYS, PAGE, filter)

    expect(apiV2.get).toHaveBeenCalledWith('/v2/api-keys', { params: { ...PAGE, ...expected } })
  })

  it('lists one owner through their route with paging only', async () => {
    await listApiKeys({ scope: 'user', userId: 9 }, PAGE, { state: 'expired' })
    await listApiKeys(MY_API_KEYS, PAGE)

    expect(apiV2.get).toHaveBeenNthCalledWith(1, '/v2/users/9/api-keys', { params: PAGE })
    expect(apiV2.get).toHaveBeenNthCalledWith(2, '/v2/users/me/api-keys', { params: PAGE })
  })

  it('creates for an owner with the kind in the body', async () => {
    const command = { purpose: 'Claude Code', expiresInDays: 30, kind: API_KEY_KIND_AI_AGENT }

    await createApiKey({ scope: 'user', userId: 9 }, command)

    expect(apiV2.post).toHaveBeenCalledWith('/v2/users/9/api-keys', { purpose: 'Claude Code', expiresInDays: 30, kind: 3 })
  })

  it("deletes from the all-keys view through the key's owner", async () => {
    await deleteApiKey(ALL_API_KEYS, { id: 5, ownerUserId: 9 } as ApiKeyItem)
    await deleteApiKey(MY_API_KEYS, { id: 6, ownerUserId: 1 } as ApiKeyItem)

    expect(apiV2.delete).toHaveBeenNthCalledWith(1, '/v2/users/9/api-keys/5')
    expect(apiV2.delete).toHaveBeenNthCalledWith(2, '/v2/users/me/api-keys/6')
  })
})
