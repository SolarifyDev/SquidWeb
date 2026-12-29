import axios, {
  AxiosInstance,
  AxiosRequestConfig,
  AxiosResponse,
  AxiosError,
} from 'axios'
import type { LoadingStats } from './loadingProgress'
import {
  buildGetCacheKey,
  clearAllReadCaches,
  clearInFlightGet,
  getInFlightGet,
  getLookupCache,
  isCacheableLookupPath,
  isReadCacheEnabled,
  setInFlightGet,
  setLookupCache,
} from './readCache'
import {
  extractUnauthorizedInfo,
  getAuthToken,
  handleUnauthorizedSession,
  isAuthenticated,
  shouldLogoutOn401,
} from 'utils/auth'
import { resolveApiBaseUrl } from 'utils/apiBase'

const API_BASE_URL = resolveApiBaseUrl()
const CURRENT_SPACE_ID_KEY = 'CURRENT_SPACE_ID'
const SPACE_ID_HEADER = 'X-Space-Id'
const SPACE_ROUTE_PATTERN = /^\/Spaces-(\d+)(?:\/|$)/i
const SPACE_ID_PARAM = 'spaceId'

// 创建 axios 实例
const instance: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
})

// 进行中的请求计数 + 订阅（供顶部进度条等全局 loading 指示使用）
// Cumulative request telemetry for the top progress bar. `started`/`settled` never reset, so a
// subscriber can take its own baseline and derive real per-navigation progress; `inFlight` alone
// cannot do that, because it returns to zero between a page's request waves.
const inFlightStats: LoadingStats = { inFlight: 0, started: 0, settled: 0 }
type InFlightListener = (stats: LoadingStats) => void
const inFlightListeners = new Set<InFlightListener>()

/** Marks a config we actually counted, so start and settle stay symmetric by construction. */
const COUNTED_FLAG = '__squidLoadingCounted'

function emitInFlight() {
  const snapshot = { ...inFlightStats }
  for (const listener of inFlightListeners) listener(snapshot)
}

function notifyRequestStarted() {
  inFlightStats.inFlight += 1
  inFlightStats.started += 1
  emitInFlight()
}

function notifyRequestSettled() {
  inFlightStats.inFlight = Math.max(0, inFlightStats.inFlight - 1)
  inFlightStats.settled += 1
  emitInFlight()
}

export function subscribeInFlight(listener: InFlightListener) {
  inFlightListeners.add(listener)
  listener({ ...inFlightStats })
  return () => {
    inFlightListeners.delete(listener)
  }
}

function readPersistedSpaceId() {
  try {
    const raw = window.localStorage.getItem(CURRENT_SPACE_ID_KEY)
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  } catch {
    return null
  }
}

function persistSpaceId(spaceId: number) {
  try {
    window.localStorage.setItem(CURRENT_SPACE_ID_KEY, String(spaceId))
  } catch {
    // ignore storage failures
  }
}

export function getCurrentSpaceId() {
  try {
    const hash = window.location.hash || ''
    const hashPath = hash.startsWith('#') ? hash.slice(1).split('?')[0] : ''
    const pathname = hashPath || window.location.pathname || ''
    const match = pathname.match(SPACE_ROUTE_PATTERN)
    if (match) {
      const parsed = Number(match[1])
      if (Number.isFinite(parsed) && parsed > 0) {
        persistSpaceId(parsed)
        return parsed
      }
    }
    return readPersistedSpaceId()
  } catch {
    return null
  }
}

function extractApiPath(url?: string) {
  if (!url) return ''
  if (/^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url)
      return parsed.pathname
    } catch {
      return url
    }
  }
  const [pathname] = url.split('?')
  return pathname.startsWith('/') ? pathname : `/${pathname}`
}

// A version segment (`/v2/users/...`) does not change what the route is about, so scope it by the resource after it.
const API_VERSION_PREFIX = /^\/v\d+(?=\/)/i

function normalizeApiPath(url?: string) {
  const path = extractApiPath(url)
  if (!path) return ''
  const unprefixed = path.startsWith('/api/') ? path.slice(4) : path
  return unprefixed.replace(API_VERSION_PREFIX, '')
}

