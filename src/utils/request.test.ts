import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios'
import { handleUnauthorizedSession } from 'utils/auth'
import { fakeApiServer, envelope } from 'utils/fakeApiServer'
import { ApiError, apiV2, axiosInstance, deleteEach, get, getPage, pageWindow } from './request'

vi.mock('utils/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/auth')>()
  return { ...actual, handleUnauthorizedSession: vi.fn() }
})

async function bodyOf(url: string, body: Record<string, unknown> = { id: 1 }) {
  let sent: unknown
  await axiosInstance.post(url, body, {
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

  it('does not add a duplicate space ID to a PascalCase body', async () => {
    expect(await bodyOf('/runbooks/update', { id: 1, SpaceId: 2 })).toEqual({ id: 1, SpaceId: 2 })
  })

  it.each(['/package-stores/create', '/package-stores/test-settings', '/api/package-stores/list'])('does not add it to the server-wide %s', async (url) => {
    expect(await bodyOf(url)).toEqual({ id: 1 })
  })

  it('treats a different path that merely starts with package-stores as space-scoped', async () => {
    expect(await bodyOf('/package-stores-archive/create')).toEqual({ id: 1, spaceId: 1 })
  })

  it.each([
    '/v2/users',
    '/v2/users/me/api-keys',
    '/api/v2/users/7/api-keys',
    '/v2/mfa-challenges/verify',
    '/v2/mfa-challenges/enrollment/start',
    '/v2/authentication-settings',
  ])('scopes a versioned route by its resource: %s stays server-wide', async (url) => {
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

  it('returns the envelope data of a 202 Accepted answer', async () => {
    answer(202, { code: 202, msg: null, data: { id: 21, state: 'Pending' } })

    await expect(apiV2.post('/v2/runbooks/9/runs', { id: 9 })).resolves.toEqual({ id: 21, state: 'Pending' })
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

  it('signs out with two-factor-required reason on 401 TwoFactorRequired', async () => {
    answer(401, { code: 401, msg: 'Two-factor required', errorKind: 'TwoFactorRequired', data: null })

    await expect(apiV2.get('/v2/projects')).rejects.toMatchObject({ code: 401, status: 401 })
    expect(handleUnauthorizedSession).toHaveBeenCalledWith(undefined, 'two-factor-required')
  })

  it('signs out with session-revoked reason on 401 SessionRevoked even when checksPassword is true', async () => {
    answer(401, { code: 401, msg: 'Session revoked', errorKind: 'SessionRevoked', data: null })

    await expect(apiV2.post('/v2/users/me/mfa/disable', {}, { checksPassword: true })).rejects.toMatchObject({ code: 401, status: 401 })
    expect(handleUnauthorizedSession).toHaveBeenCalledWith(undefined, 'session-revoked')
  })

  it('falls back to RFC 9470 WWW-Authenticate header when 401 body omits errorKind', async () => {
    axiosInstance.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      const response = {
        data: '',
        status: 401,
        statusText: '401',
        headers: { 'www-authenticate': 'Bearer error="insufficient_user_authentication", error_description="Two-factor authentication is required"' },
        config,
      }
      throw new AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', config, null, response)
    }) as AxiosAdapter

    await expect(apiV2.get('/v2/projects')).rejects.toBeInstanceOf(AxiosError)
    expect(handleUnauthorizedSession).toHaveBeenCalledWith(undefined, 'two-factor-required')
  })

  it.each(['MfaVerificationFailed', 'MfaChallengeInvalid'])(
    'does not sign out on 401 with errorKind %s',
    async (errorKind) => {
      answer(401, { code: 401, msg: 'Invalid code', errorKind, data: null })

      await expect(apiV2.post('/v2/users/me/mfa/disable', {})).rejects.toMatchObject({ code: 401, status: 401 })
      expect(handleUnauthorizedSession).not.toHaveBeenCalled()
    },
  )

  it('does not attach Authorization or sign out when skipAuth is true', async () => {
    let receivedAuth: unknown
    axiosInstance.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      receivedAuth = config.headers?.Authorization
      const response = {
        data: { code: 401, msg: 'Challenge invalid', errorKind: 'MfaChallengeInvalid', data: null },
        status: 401,
        statusText: '401',
        headers: {},
        config,
      }
      throw new AxiosError('Request failed with status code 401', 'ERR_BAD_REQUEST', config, null, response)
    }) as AxiosAdapter

    await expect(apiV2.post('/v2/mfa-challenges/verify', { challengeToken: 't', code: '123456' }, { skipAuth: true }))
      .rejects.toMatchObject({ code: 401, status: 401 })
    expect(receivedAuth).toBeUndefined()
    expect(handleUnauthorizedSession).not.toHaveBeenCalled()
  })

  it('captures Retry-After header seconds on 429 rate-limit errors', async () => {
    axiosInstance.defaults.adapter = (async (config: InternalAxiosRequestConfig) => {
      const response = {
        data: { code: 429, msg: 'Rate limited', errorKind: 'MfaRateLimited', data: null },
        status: 429,
        statusText: '429',
        headers: { 'retry-after': '45' },
        config,
      }
      throw new AxiosError('Request failed with status code 429', 'ERR_BAD_REQUEST', config, null, response)
    }) as AxiosAdapter

    const error = await apiV2.post('/v2/mfa-challenges/verify', {}, { skipAuth: true }).catch((caught) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 429, status: 429, retryAfterSeconds: 45 })
  })

  it.each([
    ['keeps the session when the answer is about the password', { code: 401, msg: 'Current password is incorrect', data: null }, 0],
    ['ends it when the sign-in is refused, which has no body', '', 1],
    ['ends it when something in front of the server refuses', '<html>401</html>', 1],
  ])('on a call that checks a password, a 401 %s', async (_, body, ended) => {
    answer(401, body)

    await expect(apiV2.post('/v2/users/7/password', {}, { checksPassword: true })).rejects.toThrow()
    expect(handleUnauthorizedSession).toHaveBeenCalledTimes(ended)
  })

  it('names the sign-in the refused request was sent with, whatever the browser holds by then', async () => {
    answer(401, '')

    await expect(axiosInstance.get('/v2/users/me', { headers: { Authorization: 'Bearer sent-with' } })).rejects.toBeInstanceOf(AxiosError)
    expect(handleUnauthorizedSession).toHaveBeenCalledWith('Bearer sent-with')
  })

  it('leaves legacy calls rejecting with the raw axios error on a non-2xx answer', async () => {
    answer(400, { code: 400, msg: 'Bad', data: null })

    await expect(get('/machines/list')).rejects.toBeInstanceOf(AxiosError)
  })
})

