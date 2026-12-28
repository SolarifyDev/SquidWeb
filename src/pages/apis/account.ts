import axios, { AxiosError, type Method } from 'axios'
import {
  getAuthToken,
  getAuthUser,
  handleUnauthorizedSession,
  setAuthSession,
  shouldLogoutOn401,
  signInReasonForErrorKind,
  updateAuthToken,
} from 'utils/auth'
import { ApiError, apiV2, parseRetryAfterHeader, type ApiResponse } from 'utils/request'
import { resolveAuthBaseUrl } from 'utils/apiBase'

export type LoginStage =
  | 'authenticated'
  | 'password-change-required'
  | 'enrollment-required'
  | 'mfa-required'

export interface LoginRequestDto {
  userName: string
  password: string
}

export interface UserAccountDto {
  id: number
  userName: string
  displayName: string
  isSystem: boolean
  isDisabled?: boolean
  isService?: boolean
  createdDate?: string
  createdAtUtc: string
}

export interface LoginResponseData {
  stage: LoginStage
  accessToken: string | null
  expiresAtUtc: string | null
  challengeToken: string | null
  challengeExpiresAtUtc: string | null
  factorType: string | null
  userAccount: UserAccountDto
  mustChangePassword: boolean
}

export interface CurrentUserDto {
  id: number
  userName: string
  displayName: string
  isSystem: boolean
  emailAddress?: string | null
  createdAtUtc?: string
}

export interface ChangePasswordCommand {
  userId: number
  currentPassword?: string | null
  newPassword: string
}

export interface ChangeMyPasswordCommand {
  currentPassword: string
  newPassword: string
}

/** Only the answer to one's own change carries it, and only from a server that ends the sign-ins made before the change. */
export interface ChangePasswordResponseData {
  accessToken?: string | null
  expiresAtUtc?: string | null
}

export interface UpdateUserStatusCommand {
  isDisabled: boolean
}

const AUTH_BASE_URL = resolveAuthBaseUrl()

const AUTH_SUCCESS_CODE = 200

function buildAuthHeaders(includeJson = true) {
  const token = getAuthToken()
  if (!token) throw new ApiError('Not authenticated', 401)

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  }
  if (includeJson) headers['Content-Type'] = 'application/json'
  return headers
}

export function normalizeUserAccount(raw: any): UserAccountDto {
  const created = String(raw?.createdAtUtc ?? raw?.createdDate ?? '').trim()
  return {
    id: Number(raw?.id ?? 0),
    userName: String(raw?.userName ?? raw?.username ?? '').trim(),
    displayName: String(raw?.displayName ?? raw?.name ?? raw?.userName ?? '').trim(),
    isSystem: raw?.isSystem === true,
    isDisabled: raw?.isDisabled === true,
    isService: raw?.isService === true,
    createdDate: created,
    createdAtUtc: created,
  }
}

export function normalizeLoginResponse(raw: any): LoginResponseData {
  return {
    stage: raw?.stage as LoginStage,
    accessToken: typeof raw?.accessToken === 'string' && raw.accessToken ? raw.accessToken : null,
    expiresAtUtc: typeof raw?.expiresAtUtc === 'string' && raw.expiresAtUtc ? raw.expiresAtUtc : null,
    challengeToken: typeof raw?.challengeToken === 'string' && raw.challengeToken ? raw.challengeToken : null,
    challengeExpiresAtUtc:
      typeof raw?.challengeExpiresAtUtc === 'string' && raw.challengeExpiresAtUtc
        ? raw.challengeExpiresAtUtc
        : null,
    factorType: typeof raw?.factorType === 'string' && raw.factorType.trim() ? raw.factorType.trim() : null,
    mustChangePassword: raw?.mustChangePassword === true,
    userAccount: normalizeUserAccount(raw?.userAccount),
  }
}

function normalizeCurrentUser(raw: any): CurrentUserDto {
  return {
    id: Number(raw?.id ?? 0),
    userName: String(raw?.userName ?? raw?.username ?? '').trim(),
    displayName: String(raw?.displayName ?? raw?.name ?? raw?.userName ?? '').trim(),
    isSystem: raw?.isSystem === true,
    emailAddress: raw?.emailAddress ?? raw?.email ?? null,
    createdAtUtc: String(raw?.createdAtUtc ?? raw?.createdDate ?? '').trim() || undefined,
  }
}

