import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowLeftOutlined,
  ClockCircleOutlined,
  ExclamationCircleFilled,
  EyeInvisibleOutlined,
  EyeOutlined,
  InfoCircleFilled,
  ReloadOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { login, type LoginResponseData, type UserAccountDto } from 'pages/apis/account'
import {
  completeMfaPasswordChallenge,
  confirmMfaChallengeEnrollment,
  startMfaChallengeEnrollment,
  verifyMfaChallenge,
  type MfaEnrollmentConfirmData,
  type MfaEnrollmentSetupDto,
} from 'pages/apis/mfa'
import {
  formatRetryAfterShort,
  isChallengeResetError,
  mfaErrorMessage,
  normalizeRecoveryCode,
  normalizeTotpCode,
  useExpiryCountdown,
  useRateLimitCountdown,
} from 'components/mfa/mfaHelpers'
import { RecoveryCodesPanel } from 'components/mfa/RecoveryCodesPanel'
import { TotpQrSetupPanel } from 'components/mfa/TotpQrSetupPanel'
import {
  clearPendingSignInReason,
  isSignInReason,
  peekPendingSignInReason,
  setAuthSession,
  type SignInReason,
} from 'utils/auth'
import { clearAllReadCaches } from 'utils/readCache'
import squidLogo from 'assets/squid-logo.webp'
import { AntigravityCanvas } from './AntigravityCanvas'

type SignInStep =
  | 'password'
  | 'password-change-required'
  | 'enrollment-required'
  | 'mfa-required'
  | 'recovery-codes-ack'

type VerifyMode = 'totp' | 'recovery'

interface ActiveChallenge {
  token: string
  expiresAtUtc: string | null
  factorType?: string | null
  userAccount: UserAccountDto
}

function readRedirect(search: string): string {
  const params = new URLSearchParams(search)
  const redirect = params.get('redirect')
  if (!redirect || !redirect.startsWith('/') || redirect.startsWith('//')) return '/'
  if (redirect.startsWith('/users/sign-in')) return '/'
  return redirect
}

function readReason(search: string): SignInReason | null {
  const params = new URLSearchParams(search)
  const reason = params.get('reason')
  return isSignInReason(reason) ? reason : null
}

function reasonBannerText(reason: SignInReason | null): string | null {
  if (reason === 'two-factor-required') {
    return 'Two-factor authentication is required by an administrator. Please sign in again to set up or verify your authenticator.'
  }
  if (reason === 'session-revoked') {
    return 'Your previous sign-in session is no longer valid. Please sign in again.'
  }
  if (reason === 'session-expired') {
    return 'Your sign-in session has expired. Please sign in again.'
  }
  return null
}

const INPUT_CLASS =
  'w-full h-11 rounded-[11px] border border-[var(--sq-border-control)] bg-[var(--sq-bg-surface)] px-3.5 text-[14px] text-[var(--sq-text-primary)] placeholder:text-[var(--sq-text-quaternary)] outline-none transition-all duration-150 hover:border-[var(--sq-border-control-hover)] focus:border-[var(--sq-accent)] focus:bg-[var(--sq-bg-surface)] focus:ring-[3px] focus:ring-[var(--sq-accent-ring)]'