function isSystemScopedApiPath(path: string) {
  if (!path) return true
  if (path.startsWith('/spaces') || path.startsWith('/space')) return true
  if (path.startsWith('/users')) return true
  if (path.startsWith('/userroles') || path.startsWith('/user-roles')) return true
  if (path.startsWith('/teams')) return true
  if (path === '/package-stores' || path.startsWith('/package-stores/')) return true
  if (path.startsWith('/permissions')) return true
  if (path.startsWith('/auth')) return true
  if (path === '/mfa-challenges' || path.startsWith('/mfa-challenges/')) return true
  if (path === '/authentication-settings' || path.startsWith('/authentication-settings/')) return true
  if (/^\/tasks(?:\/)?$/.test(path)) return true
  if (/^\/tasks\/\d+\/interruptions(?:\/)?$/i.test(path)) return false
  if (path.startsWith('/tasks/')) return true
  return false
}

function shouldInjectSpaceId(path: string) {
  return !isSystemScopedApiPath(path)
}

function readSpaceIdParam(data: unknown) {
  if (data instanceof URLSearchParams) return data.get(SPACE_ID_PARAM) ?? data.get('SpaceId')
  if (!data || typeof data !== 'object') return undefined
  return Object.entries(data).find(([key, value]) => key.toLowerCase() === 'spaceid' && value != null)?.[1]
}

function positiveSpaceId(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

function appendSpaceIdToBody(data: unknown, spaceId: number) {
  if (data == null) return { [SPACE_ID_PARAM]: spaceId }
  if (data instanceof FormData || data instanceof URLSearchParams) return data
  if (typeof data === 'object' && !Array.isArray(data)) {
    const nextBody = data as Record<string, unknown>
    if (readSpaceIdParam(nextBody) != null) return nextBody
    const withoutSpace = Object.fromEntries(Object.entries(nextBody).filter(([key]) => key.toLowerCase() !== 'spaceid'))
    return { ...withoutSpace, [SPACE_ID_PARAM]: spaceId }
  }
  return data
}

/**
 * The headers every API request carries (bearer token, current space), for callers that cannot go through axios, such as a
 * streaming `fetch`. Kept next to the request interceptor so the two cannot drift apart.
 */
export function buildAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {}
  const token = isAuthenticated() ? getAuthToken() : null
  const spaceId = getCurrentSpaceId()

  if (token) headers.Authorization = `Bearer ${token}`
  if (spaceId != null) headers[SPACE_ID_HEADER] = String(spaceId)

  return headers
}

// 请求拦截：自动注入 token
instance.interceptors.request.use(
  (config) => {
    const skipAuth = Boolean((config as RequestConfig).skipAuth)
    const token = !skipAuth && isAuthenticated() ? getAuthToken() : null

    if (token) {
      if (!config.headers) {
        config.headers = {} as any
      }
      ;(config.headers as any).Authorization = `Bearer ${token}`
    }

    const method = String(config.method ?? 'get').toLowerCase()
    const path = normalizeApiPath(config.url)
    const scoped = shouldInjectSpaceId(path)
    const currentSpaceId = getCurrentSpaceId()
    const requestSpaceId = positiveSpaceId(config.headers.get(SPACE_ID_HEADER))
      ?? (scoped ? positiveSpaceId(readSpaceIdParam(config.params)) ?? positiveSpaceId(readSpaceIdParam(config.data)) : null)
      ?? currentSpaceId

    if (requestSpaceId != null) {
      config.headers.set(SPACE_ID_HEADER, String(requestSpaceId), false)
    }

    if (
      requestSpaceId != null
      && scoped
      && !(config as RequestConfig).skipSpaceIdInjection
      && (method === 'post' || method === 'put' || method === 'patch')
    ) {
      config.data = appendSpaceIdToBody(config.data, requestSpaceId)
    }

    if (!(config as any).silentLoading) {
      ;(config as any)[COUNTED_FLAG] = true
      notifyRequestStarted()
    }

    return config
  },
  (error: AxiosError) => {
    return Promise.reject(error)
  },
)