async function requestAuth<T = any, D = any>(
  method: Method,
  path: string,
  data?: D,
  authRequired = true,
): Promise<T> {
  try {
    const res = await axios.request<ApiResponse<T>>({
      method,
      url: `${AUTH_BASE_URL}${path}`,
      data,
      timeout: 15000,
      headers: authRequired ? buildAuthHeaders(method !== 'GET' && method !== 'DELETE') : { 'Content-Type': 'application/json' },
    })

    if (res.data.code !== AUTH_SUCCESS_CODE) {
      throw new ApiError(
        res.data.msg || 'Request failed',
        res.data.code,
        res.status,
        res.data,
        parseRetryAfterHeader(res.headers),
      )
    }

    return res.data.data
  } catch (error) {
    const err = error as AxiosError<any>
    if (authRequired && err.response?.status === 401) {
      const body = err.response.data as Record<string, unknown> | null | undefined
      const rawKind = body?.errorKind ?? body?.ErrorKind
      const errorKind = typeof rawKind === 'string' && rawKind.trim() ? rawKind.trim() : null
      if (shouldLogoutOn401(errorKind)) {
        const refused = (err.config?.headers as any)?.Authorization
        const reason = signInReasonForErrorKind(errorKind)
        if (reason) handleUnauthorizedSession(refused, reason)
        else handleUnauthorizedSession(refused)
      }
    }
    if (err.response?.data) {
      const body = err.response.data
      throw new ApiError(
        body.msg || body.message || err.message || 'Request failed',
        Number(body.code ?? err.response.status ?? 500),
        err.response.status,
        body,
        parseRetryAfterHeader(err.response.headers),
      )
    }
    throw error
  }
}

export async function login(request: LoginRequestDto): Promise<LoginResponseData> {
  const data = await requestAuth<LoginResponseData, LoginRequestDto>('POST', '/auth/login', request, false)
  return normalizeLoginResponse(data)
}

// Signing in stays on the legacy auth root (it has no canonical route); the signed-in calls below use their canonical /v2/users routes.
// Like requestAuth, they refuse to start without a token rather than sending an unauthenticated request.
function ensureSignedIn() {
  if (!getAuthToken()) throw new ApiError('Not authenticated', 401)
}

export async function getCurrentUser(): Promise<CurrentUserDto> {
  ensureSignedIn()

  const data = await apiV2.get<any>('/v2/users/me')
  return normalizeCurrentUser(data?.userAccount ?? data?.user ?? data)
}

/**
 * Self-service password change via `/v2/users/me/password`.
 * Immediately replaces the local JWT when the server issues an upgraded token for the new `sign_in_version`.
 */
export async function changeMyPassword(command: ChangeMyPasswordCommand): Promise<ChangePasswordResponseData | null> {
  ensureSignedIn()

  const data = await apiV2.post<ChangePasswordResponseData | null, ChangeMyPasswordCommand>(
    '/v2/users/me/password',
    command,
    { checksPassword: true },
  )
  if (data?.accessToken) {
    updateAuthToken(data.accessToken, data.expiresAtUtc)
  }
  return data ?? null
}

/** Changes a password. One's own change ends every sign-in made before it, so this browser carries on with the one in the answer. */
export async function changePassword(command: ChangePasswordCommand): Promise<void> {
  ensureSignedIn()

  const user = getAuthUser()
  const signIn = await apiV2.post<ChangePasswordResponseData | undefined, ChangePasswordCommand>(
    `/v2/users/${command.userId}/password`,
    command,
    { checksPassword: true },
  )

  if (signIn?.accessToken) setAuthSession(signIn.accessToken, user, { expiresAtUtc: signIn.expiresAtUtc })
}

export async function updateUserStatus(userId: number, command: UpdateUserStatusCommand): Promise<void> {
  ensureSignedIn()

  await apiV2.put<void, UpdateUserStatusCommand>(`/v2/users/${userId}/status`, command)
}
