import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, axiosInstance } from './request'
import { deleteRelease } from 'pages/apis/release'

async function bodyOf(url: string) {
  let sent: unknown
  await axiosInstance.post(url, { id: 1 }, {
    adapter: async (config) => {
      sent = config.data
      return { data: { code: 0, data: null }, status: 200, statusText: 'OK', headers: {}, config }
    },
  })
  return typeof sent === 'string' ? JSON.parse(sent) : sent
}

describe('delete release', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('posts the release and space ids and accepts success without response data', async () => {
    const post = vi.spyOn(axiosInstance, 'post').mockResolvedValue({ data: { code: 200, msg: 'Success' }, status: 200 })
    await expect(deleteRelease({ releaseId: 12, spaceId: 4 })).resolves.toBeUndefined()
    expect(post).toHaveBeenCalledWith('/releases/delete', { releaseId: 12, spaceId: 4 }, undefined)
  })

  it.each([403, 500])('rejects business error %s even when HTTP status is 200', async (code) => {
    vi.spyOn(axiosInstance, 'post').mockResolvedValue({ data: { code, msg: 'Delete failed' }, status: 200 })
    const result = deleteRelease({ releaseId: 12, spaceId: 4 })
    await expect(result).rejects.toBeInstanceOf(ApiError)
    await expect(result).rejects.toMatchObject({ code, message: 'Delete failed' })
  })
})

describe('space id injection', () => {
  beforeEach(() => {
    window.location.hash = '#/Spaces-1/settings'
  })
  afterEach(() => {
    window.location.hash = ''
  })

  it('adds the current space id to a space-scoped request', async () => {
    expect(await bodyOf('/machines/create')).toEqual({ id: 1, spaceId: 1 })
  })

  it.each(['/package-stores/create', '/package-stores/test-settings', '/api/package-stores/list'])('does not add it to the server-wide %s', async (url) => {
    expect(await bodyOf(url)).toEqual({ id: 1 })
  })

  it('treats a different path that merely starts with package-stores as space-scoped', async () => {
    expect(await bodyOf('/package-stores-archive/create')).toEqual({ id: 1, spaceId: 1 })
  })
})