const SignInPage = () => {
  const navigate = useNavigate()
  const location = useLocation()

  // Password step state
  const [userName, setUserName] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  // State machine step & ephemeral in-memory challenge state (never persisted to storage or URL)
  const [step, setStep] = useState<SignInStep>('password')
  const [challenge, setChallenge] = useState<ActiveChallenge | null>(null)
  const [infoNotice, setInfoNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Password change challenge step state
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  // Enrollment step state
  const [loadingSetup, setLoadingSetup] = useState(false)
  const [enrollmentSetup, setEnrollmentSetup] = useState<MfaEnrollmentSetupDto | null>(null)
  const [enrollCode, setEnrollCode] = useState('')
  const [setupReloadCount, setSetupReloadCount] = useState(0)

  // Recovery codes acknowledgement step state (holds final JWT in memory until acknowledged)
  const [pendingSession, setPendingSession] = useState<MfaEnrollmentConfirmData | null>(null)

  // TOTP / Recovery verify step state
  const [verifyMode, setVerifyMode] = useState<VerifyMode>('totp')
  const [verifyCode, setVerifyCode] = useState('')
  const [recoveryCode, setRecoveryCode] = useState('')

  const rateLimit = useRateLimitCountdown()
  const challengeExpiry = useExpiryCountdown(
    step === 'password-change-required' || step === 'enrollment-required' || step === 'mfa-required'
      ? challenge?.expiresAtUtc ?? null
      : null,
  )

  const [storedReason] = useState<SignInReason | null>(() => peekPendingSignInReason())

  useEffect(() => {
    clearPendingSignInReason()
  }, [])

  const redirectTo = useMemo(() => readRedirect(location.search), [location.search])
  const initialReasonBanner = useMemo(
    () => reasonBannerText(readReason(location.search) ?? storedReason),
    [location.search, storedReason],
  )

  const resetToPasswordStep = useCallback(
    (errorMessage?: string | null) => {
      setChallenge(null)
      setEnrollmentSetup(null)
      setEnrollCode('')
      setNewPassword('')
      setConfirmPassword('')
      setVerifyCode('')
      setRecoveryCode('')
      setVerifyMode('totp')
      setPendingSession(null)
      setInfoNotice(null)
      setStep('password')
      setError(errorMessage ?? null)
    },
    [],
  )

  const handleLoginStage = useCallback(
    (result: LoginResponseData, options?: { notice?: string | null }) => {
      // Clear plaintext password as soon as the server transitions stages.
      setPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setVerifyCode('')
      setRecoveryCode('')
      setEnrollCode('')
      setError(null)
      setInfoNotice(options?.notice ?? null)

      switch (result.stage) {
        case 'authenticated': {
          if (!result.accessToken) {
            resetToPasswordStep('Sign in could not be completed because no session token was issued.')
            return
          }
          setChallenge(null)
          setEnrollmentSetup(null)
          clearAllReadCaches()
          setAuthSession(
            result.accessToken,
            {
              id: result.userAccount.id,
              userName: result.userAccount.userName,
              displayName: result.userAccount.displayName,
            },
            {
              expiresAtUtc: result.expiresAtUtc,
              mustChangePassword: result.mustChangePassword,
            },
          )
          if (result.mustChangePassword) {
            navigate(`/users/change-password?redirect=${encodeURIComponent(redirectTo)}`, { replace: true })
            return
          }
          navigate(redirectTo, { replace: true })
          return
        }

        case 'password-change-required': {
          if (!result.challengeToken) {
            resetToPasswordStep('Unable to start password change challenge. Please sign in again.')
            return
          }
          setEnrollmentSetup(null)
          setChallenge({
            token: result.challengeToken,
            expiresAtUtc: result.challengeExpiresAtUtc,
            userAccount: result.userAccount,
          })
          setStep('password-change-required')
          return
        }

        case 'enrollment-required': {
          if (!result.challengeToken) {
            resetToPasswordStep('Unable to start two-factor enrollment. Please sign in again.')
            return
          }
          setEnrollmentSetup(null)
          setChallenge({
            token: result.challengeToken,
            expiresAtUtc: result.challengeExpiresAtUtc,
            userAccount: result.userAccount,
          })
          setStep('enrollment-required')
          return
        }

        case 'mfa-required': {
          if (!result.challengeToken) {
            resetToPasswordStep('Unable to start two-factor verification. Please sign in again.')
            return
          }
          setEnrollmentSetup(null)
          setVerifyMode('totp')
          setChallenge({
            token: result.challengeToken,
            expiresAtUtc: result.challengeExpiresAtUtc,
            factorType: result.factorType ?? 'totp',
            userAccount: result.userAccount,
          })
          setStep('mfa-required')
          return
        }

        default: {
          resetToPasswordStep('Unsupported sign-in response from server. Please try again.')
        }
      }
    },
    [navigate, redirectTo, resetToPasswordStep],
  )

  // Start or refresh pending TOTP enrollment when entering enrollment-required.
  // The server reuses a pending secret within its reuse window (~150s) and rotates after expiry,
  // so we always update the QR code and manual entry key from the latest response.
  useEffect(() => {
    if (step !== 'enrollment-required' || !challenge?.token) return

    let cancelled = false
    setLoadingSetup(true)
    setEnrollCode('')
    setError(null)

    startMfaChallengeEnrollment({ challengeToken: challenge.token, factorType: 'totp' })
      .then((setup) => {
        if (!cancelled) setEnrollmentSetup(setup)
      })
      .catch((err) => {
        if (cancelled) return
        rateLimit.applyRateLimitFromError(err)
        if (isChallengeResetError(err)) {
          resetToPasswordStep(mfaErrorMessage(err, 'Your verification session expired. Please sign in again.'))
          return
        }
        setError(mfaErrorMessage(err, 'Failed to load authenticator setup.'))
      })
      .finally(() => {
        if (!cancelled) setLoadingSetup(false)
      })

    return () => {
      cancelled = true
    }
  }, [step, challenge?.token, setupReloadCount, rateLimit.applyRateLimitFromError, resetToPasswordStep])

  const canSubmitPassword =
    userName.trim().length > 0 &&
    password.length > 0 &&
    !submitting &&
    !rateLimit.isRateLimited

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!canSubmitPassword) return

    setSubmitting(true)
    setError(null)
    try {
      const result = await login({
        userName: userName.trim(),
        password,
      })
      handleLoginStage(result)
    } catch (err: unknown) {
      rateLimit.applyRateLimitFromError(err)
      setError(mfaErrorMessage(err, 'Sign in failed. Please check your credentials.'))
    } finally {
      setSubmitting(false)
    }
  }

  const canSubmitPasswordChange =
    challenge != null &&
    newPassword.trim().length >= 6 &&
    confirmPassword.length > 0 &&
    !submitting &&
    !rateLimit.isRateLimited &&
    !challengeExpiry.isExpired

  const handlePasswordChangeSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!challenge || !canSubmitPasswordChange) return
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      const next = await completeMfaPasswordChallenge({
        challengeToken: challenge.token,
        newPassword,
      })
      handleLoginStage(next)
    } catch (err: unknown) {
      rateLimit.applyRateLimitFromError(err)
      if (isChallengeResetError(err)) {
        resetToPasswordStep(mfaErrorMessage(err, 'Your verification session expired. Please sign in again.'))
        return
      }
      setError(mfaErrorMessage(err, 'Failed to update password.'))
    } finally {
      setSubmitting(false)
    }
  }

  const canSubmitEnrollment =
    challenge != null &&
    enrollmentSetup != null &&
    enrollCode.length === 6 &&
    !submitting &&
    !rateLimit.isRateLimited &&
    !challengeExpiry.isExpired

  const handleEnrollmentConfirmSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!challenge || !canSubmitEnrollment) return

    setSubmitting(true)
    setError(null)
    try {
      const confirmed = await confirmMfaChallengeEnrollment({
        challengeToken: challenge.token,
        code: enrollCode,
      })
      if (!confirmed.accessToken) {
        resetToPasswordStep('Two-factor enrollment completed without a session token. Please sign in again.')
        return
      }
      // Immediately scrub challenge token and pending TOTP secret from component memory.
      setChallenge(null)
      setEnrollmentSetup(null)
      setEnrollCode('')
      setInfoNotice(null)
      setPendingSession(confirmed)
      setStep('recovery-codes-ack')
    } catch (err: unknown) {
      rateLimit.applyRateLimitFromError(err)
      if (isChallengeResetError(err)) {
        resetToPasswordStep(mfaErrorMessage(err, 'Your verification session expired. Please sign in again.'))
        return
      }
      setError(mfaErrorMessage(err, 'Invalid verification code.'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleCompleteRecoveryAck = () => {
    if (!pendingSession || !pendingSession.accessToken) {
      resetToPasswordStep('Sign in session is no longer available. Please sign in again.')
      return
    }
    const session = pendingSession
    setPendingSession(null)
    clearAllReadCaches()
    setAuthSession(
      session.accessToken,
      {
        id: session.userAccount.id,
        userName: session.userAccount.userName,
        displayName: session.userAccount.displayName,
      },
      {
        expiresAtUtc: session.expiresAtUtc,
        mustChangePassword: false,
      },
    )
    navigate(redirectTo, { replace: true })
  }

  const canSubmitVerify =
    challenge != null &&
    !submitting &&
    !rateLimit.isRateLimited &&
    !challengeExpiry.isExpired &&
    (verifyMode === 'totp' ? verifyCode.length === 6 : normalizeRecoveryCode(recoveryCode).length > 0)

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!challenge || !canSubmitVerify) return

    setSubmitting(true)
    setError(null)
    try {
      const next =
        verifyMode === 'recovery'
          ? await verifyMfaChallenge({
              challengeToken: challenge.token,
              recoveryCode: normalizeRecoveryCode(recoveryCode),
            })
          : await verifyMfaChallenge({
              challengeToken: challenge.token,
              code: verifyCode,
            })

      const notice =
        verifyMode === 'recovery' && next.stage === 'enrollment-required'
          ? 'Recovery code accepted. Your previous authenticator has been revoked — set up a new authenticator to finish signing in.'
          : null

      handleLoginStage(next, { notice })
    } catch (err: unknown) {
      rateLimit.applyRateLimitFromError(err)
      if (isChallengeResetError(err)) {
        resetToPasswordStep(mfaErrorMessage(err, 'Your verification session expired. Please sign in again.'))
        return
      }
      setError(
        mfaErrorMessage(
          err,
          verifyMode === 'recovery' ? 'Invalid recovery code.' : 'Invalid verification code.',
        ),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const renderChallengeHeaderMeta = () => {
    if (!challenge) return null
    return (
      <div className="mb-4 flex items-center justify-between gap-2 rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-3 py-2 text-xs text-[var(--sq-text-secondary)]">
        <span className="truncate font-medium text-[var(--sq-text-primary)]">
          {challenge.userAccount.displayName || challenge.userAccount.userName}
        </span>
        {challengeExpiry.formatted ? (
          <span
            className={`inline-flex items-center gap-1 tabular-nums flex-shrink-0 ${
              challengeExpiry.isExpired ? 'text-rose-500 font-medium' : 'text-[var(--sq-text-tertiary)]'
            }`}
          >
            <ClockCircleOutlined />
            {challengeExpiry.isExpired ? 'Expired' : `Expires in ${challengeExpiry.formatted}`}
          </span>
        ) : null}
      </div>
    )
  }

  const cardMaxWidth =
    step === 'enrollment-required' || step === 'recovery-codes-ack' ? 'max-w-[448px]' : 'max-w-[408px]'

  const heading =
    step === 'password'
      ? { title: 'Sign in to Squid', subtitle: 'Enter your credentials to access your workspace.' }
      : step === 'password-change-required'
        ? { title: 'Update your password', subtitle: 'Set a new password before finishing sign in.' }
        : step === 'enrollment-required'
          ? { title: 'Set up two-factor auth', subtitle: 'Bind an authenticator app to protect your account.' }
          : step === 'mfa-required'
            ? {
                title: 'Two-factor verification',
                subtitle:
                  verifyMode === 'totp'
                    ? 'Enter the 6-digit code from your authenticator app.'
                    : 'Enter one of your unused one-time recovery codes.',
              }
            : {
                title: 'Save your recovery codes',
                subtitle: 'Keep these codes somewhere safe before entering Squid.',
              }

  return (
    <div className="relative min-h-screen w-full flex flex-col items-center justify-center px-5 py-12 overflow-hidden bg-[var(--sq-bg-canvas)]">
      {/* Interactive 3D Antigravity mouse-following field */}
      <AntigravityCanvas />

      <main className={`relative z-10 w-full ${cardMaxWidth} animate-slide-up`}>
        <div className="rounded-[24px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] shadow-[var(--sq-shadow-modal)] px-8 py-9 sm:px-9 sm:py-10">
          {/* Brand emblem & heading */}
          <div className="flex flex-col items-center text-center mb-7">
            <div className="h-[54px] w-[54px] rounded-[15px] bg-[var(--sq-bg-surface)] border border-[var(--sq-border-hairline)] shadow-[var(--sq-shadow-xs)] flex items-center justify-center mb-5">
              {step === 'password' ? (
                <img src={squidLogo} alt="Squid Deploy" width="34" height="34" className="h-[34px] w-[34px] object-contain" />
              ) : (
                <SafetyCertificateOutlined className="text-[26px] text-[var(--sq-accent-text)]" />
              )}
            </div>
            <h1 className="m-0 text-[24px] font-semibold tracking-[-0.025em] text-[var(--sq-text-primary)] leading-tight">
              {heading.title}
            </h1>
            <p className="mt-2 mb-0 text-[14px] text-[var(--sq-text-tertiary)]">
              {heading.subtitle}
            </p>
          </div>

          {step === 'password' ? (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              {initialReasonBanner ? (
                <div
                  role="status"
                  data-testid="signin-reason-banner"
                  className="flex items-start gap-2.5 rounded-[11px] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900"
                >
                  <InfoCircleFilled className="mt-0.5 flex-shrink-0 text-amber-500" />
                  <span>{initialReasonBanner}</span>
                </div>
              ) : null}

              <div>
                <label htmlFor="signin-username" className="mb-1.5 block text-[13px] font-medium text-[var(--sq-text-secondary)]">
                  Username
                </label>
                <input
                  id="signin-username"
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  autoComplete="username"
                  autoFocus
                  className={INPUT_CLASS}
                  placeholder="name or username"
                />
              </div>

              <div>
                <label htmlFor="signin-password" className="mb-1.5 block text-[13px] font-medium text-[var(--sq-text-secondary)]">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="signin-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    className={`${INPUT_CLASS} pr-10`}
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-md border-0 bg-transparent text-[var(--sq-text-quaternary)] hover:text-[var(--sq-text-primary)] hover:bg-[var(--sq-bg-hover)] transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                  </button>
                </div>
              </div>

              {error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[11px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-700 animate-fade-in"
                >
                  <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
                  <span>{error}</span>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={!canSubmitPassword}
                aria-busy={submitting}
                className="sq-btn sq-btn-loud !mt-6 w-full !h-11 !rounded-[11px] !text-[14px] !font-medium"
              >
                {submitting ? <span className="sq-btn-spinner" aria-hidden /> : null}
                {rateLimit.isRateLimited
                  ? `Try again in ${formatRetryAfterShort(rateLimit.remainingSeconds)}`
                  : submitting
                    ? 'Signing in…'
                    : 'Continue'}
              </button>
            </form>
          ) : null}

          {step === 'password-change-required' ? (
            <form onSubmit={handlePasswordChangeSubmit} className="space-y-4">
              {renderChallengeHeaderMeta()}

              <div>
                <label htmlFor="mfa-new-password" className="mb-1.5 block text-[13px] font-medium text-[var(--sq-text-secondary)]">
                  New password
                </label>
                <input
                  id="mfa-new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  autoFocus
                  className={INPUT_CLASS}
                  placeholder="At least 6 characters"
                />
              </div>

              <div>
                <label htmlFor="mfa-confirm-password" className="mb-1.5 block text-[13px] font-medium text-[var(--sq-text-secondary)]">
                  Confirm new password
                </label>
                <input
                  id="mfa-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  className={INPUT_CLASS}
                  placeholder="Re-enter new password"
                />
              </div>

              {challengeExpiry.isExpired ? (
                <div role="alert" className="flex items-start gap-2.5 rounded-[11px] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900">
                  <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-amber-500" />
                  <span>This verification session has expired. Return to sign in to start again.</span>
                </div>
              ) : null}

              {error ? (
                <div role="alert" className="flex items-start gap-2.5 rounded-[11px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-700">
                  <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
                  <span>{error}</span>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={!canSubmitPasswordChange}
                aria-busy={submitting}
                className="sq-btn sq-btn-loud !mt-6 w-full !h-11 !rounded-[11px] !text-[14px] !font-medium"
              >
                {submitting ? <span className="sq-btn-spinner" aria-hidden /> : null}
                {rateLimit.isRateLimited
                  ? `Try again in ${formatRetryAfterShort(rateLimit.remainingSeconds)}`
                  : submitting
                    ? 'Updating…'
                    : 'Update password & continue'}
              </button>

              <button
                type="button"
                onClick={() => resetToPasswordStep()}
                className="inline-flex w-full items-center justify-center gap-1.5 border-0 bg-transparent py-1.5 text-[13px] text-[var(--sq-text-tertiary)] hover:text-[var(--sq-text-primary)] cursor-pointer"
              >
                <ArrowLeftOutlined className="text-xs" />
                <span>Back to sign in</span>
              </button>
            </form>
          ) : null}

          {step === 'enrollment-required' ? (
            <form onSubmit={handleEnrollmentConfirmSubmit} className="space-y-4">
              {renderChallengeHeaderMeta()}

              {infoNotice ? (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-[11px] border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-[13px] text-sky-700"
                >
                  <InfoCircleFilled className="mt-0.5 flex-shrink-0 text-sky-500" />
                  <span>{infoNotice}</span>
                </div>
              ) : null}

              {loadingSetup ? (
                <div className="py-10 text-center text-sm text-[var(--sq-text-tertiary)]">Preparing authenticator setup…</div>
              ) : enrollmentSetup ? (
                <>
                  <TotpQrSetupPanel
                    setup={enrollmentSetup}
                    code={enrollCode}
                    onCodeChange={setEnrollCode}
                    error={error}
                    rateLimitSeconds={rateLimit.remainingSeconds}
                    disabled={submitting || challengeExpiry.isExpired}
                    inputId="signin-enroll-code"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={submitting || challengeExpiry.isExpired}
                      onClick={() => setSetupReloadCount((count) => count + 1)}
                      className="inline-flex items-center gap-1 border-0 bg-transparent text-xs text-[var(--sq-text-tertiary)] hover:text-[var(--sq-accent-text)] cursor-pointer disabled:opacity-50"
                    >
                      <ReloadOutlined />
                      <span>Refresh QR code</span>
                    </button>
                  </div>
                </>
              ) : error ? (
                <div className="space-y-3">
                  <div role="alert" className="flex items-start gap-2.5 rounded-[11px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-700">
                    <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
                    <span>{error}</span>
                  </div>
                  {!challengeExpiry.isExpired ? (
                    <button
                      type="button"
                      disabled={rateLimit.isRateLimited}
                      onClick={() => setSetupReloadCount((count) => count + 1)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sq-border-control)] bg-[var(--sq-bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--sq-text-primary)] hover:bg-[var(--sq-bg-hover)] cursor-pointer"
                    >
                      <ReloadOutlined />
                      <span>Retry loading QR code</span>
                    </button>
                  ) : null}
                </div>
              ) : null}

              {challengeExpiry.isExpired ? (
                <div role="alert" className="flex items-start gap-2.5 rounded-[11px] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900">
                  <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-amber-500" />
                  <span>This setup session has expired. Return to sign in to start again.</span>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={!canSubmitEnrollment}
                aria-busy={submitting}
                className="sq-btn sq-btn-loud !mt-4 w-full !h-11 !rounded-[11px] !text-[14px] !font-medium"
              >
                {submitting ? <span className="sq-btn-spinner" aria-hidden /> : null}
                {rateLimit.isRateLimited
                  ? `Try again in ${formatRetryAfterShort(rateLimit.remainingSeconds)}`
                  : submitting
                    ? 'Verifying…'
                    : 'Verify & enable 2FA'}
              </button>

              <button
                type="button"
                onClick={() => resetToPasswordStep()}
                className="inline-flex w-full items-center justify-center gap-1.5 border-0 bg-transparent py-1.5 text-[13px] text-[var(--sq-text-tertiary)] hover:text-[var(--sq-text-primary)] cursor-pointer"
              >
                <ArrowLeftOutlined className="text-xs" />
                <span>Back to sign in</span>
              </button>
            </form>
          ) : null}

          {step === 'recovery-codes-ack' && pendingSession ? (
            <RecoveryCodesPanel
              recoveryCodes={pendingSession.recoveryCodes}
              accountName={pendingSession.userAccount.userName}
              confirmLabel="Continue to Squid"
              onConfirm={handleCompleteRecoveryAck}
            />
          ) : null}

          {step === 'mfa-required' ? (
            <form onSubmit={handleVerifySubmit} className="space-y-4">
              {renderChallengeHeaderMeta()}

              {verifyMode === 'totp' ? (
                <div>
                  <label htmlFor="signin-totp-code" className="mb-1.5 block text-[13px] font-medium text-[var(--sq-text-secondary)]">
                    6-digit verification code
                  </label>
                  <input
                    id="signin-totp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={12}
                    autoFocus
                    disabled={submitting || challengeExpiry.isExpired}
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(normalizeTotpCode(e.target.value))}
                    className={`${INPUT_CLASS} font-mono text-[18px] tracking-[0.25em] text-center`}
                    placeholder="000000"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="signin-recovery-code" className="mb-1.5 block text-[13px] font-medium text-[var(--sq-text-secondary)]">
                    Recovery code
                  </label>
                  <input
                    id="signin-recovery-code"
                    type="text"
                    autoComplete="off"
                    autoFocus
                    disabled={submitting || challengeExpiry.isExpired}
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value)}
                    className={`${INPUT_CLASS} font-mono`}
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                  />
                  <p className="mt-1.5 mb-0 text-xs text-[var(--sq-text-tertiary)]">
                    Using a recovery code revokes your current authenticator and requires setting up a new one immediately.
                  </p>
                </div>
              )}

              {challengeExpiry.isExpired ? (
                <div role="alert" className="flex items-start gap-2.5 rounded-[11px] border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] text-amber-900">
                  <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-amber-500" />
                  <span>This verification session has expired. Return to sign in to start again.</span>
                </div>
              ) : null}

              {error ? (
                <div role="alert" className="flex items-start gap-2.5 rounded-[11px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-700">
                  <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
                  <span>{error}</span>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={!canSubmitVerify}
                aria-busy={submitting}
                className="sq-btn sq-btn-loud !mt-5 w-full !h-11 !rounded-[11px] !text-[14px] !font-medium"
              >
                {submitting ? <span className="sq-btn-spinner" aria-hidden /> : null}
                {rateLimit.isRateLimited
                  ? `Try again in ${formatRetryAfterShort(rateLimit.remainingSeconds)}`
                  : submitting
                    ? 'Verifying…'
                    : 'Verify'}
              </button>

              <div className="flex flex-col items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setError(null)
                    setVerifyCode('')
                    setRecoveryCode('')
                    setVerifyMode((prev) => (prev === 'totp' ? 'recovery' : 'totp'))
                  }}
                  className="border-0 bg-transparent text-[13px] font-medium text-[var(--sq-accent-text)] hover:underline cursor-pointer"
                >
                  {verifyMode === 'totp'
                    ? "Can't use your authenticator? Use a recovery code"
                    : 'Use authenticator app code instead'}
                </button>

                <button
                  type="button"
                  onClick={() => resetToPasswordStep()}
                  className="inline-flex items-center justify-center gap-1.5 border-0 bg-transparent py-1 text-[13px] text-[var(--sq-text-tertiary)] hover:text-[var(--sq-text-primary)] cursor-pointer"
                >
                  <ArrowLeftOutlined className="text-xs" />
                  <span>Back to sign in</span>
                </button>
              </div>
            </form>
          ) : null}
        </div>

        <p className="mt-6 mb-0 text-center text-[12px] text-[var(--sq-text-tertiary)] tracking-[0.01em]">
          Squid Deploy · Deployment Automation
        </p>
      </main>
    </div>
  )
}

export default SignInPage
