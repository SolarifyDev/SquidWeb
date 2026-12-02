import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import { handleUnauthorizedSession } from 'utils/auth'
import { ApiError, apiV2, axiosInstance, get } from './request'

vi.mock('utils/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/auth')>()
  return { ...actual, handleUnauthorizedSession: vi.fn() }
})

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

  it.each(['/v2/users', '/v2/users/me/api-keys', '/api/v2/users/7/api-keys'])('scopes a versioned route by its resource: %s stays server-wide', async (url) => {
    expect(await bodyOf(url)).toEqual({ id: 1 })
  })
})

describe('canonical (v2) requests', () => {
  const originalAdapter = axiosInstance.defaults.adapter

  function answer(status: number, data: unknown) {
    axiosInstance.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      const response = { data, status, statusText: String(status), headers: {}, config }
      if (status >= 200 && status < 300) return response
      throw new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', config, null, response)
    }) as AxiosAdapter
  }

  afterEach(() => {
    axiosInstance.defaults.adapter = originalAdapter
    vi.mocked(handleUnauthorizedSession).mockClear()
  })

  it('returns the envelope data of a 2xx answer', async () => {
    answer(200, { code: 200, msg: null, data: { items: [{ id: 1 }], totalCount: 1 } })

    await expect(apiV2.get('/v2/api-keys')).resolves.toEqual({ items: [{ id: 1 }], totalCount: 1 })
  })

  it('turns a 4xx answer carrying the envelope into an ApiError with its code, message and field errors', async () => {
    const body = { code: 400, msg: 'Validation failed', data: null, fieldErrors: [{ field: 'Purpose', message: 'Required' }] }
    answer(400, body)

    const error = await apiV2.post('/v2/users/me/api-keys', {}).catch((caught) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ message: 'Validation failed', code: 400, status: 400, raw: body })
  })

  it('keeps a 403 envelope readable, missing permission included', async () => {
    answer(403, { code: 403, msg: 'Permission denied', data: null, missingPermission: 'UserEdit' })

    const error = await apiV2.delete('/v2/users/7/api-keys/3').catch((caught) => caught)

    expect(error).toMatchObject({ code: 403, status: 403 })
    expect((error as ApiError).raw).toMatchObject({ missingPermission: 'UserEdit' })
  })

  it('still rejects a 2xx answer whose envelope code is a failure', async () => {
    answer(200, { code: 409, msg: 'Bootstrap keys cannot be deleted', data: null })

    await expect(apiV2.delete('/v2/users/me/api-keys/1')).rejects.toMatchObject({ code: 409, status: 200 })
  })

  it('passes a network error through unchanged', async () => {
    axiosInstance.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      throw new AxiosError('Network Error', 'ERR_NETWORK', config)
    }) as AxiosAdapter

    const error = await apiV2.get('/v2/api-keys').catch((caught) => caught)

    expect(error).not.toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ message: 'Network Error', code: 'ERR_NETWORK' })
  })

  it('passes a non-envelope error body through unchanged', async () => {
    answer(502, '<html>Bad gateway</html>')

    await expect(apiV2.get('/v2/api-keys')).rejects.toBeInstanceOf(AxiosError)
  })

  it('ends the session exactly once on a 401', async () => {
    answer(401, { code: 401, msg: 'Unauthorized', data: null })

    await expect(apiV2.get('/v2/users/me/api-keys')).rejects.toMatchObject({ code: 401, status: 401 })
    expect(handleUnauthorizedSession).toHaveBeenCalledTimes(1)
  })

  it('leaves legacy calls rejecting with the raw axios error on a non-2xx answer', async () => {
    answer(400, { code: 400, msg: 'Bad', data: null })

    await expect(get('/machines/list')).rejects.toBeInstanceOf(AxiosError)
  })
})
