import { FormEvent, useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Modal, Spin, Switch, Tag, message } from 'antd'
import { CheckCircleFilled, CloseCircleFilled, ExclamationCircleFilled } from '@ant-design/icons'
import {
  getAuthenticationSettings,
  updateAuthenticationSettings,
  type AuthenticationSettingsDto,
} from 'pages/apis/mfa'
import { mfaErrorMessage, normalizeTotpCode, useRateLimitCountdown } from 'components/mfa/mfaHelpers'
import { SelfEnrollMfaModal } from 'components/mfa/SelfEnrollMfaModal'
import { readErrorKind } from 'utils/apiErrors'

export function AuthenticationSettings() {
  const [settings, setSettings] = useState<AuthenticationSettingsDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Confirmation modal state for toggling requireTwoFactor
  const [pendingTarget, setPendingTarget] = useState<boolean | null>(null)
  const [operatorCode, setOperatorCode] = useState('')
  const [saving, setSaving] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  // Inline self-enrollment modal when the admin has not enrolled yet
  const [enrollModalOpen, setEnrollModalOpen] = useState(false)
  const [justEnrolledHint, setJustEnrolledHint] = useState(false)

  const rateLimit = useRateLimitCountdown()

  const loadSettings = useCallback(async () => {
    try {
      setLoadError(null)
      const data = await getAuthenticationSettings()
      setSettings(data)
    } catch (error) {
      setLoadError(mfaErrorMessage(error, 'Failed to load authentication settings.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  const openToggleModal = (nextRequire: boolean) => {
    setPendingTarget(nextRequire)
    setOperatorCode('')
    setModalError(null)
  }

  const closeToggleModal = () => {
    if (saving) return
    setPendingTarget(null)
    setOperatorCode('')
    setModalError(null)
  }

  const canConfirmToggle =
    pendingTarget !== null &&
    operatorCode.length === 6 &&
    !saving &&
    !rateLimit.isRateLimited

  const handleConfirmToggle = async (event?: FormEvent) => {
    event?.preventDefault()
    if (pendingTarget === null || !canConfirmToggle) return

    setSaving(true)
    setModalError(null)
    try {
      const updated = await updateAuthenticationSettings({
        requireTwoFactor: pendingTarget,
        operatorVerificationCode: operatorCode,
      })
      setSettings(updated)
      setPendingTarget(null)
      setOperatorCode('')
      setJustEnrolledHint(false)
      message.success(
        updated.requireTwoFactor
          ? 'Two-factor authentication is now required for all interactive users.'
          : 'Two-factor authentication is no longer required globally.',
      )
    } catch (error) {
      const kind = readErrorKind(error)
      rateLimit.applyRateLimitFromError(error)
      setModalError(mfaErrorMessage(error, 'Failed to update authentication settings.'))
      if (
        kind === 'AuthenticationSettingsConcurrentChange' ||
        kind === 'MfaMasterKeyRequired' ||
        kind === 'MfaNotEnrolled'
      ) {
        void loadSettings()
      }
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] p-10 shadow-card flex items-center justify-center">
        <Spin />
      </div>
    )
  }

  if (loadError && !settings) {
    return (
      <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] p-6 shadow-card space-y-4">
        <Alert type="error" showIcon message={loadError} />
        <Button onClick={() => { setLoading(true); void loadSettings() }}>Retry</Button>
      </div>
    )
  }

  if (!settings) return null

  const canEnablePolicy = settings.masterKeyReady && settings.callerMfaEnabled
  const switchDisabled = !settings.requireTwoFactor && !canEnablePolicy
  const coveragePct =
    settings.totalInteractiveUserCount > 0
      ? Math.round((settings.enrolledUserCount / settings.totalInteractiveUserCount) * 100)
      : 0

  return (
    <div className="space-y-5">
      <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] p-6 shadow-card">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="m-0 text-xl font-semibold text-[var(--sq-text-primary)]">Authentication</h2>
              <Tag color={settings.requireTwoFactor ? 'blue' : 'default'}>
                {settings.requireTwoFactor ? '2FA Required' : '2FA Optional'}
              </Tag>
            </div>
            <p className="mt-1 mb-0 text-sm text-[var(--sq-text-secondary)]">
              Require time-based one-time password (TOTP) two-factor authentication for all interactive user accounts.
              Service accounts and API keys are unaffected.
            </p>
          </div>

          <Button className="flex-shrink-0" onClick={() => void loadSettings()}>Refresh</Button>
        </div>

        {/* Enrollment coverage & status */}
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-[var(--sq-text-tertiary)]">Policy Status</div>
            <div className="mt-1 text-base font-semibold text-[var(--sq-text-primary)]">
              {settings.requireTwoFactor ? 'Enforced for all interactive users' : 'Not enforced globally'}
            </div>
            <div className="mt-1 text-xs text-[var(--sq-text-tertiary)]">
              {settings.requireTwoFactor && settings.twoFactorEnforcedAt
                ? `Enforced since ${new Date(settings.twoFactorEnforcedAt).toLocaleString()}`
                : 'Users can still enable 2FA individually in Personal Settings.'}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-4">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-[var(--sq-text-tertiary)]">
              <span>Enrollment Coverage</span>
              <span className="tabular-nums text-[var(--sq-text-secondary)]">
                {settings.enrolledUserCount} / {settings.totalInteractiveUserCount} ({coveragePct}%)
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--sq-border-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--sq-accent)] transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, coveragePct))}%` }}
              />
            </div>
            <div className="mt-2 text-xs text-[var(--sq-text-tertiary)]">
              {settings.enrolledUserCount} of {settings.totalInteractiveUserCount} interactive users have enrolled an authenticator.
            </div>
          </div>
        </div>

        {/* Prerequisite checks */}
        <div className="mt-5 space-y-3">
          <div className="text-sm font-semibold text-[var(--sq-text-primary)]">Prerequisites</div>

          <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] divide-y divide-[var(--sq-border-hairline)]">
            <div className="flex items-start gap-3 p-4">
              {settings.masterKeyReady ? (
                <CheckCircleFilled className="mt-0.5 text-base text-emerald-600 flex-shrink-0" aria-label="Ready" />
              ) : (
                <CloseCircleFilled className="mt-0.5 text-base text-rose-500 flex-shrink-0" aria-label="Not ready" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-[var(--sq-text-primary)]">Server encryption master key</div>
                <div className="mt-0.5 text-xs text-[var(--sq-text-secondary)]">
                  {settings.masterKeyReady
                    ? 'A strong active encryption key is configured for protecting TOTP secrets at rest.'
                    : 'No strong active encryption key is configured. Check Security:VariableEncryption:MasterKey or Security:VariableEncryption:Keys with Security:VariableEncryption:ActiveKeyId on the server before requiring 2FA.'}
                </div>
              </div>
            </div>

            <div className="flex items-start justify-between gap-3 p-4">
              <div className="flex items-start gap-3 min-w-0">
                {settings.callerMfaEnabled ? (
                  <CheckCircleFilled className="mt-0.5 text-base text-emerald-600 flex-shrink-0" aria-label="Enrolled" />
                ) : (
                  <CloseCircleFilled className="mt-0.5 text-base text-rose-500 flex-shrink-0" aria-label="Not enrolled" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[var(--sq-text-primary)]">Your administrator 2FA enrollment</div>
                  <div className="mt-0.5 text-xs text-[var(--sq-text-secondary)]">
                    {settings.callerMfaEnabled
                      ? 'Your account has two-factor authentication enabled. You will not be signed out when enabling enforcement.'
                      : 'Enroll your own authenticator before enabling instance-wide 2FA so you are not locked out.'}
                  </div>
                </div>
              </div>

              {!settings.callerMfaEnabled ? (
                <div className="flex items-center gap-2 flex-shrink-0">
                  <Button type="primary" size="small" onClick={() => setEnrollModalOpen(true)}>
                    Set up 2FA now
                  </Button>
                  <Link to="/users/me?tab=logins" className="text-xs text-[var(--sq-accent-text)] hover:underline">
                    Personal Settings
                  </Link>
                </div>
              ) : null}
            </div>
          </div>

          {!settings.masterKeyReady ? (
            <Alert
              type="warning"
              showIcon
              message="Active encryption key required"
              description="Configure a strong active encryption key via Security:VariableEncryption:MasterKey or Security:VariableEncryption:Keys with Security:VariableEncryption:ActiveKeyId on all Squid API instances before turning on mandatory two-factor authentication."
            />
          ) : null}

          {justEnrolledHint ? (
            <Alert
              type="info"
              showIcon
              message="Your authenticator is now enabled"
              description="Wait for the next 30-second verification code in your authenticator app before confirming the policy switch, because a code cannot be reused in the same 30-second window."
            />
          ) : null}
        </div>

        {/* Policy toggle */}
        <div className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-4 py-4">
          <div className="min-w-0">
            <label htmlFor="require-two-factor-switch" className="block text-sm font-semibold text-[var(--sq-text-primary)]">
              Require two-factor authentication for all interactive users
            </label>
            <div className="mt-0.5 text-xs text-[var(--sq-text-secondary)]">
              {switchDisabled
                ? 'Complete the prerequisites above before enabling mandatory two-factor authentication.'
                : settings.requireTwoFactor
                  ? 'All interactive sign-ins require a verified TOTP authenticator.'
                  : 'Enabling immediately ends all active password-only sessions and prompts unenrolled users to bind an authenticator.'}
            </div>
          </div>

          <Switch
            id="require-two-factor-switch"
            aria-label="Require two-factor authentication for all interactive users"
            checked={settings.requireTwoFactor}
            disabled={switchDisabled}
            onChange={(checked) => openToggleModal(checked)}
          />
        </div>
      </div>

      {/* Confirmation modal with operator TOTP */}
      <Modal
        open={pendingTarget !== null}
        title={pendingTarget ? 'Require Two-Factor Authentication?' : 'Disable Mandatory Two-Factor Authentication?'}
        onCancel={closeToggleModal}
        footer={[
          <Button key="cancel" onClick={closeToggleModal} disabled={saving}>
            Cancel
          </Button>,
          <Button
            key="confirm"
            type="primary"
            danger={Boolean(pendingTarget)}
            loading={saving}
            disabled={!canConfirmToggle}
            onClick={() => void handleConfirmToggle()}
          >
            {rateLimit.isRateLimited
              ? `Try again in ${rateLimit.remainingSeconds}s`
              : pendingTarget
                ? 'Confirm & Enforce 2FA'
                : 'Confirm & Disable Enforcement'}
          </Button>,
        ]}
        destroyOnHidden
      >
        <form onSubmit={(event) => void handleConfirmToggle(event)} className="space-y-4 pt-2">
          {pendingTarget ? (
            <Alert
              type="warning"
              showIcon
              message="Active password-only sessions will be signed out immediately"
              description="All users currently signed in without two-factor authentication will be signed out on their next request and must enroll an authenticator to sign back in. Service accounts and API keys are unaffected."
            />
          ) : (
            <Alert
              type="info"
              showIcon
              message="Existing user authenticators will be preserved"
              description="Unenrolled users will be able to sign in with password only. Users who have already enrolled will keep their authenticators and recovery codes and can disable 2FA individually in Personal Settings."
            />
          )}

          <div>
            <label htmlFor="admin-policy-totp" className="mb-1.5 block text-sm font-medium text-[var(--sq-text-primary)]">
              Your 6-digit authenticator code
            </label>
            <input
              id="admin-policy-totp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              autoFocus
              disabled={saving}
              value={operatorCode}
              onChange={(event) => setOperatorCode(normalizeTotpCode(event.target.value))}
              placeholder="000000"
              className="w-full h-11 rounded-[10px] border border-[var(--sq-border-control)] bg-[var(--sq-bg-surface)] px-3.5 font-mono text-[18px] tracking-[0.25em] text-center text-[var(--sq-text-primary)] placeholder:text-[var(--sq-text-quaternary)] outline-none transition-colors hover:border-[var(--sq-border-control-hover)] focus:border-[var(--sq-accent)] focus:ring-[3px] focus:ring-[var(--sq-accent-ring)]"
            />
          </div>

          {modalError ? (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
              <span>{modalError}</span>
            </div>
          ) : null}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>

      {/* Inline self-enrollment modal for administrators who haven't enrolled yet */}
      <SelfEnrollMfaModal
        open={enrollModalOpen}
        onCancel={() => setEnrollModalOpen(false)}
        confirmLabel="Done & return to Authentication Settings"
        onCompleted={() => {
          setEnrollModalOpen(false)
          setJustEnrolledHint(true)
          void loadSettings()
        }}
      />
    </div>
  )
}