/** Whether a 401 means a wrong password. The route answers that itself, in an envelope; a refused sign-in gets a 401 without one. */
function isWrongPassword(error: AxiosError) {
  return (error.config as RequestConfig | undefined)?.checksPassword === true && isEnvelope(error.response?.data)
}

/** A write that failed may still have reached the server, so it drops the cached reads too. */
function dropReadsAfterWrite(config?: AxiosRequestConfig) {
  if (config && String(config.method ?? 'get').toLowerCase() !== 'get') clearAllReadCaches()
}

// 响应拦截：目前只透传错误，你可以在这里做全局错误提示、401 处理等
instance.interceptors.response.use(
  (response) => {
    if ((response.config as any)?.[COUNTED_FLAG]) notifyRequestSettled()
    dropReadsAfterWrite(response.config)
    return response
  },
  (error: AxiosError) => {
    if ((error.config as any)?.[COUNTED_FLAG]) notifyRequestSettled()
    dropReadsAfterWrite(error.config)
    const skipAuth = Boolean((error.config as RequestConfig | undefined)?.skipAuth)
    if (error.response?.status === 401 && !skipAuth) {
      const { errorKind, reason } = extractUnauthorizedInfo(error.response.data, error.response.headers)
      if (reason || (!isWrongPassword(error) && shouldLogoutOn401(errorKind))) {
        const headers = error.config?.headers as (Record<string, unknown> & { get?: (name: string) => unknown }) | undefined
        const rawRefused = typeof headers?.get === 'function'
          ? headers.get('Authorization') ?? headers.Authorization
          : headers?.Authorization
        const refused = typeof rawRefused === 'string' && rawRefused ? rawRefused : undefined
        if (reason) handleUnauthorizedSession(refused, reason)
        else handleUnauthorizedSession(refused)
      }
    }
    return Promise.reject(error)
  },
)

export interface ApiResponse<T = any> {
  data: T
  msg: string | null
  code: number
}

// 业务错误类型（code 非成功码时抛出）
export class ApiError extends Error {
  code: number
  status?: number
  raw?: unknown
  retryAfterSeconds?: number