describe('canonical success statuses', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('returns the created resource of a 201 answer', async () => {
    server = fakeApiServer({ status: 201, body: envelope({ id: 7 }, 201) })

    await expect(apiV2.post('/v2/projects', {})).resolves.toEqual({ id: 7 })
  })

  it('resolves a 204 answer without a body as undefined', async () => {
    server = fakeApiServer({ status: 204, body: '' })

    await expect(apiV2.delete('/v2/projects/7')).resolves.toBeUndefined()
  })

  it('resolves getOrNull as null on a 404, as the legacy read answered empty data', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Not found') })

    await expect(apiV2.getOrNull('/v2/projects/7')).resolves.toBeNull()
  })

  it('still rejects getOrNull on any other failure', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(apiV2.getOrNull('/v2/projects/7')).rejects.toMatchObject({ code: 403, status: 403, message: 'Permission denied' })
  })
})

describe('canonical paging', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it.each([
    [1, 50, { skip: 0, take: 50 }],
    [3, 20, { skip: 40, take: 20 }],
    [0, 20, { skip: 0, take: 20 }],
  ])('turns page %i of %i into %j', (pageIndex, pageSize, expected) => {
    expect(pageWindow(pageIndex, pageSize)).toEqual(expected)
  })

  it('reads a window of at most 500 rows in one request, with the filters', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [{ id: 1 }], totalCount: 1 }) })

    await expect(getPage('/v2/projects', { skip: 0, take: 50 }, { keyword: 'web' })).resolves.toEqual({ items: [{ id: 1 }], totalCount: 1 })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/projects', params: { keyword: 'web', skip: 0, take: 50 }, data: undefined }])
  })

  it('reads a window wider than 500 rows as consecutive requests and joins them', async () => {
    const first = Array.from({ length: 500 }, (_, i) => ({ id: i }))
    server = fakeApiServer({ status: 200, body: envelope({ items: first, totalCount: 620 }) }, { status: 200, body: envelope({ items: [{ id: 500 }], totalCount: 620 }) })

    const page = await getPage('/v2/environments', { skip: 0, take: 1000 })

    expect(server.sent.map((request) => request.params)).toEqual([{ skip: 0, take: 500 }, { skip: 500, take: 500 }])
    expect(page.items).toHaveLength(501)
    expect(page.totalCount).toBe(620)
  })

  it('stops once a page comes back short', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [{ id: 1 }], totalCount: 1 }) })

    await getPage('/v2/environments', { skip: 0, take: 1000 })

    expect(server.sent).toHaveLength(1)
  })

  it('rejects with the envelope error of a refused page', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Take must be at most 500') })

    await expect(getPage('/v2/environments', { skip: 0, take: 10 })).rejects.toMatchObject({ code: 400, message: 'Take must be at most 500' })
  })
})

describe('canonical delete of several ids', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('deletes each id through its own route and reports the 404s as failIds', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ failIds: [] }) }, { status: 404, body: envelope({ failIds: [2] }, 404, 'Not found: 2') })

    await expect(deleteEach([1, 2], (id) => `/v2/projects/${id}`)).resolves.toEqual({ failIds: [2] })
    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['DELETE /v2/projects/1', 'DELETE /v2/projects/2'])
  })

  it('rejects on any other failure', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'In use') })

    await expect(deleteEach([1], (id) => `/v2/projects/${id}`)).rejects.toMatchObject({ code: 409, message: 'In use' })
  })
})
