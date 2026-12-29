import { getAuthToken, updateAuthToken } from 'utils/auth'
import { ApiError, apiV2 } from 'utils/request'
import {
  normalizeLoginResponse,
  normalizeUserAccount,
  type LoginResponseData,
  type LoginStage,
  type UserAccountDto,
} from './account'

export interface MfaEnrollmentSetupDto {
  factorType: string
  manualEntryKey: string
  otpAuthUri: string
  issuer: string
  accountName: string
}

export interface MfaEnrollmentConfirmData {
  stage: LoginStage
  factorType: string
  accessToken: string
  expiresAtUtc: string
  userAccount: UserAccountDto
  recoveryCodes: string[]
}

export interface MfaStatusDto {
  enabled: boolean
  factorType: string | null
  enabledAt: string | null
  unusedRecoveryCodeCount: number
  requiredByPolicy: boolean
}

export interface RotateRecoveryCodesData {
  recoveryCodes: string[]
}

export interface AuthenticationSettingsDto {
  requireTwoFactor: boolean
  twoFactorPolicyVersion: number
  twoFactorEnforcedAt: string | null
  masterKeyReady: boolean
  callerMfaEnabled: boolean
  enrolledUserCount: number
  totalInteractiveUserCount: number
  supportedFactorTypes: string[]
  includedUserIds: number[]
  excludedUserIds: number[]
}

export interface CompleteMfaPasswordChallengeCommand {
  challengeToken: string
  newPassword: string
}

export interface StartMfaChallengeEnrollmentCommand {
  challengeToken: string
  factorType?: string
}

export interface ConfirmMfaChallengeEnrollmentCommand {
  challengeToken: string
  code: string
}

export type VerifyMfaChallengeCommand =
  | { challengeToken: string; code: string; recoveryCode?: never }
  | { challengeToken: string; recoveryCode: string; code?: never }

export interface UpdateAuthenticationSettingsCommand {
  requireTwoFactor: boolean
  includedUserIds?: number[] | null
  excludedUserIds?: number[] | null
  expectedPolicyVersion?: number | null
  operatorVerificationCode: string
}

export interface StartMyMfaEnrollmentCommand {
  currentPassword: string
  factorType?: string
}

export interface ConfirmMyMfaEnrollmentCommand {
  code: string
}

export interface DisableMyMfaCommand {
  currentPassword: string
  code: string
}

export interface RotateMyRecoveryCodesCommand {
  currentPassword: string
  code: string
}

export interface ResetUserMfaCommand {
  operatorVerificationCode: string
}

function ensureSignedIn() {
  if (!getAuthToken()) throw new ApiError('Not authenticated', 401)
}

function normalizeEnrollmentConfirm(raw: any): MfaEnrollmentConfirmData {
  return {
    stage: (raw?.stage ?? 'authenticated') as LoginStage,
    factorType: String(raw?.factorType ?? 'totp'),
    accessToken: String(raw?.accessToken ?? ''),
    expiresAtUtc: String(raw?.expiresAtUtc ?? ''),
    userAccount: normalizeUserAccount(raw?.userAccount),
    recoveryCodes: Array.isArray(raw?.recoveryCodes) ? raw.recoveryCodes.map(String) : [],
  }
}

// ── Anonymous login challenge endpoints (never attach Bearer token, never trigger global 401 logout) ──

export async function completeMfaPasswordChallenge(
  command: CompleteMfaPasswordChallengeCommand,
): Promise<LoginResponseData> {
  const data = await apiV2.post<LoginResponseData, CompleteMfaPasswordChallengeCommand>(
    '/v2/mfa-challenges/password/complete',
    command,
    { skipAuth: true },
  )
  return normalizeLoginResponse(data)
}

export async function startMfaChallengeEnrollment(
  command: StartMfaChallengeEnrollmentCommand,
): Promise<MfaEnrollmentSetupDto> {
  return apiV2.post<MfaEnrollmentSetupDto, { challengeToken: string; factorType: string }>(
    '/v2/mfa-challenges/enrollment/start',
    {
      challengeToken: command.challengeToken,
      factorType: command.factorType ?? 'totp',
    },
    { skipAuth: true },
  )
}

export async function confirmMfaChallengeEnrollment(
  command: ConfirmMfaChallengeEnrollmentCommand,
): Promise<MfaEnrollmentConfirmData> {
  const data = await apiV2.post<MfaEnrollmentConfirmData, ConfirmMfaChallengeEnrollmentCommand>(
    '/v2/mfa-challenges/enrollment/confirm',
    command,
    { skipAuth: true },
  )
  return normalizeEnrollmentConfirm(data)
}