  constructor(message: string, code: number, status?: number, raw?: unknown, retryAfterSeconds?: number) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.raw = raw
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export function parseRetryAfterHeader(headers: unknown): number | undefined {
  if (!headers || typeof headers !== 'object') return undefined
  let raw: unknown
  const headerObj = headers as Record<string, unknown> & { get?: (name: string) => unknown }
  if (typeof headerObj.get === 'function') {
    raw = headerObj.get('retry-after') ?? headerObj.get('Retry-After')
  }
  if (raw == null) {
    for (const [key, value] of Object.entries(headerObj)) {
      if (key.toLowerCase() === 'retry-after') {
        raw = value
        break
      }
    }
  }
  if (raw == null) return undefined
  const text = String(raw).trim()
  if (!text) return undefined
  const numeric = Number(text)
  if (Number.isFinite(numeric) && numeric > 0) return Math.ceil(numeric)
  const parsedDate = Date.parse(text)
  if (Number.isFinite(parsedDate)) {
    const deltaSeconds = Math.ceil((parsedDate - Date.now()) / 1000)
    return deltaSeconds > 0 ? deltaSeconds : undefined
  }
  return undefined
}

const SUCCESS_CODES = new Set([0, 200, 202])

export interface RequestConfig<T = any> extends AxiosRequestConfig<T> {
  // When true, this request is excluded from the global in-flight counter
  // (so it won't drive the top progress bar). Use for component-local loading.
  silentLoading?: boolean
  // Some APIs require spaceId only in the route, query, or multipart body.
  skipSpaceIdInjection?: boolean
  // Bypass the short-lived navigation lookup cache & in-flight deduplication.
  noCache?: boolean
  // Omit the Authorization header and suppress automatic 401 session logout (for anonymous auth/challenge routes).
  skipAuth?: boolean
  // The route also answers 401 for a wrong password. That answer goes to the caller and leaves the person signed in.
  checksPassword?: boolean
}

// 统一处理后端 { data, msg, code } 的响应
function handleBusinessResponse<T>(
  res: AxiosResponse<ApiResponse<T>>,
): T {
  const body = res.data
  if (!SUCCESS_CODES.has(body.code)) {
    throw new ApiError(body.msg || 'Request failed', body.code, res.status, body, parseRetryAfterHeader(res.headers))
  }
  return body.data
}

/** Reads once for everyone who asks for the same thing at the same time, and keeps the shared lists for a moment. */
async function readShared<T>(url: string, config: RequestConfig | undefined, read: () => Promise<T>): Promise<T> {
  if (!isReadCacheEnabled() || config?.noCache || config?.signal || config?.adapter) return read()

  const key = buildGetCacheKey(getCurrentSpaceId(), url, config?.params)
  const known = getLookupCache<T>(key) ?? getInFlightGet<T>(key)

  if (known !== undefined) return known

  const request: Promise<T> = read()
    .then((data) => {
      // A write in the meantime has dropped this read, whose answer may be older than the write.
      if (isCacheableLookupPath(normalizeApiPath(url)) && getInFlightGet(key) === request) setLookupCache(key, data)
      return data
    })
    .finally(() => clearInFlightGet(key, request))

  setInFlightGet(key, request)
  return request
}

// 下面这些方法会返回后端真正的 data（而不是 AxiosResponse 或 {data,msg,code}）
export async function get<T = any>(
  url: string,
  config?: RequestConfig,
): Promise<T> {
  return readShared(url, config, async () => handleBusinessResponse(await instance.get<ApiResponse<T>>(url, config)))
}

export async function post<T = any, D = any>(
  url: string,
  data?: D,
  config?: RequestConfig<D>,
): Promise<T> {
  const res: AxiosResponse<ApiResponse<T>> = await instance.post(url, data, config)
  return handleBusinessResponse(res)
}

export async function put<T = any, D = any>(
  url: string,
  data?: D,
  config?: RequestConfig<D>,
): Promise<T> {
  const res: AxiosResponse<ApiResponse<T>> = await instance.put(url, data, config)
  return handleBusinessResponse(res)
}

export async function del<T = any>(
  url: string,
  config?: RequestConfig,
): Promise<T> {
  const res: AxiosResponse<ApiResponse<T>> = await instance.delete(url, config)
  return handleBusinessResponse(res)
}

/** One page of a list endpoint: the rows asked for, plus how many rows match in all. */
export interface PagedResult<T> {
  items: T[]
  totalCount: number
}

function isEnvelope(body: unknown): body is ApiResponse<unknown> {
  return body != null && typeof body === 'object' && 'code' in body
}

/** A rejection whose response still carries the `{ code, msg }` envelope, as the ApiError a legacy route would throw. */
function envelopeErrorOf(error: unknown): ApiError | null {
  if (!axios.isAxiosError(error)) return null

  const status = error.response?.status
  const body = error.response?.data

  if (!isEnvelope(body)) return null

  return new ApiError(
    body.msg || error.message || 'Request failed',
    Number(body.code ?? status),
    status,
    body,
    parseRetryAfterHeader(error.response?.headers),
  )
}

// A canonical create answers 201 with the created resource in the envelope; async submissions (e.g. Runbook runs) answer 202.
const CANONICAL_SUCCESS_CODES = new Set([0, 200, 201, 202])

/** A canonical answer's data: a 204 (or any empty body) carries none; an envelope must report success in its code. */
function handleCanonicalResponse<T>(res: AxiosResponse<ApiResponse<T>>): T {
  const body = res.data as unknown

  if (res.status === 204 || body == null || body === '') return undefined as T

  if (!isEnvelope(body) || !CANONICAL_SUCCESS_CODES.has(body.code))
    throw new ApiError(
      (body as ApiResponse<T>)?.msg || 'Request failed',
      Number((body as ApiResponse<T>)?.code ?? res.status),
      res.status,
      body,
      parseRetryAfterHeader(res.headers),
    )

  return body.data as T
}

async function canonical<T>(send: () => Promise<AxiosResponse<ApiResponse<T>>>): Promise<T> {
  try {
    return handleCanonicalResponse(await send())
  } catch (error) {
    throw envelopeErrorOf(error) ?? error
  }
}

/** Whether a canonical request was refused with HTTP 404: the resource it names does not exist (or is not in the current space). */
export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

/**
 * Calls for the canonical routes (`/v2/...`). They answer with the real HTTP status (201/204/400/403/404/409) and the same
 * envelope body, so a non-2xx answer becomes the same ApiError a legacy route's HTTP 200 + `code` gives, and pages
 * handle both kinds of route identically. Paths are relative to the `/api` base: `apiV2.get('/v2/api-keys')`.
 * `getOrNull` reads one resource whose missing answer (404) the legacy route gave as empty data, so callers still see `null`.
 */
export const apiV2 = {
  get: <T = any>(url: string, config?: RequestConfig) => readShared(url, config, () => canonical<T>(() => instance.get(url, config))),
  getOrNull: <T = any>(url: string, config?: RequestConfig) => apiV2.get<T>(url, config).catch((error) => { if (isNotFound(error)) return null; throw error }),
  post: <T = any, D = any>(url: string, data?: D, config?: RequestConfig<D>) => canonical<T>(() => instance.post(url, data, config)),
  put: <T = any, D = any>(url: string, data?: D, config?: RequestConfig<D>) => canonical<T>(() => instance.put(url, data, config)),
  delete: <T = any>(url: string, config?: RequestConfig) => canonical<T>(() => instance.delete(url, config)),
}

/** The most rows one canonical list request may ask for (`take`); the server refuses more with a 400. */
export const MAX_PAGE_TAKE = 500

/** A window of rows by offset, the way canonical lists page. */
export interface PageWindow {
  skip: number
  take: number
}

/** The legacy page (1-based `pageIndex`, `pageSize` rows) as the canonical window that covers the same rows. */
export function pageWindow(pageIndex: number, pageSize: number): PageWindow {
  return { skip: (Math.max(1, pageIndex) - 1) * pageSize, take: pageSize }
}

/**
 * Reads a window of a canonical list (`{ items, totalCount }`). A window wider than {@link MAX_PAGE_TAKE} is read as consecutive
 * requests and joined, so a caller asking for 1000 rows still gets them as one result, as the legacy list gave them.
 */
export async function getPage<T>(url: string, range: PageWindow, params: Record<string, unknown> = {}, config?: RequestConfig): Promise<PagedResult<T>> {
  const end = range.skip + range.take
  const items: T[] = []
  let totalCount = 0

  for (let skip = range.skip; skip < end; skip += MAX_PAGE_TAKE) {
    const take = Math.min(MAX_PAGE_TAKE, end - skip)
    const page = await apiV2.get<PagedResult<T>>(url, { ...config, params: { ...params, skip, take } })

    items.push(...(page?.items ?? []))
    totalCount = page?.totalCount ?? 0

    if ((page?.items?.length ?? 0) < take) break
  }

  return { items, totalCount }
}

/** What a legacy bulk delete answered: the ids it could not delete because they were not found. */
export interface DeleteEachResult {
  failIds: number[]
}

/**
 * Deletes each id through its own canonical `DELETE` route, one after the other, and reports the ids the server did not find (404)
 * as `failIds`, the way the legacy bulk delete answered. Any other failure rejects, as it did before.
 */
export async function deleteEach(ids: number[], urlOf: (id: number) => string): Promise<DeleteEachResult> {
  const failIds: number[] = []

  for (const id of ids) {
    try {
      await apiV2.delete(urlOf(id))
    } catch (error) {
      if (!isNotFound(error)) throw error
      failIds.push(id)
    }
  }

  return { failIds }
}

// 如果你有更复杂的场景，可以直接使用这个 axios 实例
export { instance as axiosInstance }

// 默认导出一个简单对象，方便按需解构
export default {
  get,
  post,
  put,
  delete: del,
}