export async function verifyMfaChallenge(
  command: VerifyMfaChallengeCommand,
): Promise<LoginResponseData> {
  const payload =
    'recoveryCode' in command && command.recoveryCode !== undefined
      ? { challengeToken: command.challengeToken, recoveryCode: command.recoveryCode }
      : { challengeToken: command.challengeToken, code: command.code }

  const data = await apiV2.post<LoginResponseData, typeof payload>(
    '/v2/mfa-challenges/verify',
    payload,
    { skipAuth: true },
  )
  return normalizeLoginResponse(data)
}

function normalizeUserIdList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return []
  return Array.from(
    new Set(
      raw
        .map((item) => Number(item))
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ).sort((a, b) => a - b)
}

function normalizeAuthenticationSettings(raw: any): AuthenticationSettingsDto {
  return {
    requireTwoFactor: Boolean(raw?.requireTwoFactor),
    twoFactorPolicyVersion: Number(raw?.twoFactorPolicyVersion ?? 0),
    twoFactorEnforcedAt: typeof raw?.twoFactorEnforcedAt === 'string' && raw.twoFactorEnforcedAt ? raw.twoFactorEnforcedAt : null,
    masterKeyReady: Boolean(raw?.masterKeyReady),
    callerMfaEnabled: Boolean(raw?.callerMfaEnabled),
    enrolledUserCount: Number(raw?.enrolledUserCount ?? 0),
    totalInteractiveUserCount: Number(raw?.totalInteractiveUserCount ?? 0),
    supportedFactorTypes: Array.isArray(raw?.supportedFactorTypes) ? raw.supportedFactorTypes.map(String) : ['totp'],
    includedUserIds: normalizeUserIdList(raw?.includedUserIds),
    excludedUserIds: normalizeUserIdList(raw?.excludedUserIds),
  }
}

// ── Instance authentication policy (AdministerSystem) ────────────────────────────────────────────────

export async function getAuthenticationSettings(): Promise<AuthenticationSettingsDto> {
  ensureSignedIn()
  const data = await apiV2.get<AuthenticationSettingsDto>('/v2/authentication-settings', { noCache: true })
  return normalizeAuthenticationSettings(data)
}

export async function updateAuthenticationSettings(
  command: UpdateAuthenticationSettingsCommand,
): Promise<AuthenticationSettingsDto> {
  ensureSignedIn()
  const data = await apiV2.put<AuthenticationSettingsDto, UpdateAuthenticationSettingsCommand>(
    '/v2/authentication-settings',
    command,
  )
  return normalizeAuthenticationSettings(data)
}

// ── Personal self-service 2FA management (interactive JWT) ───────────────────────────────────────────

export async function getMyMfaStatus(): Promise<MfaStatusDto> {
  ensureSignedIn()
  return apiV2.get<MfaStatusDto>('/v2/users/me/mfa', { noCache: true })
}

export async function startMyMfaEnrollment(
  command: StartMyMfaEnrollmentCommand,
): Promise<MfaEnrollmentSetupDto> {
  ensureSignedIn()
  return apiV2.post<MfaEnrollmentSetupDto, { currentPassword: string; factorType: string }>(
    '/v2/users/me/mfa/enrollment/start',
    {
      currentPassword: command.currentPassword,
      factorType: command.factorType ?? 'totp',
    },
    { checksPassword: true },
  )
}

/**
 * Confirms self-service enrollment and immediately replaces the stored JWT with the upgraded MFA token
 * so subsequent requests are not rejected by `sign_in_version++`.
 */
export async function confirmMyMfaEnrollment(
  command: ConfirmMyMfaEnrollmentCommand,
): Promise<MfaEnrollmentConfirmData> {
  ensureSignedIn()
  const raw = await apiV2.post<MfaEnrollmentConfirmData, ConfirmMyMfaEnrollmentCommand>(
    '/v2/users/me/mfa/enrollment/confirm',
    command,
  )
  const data = normalizeEnrollmentConfirm(raw)
  if (data.accessToken) {
    updateAuthToken(data.accessToken, data.expiresAtUtc)
  }
  return data
}

export async function disableMyMfa(command: DisableMyMfaCommand): Promise<void> {
  ensureSignedIn()
  await apiV2.post<void, DisableMyMfaCommand>('/v2/users/me/mfa/disable', command, { checksPassword: true })
}

export async function rotateMyRecoveryCodes(
  command: RotateMyRecoveryCodesCommand,
): Promise<RotateRecoveryCodesData> {
  ensureSignedIn()
  return apiV2.post<RotateRecoveryCodesData, RotateMyRecoveryCodesCommand>(
    '/v2/users/me/mfa/recovery-codes/rotate',
    command,
    { checksPassword: true },
  )
}

// ── Admin user 2FA reset (UserEdit + interactive JWT) ────────────────────────────────────────────────

export async function resetUserMfa(userId: number, command: ResetUserMfaCommand): Promise<void> {
  ensureSignedIn()
  await apiV2.post<void, ResetUserMfaCommand>(`/v2/users/${userId}/mfa/reset`, command)
}
