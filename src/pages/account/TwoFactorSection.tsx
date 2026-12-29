import { FormEvent, useCallback, useEffect, useState } from 'react'
import { Alert, Button, Input, Modal, Spin, Tag, Tooltip, message } from 'antd'
import { ExclamationCircleFilled, SafetyCertificateOutlined } from '@ant-design/icons'
import {
  disableMyMfa,
  getMyMfaStatus,
  rotateMyRecoveryCodes,
  type MfaStatusDto,
} from 'pages/apis/mfa'
import { formatRetryAfterShort, mfaErrorMessage, normalizeTotpCode, useRateLimitCountdown } from 'components/mfa/mfaHelpers'
import { RecoveryCodesPanel } from 'components/mfa/RecoveryCodesPanel'
import { SelfEnrollMfaModal } from 'components/mfa/SelfEnrollMfaModal'
import { readErrorKind } from 'utils/apiErrors'

interface TwoFactorSectionProps {
  userName: string
}

type ActionModalMode = 'rotate' | 'disable' | null

export function TwoFactorSection({ userName }: TwoFactorSectionProps) {
  const [status, setStatus] = useState<MfaStatusDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [enrollOpen, setEnrollOpen] = useState(false)

  // Rotate recovery codes / Disable 2FA confirmation modal
  const [actionMode, setActionMode] = useState<ActionModalMode>(null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [totpCode, setTotpCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  // One-time display of rotated recovery codes
  const [rotatedCodes, setRotatedCodes] = useState<string[] | null>(null)

  const rateLimit = useRateLimitCountdown()

  const loadStatus = useCallback(async () => {
    try {
      setLoadError(null)
      const data = await getMyMfaStatus()
      setStatus(data)
    } catch (error) {
      setLoadError(mfaErrorMessage(error, 'Failed to load two-factor authentication status.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  const openActionModal = (mode: Exclude<ActionModalMode, null>) => {
    setActionMode(mode)
    setCurrentPassword('')
    setTotpCode('')
    setActionError(null)
  }

  const closeActionModal = () => {
    if (submitting) return
    setActionMode(null)
    setCurrentPassword('')
    setTotpCode('')
    setActionError(null)
  }

  const canSubmitAction =
    actionMode !== null &&
    currentPassword.length > 0 &&
    totpCode.length === 6 &&
    !submitting &&
    !rateLimit.isRateLimited

  const handleActionSubmit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!actionMode || !canSubmitAction) return

    setSubmitting(true)
    setActionError(null)
    try {
      if (actionMode === 'rotate') {
        const result = await rotateMyRecoveryCodes({ currentPassword, code: totpCode })
        setActionMode(null)
        setCurrentPassword('')
        setTotpCode('')
        setRotatedCodes(result.recoveryCodes)
        void loadStatus()
      } else {
        await disableMyMfa({ currentPassword, code: totpCode })
        setActionMode(null)
        setCurrentPassword('')
        setTotpCode('')
        message.success('Two-factor authentication has been disabled.')
        void loadStatus()
      }
    } catch (error) {
      const kind = readErrorKind(error)
      rateLimit.applyRateLimitFromError(error)
      setActionError(
        mfaErrorMessage(
          error,
          actionMode === 'rotate'
            ? 'Failed to regenerate recovery codes.'
            : 'Failed to disable two-factor authentication.',
        ),
      )
      if (kind === 'MfaDisableForbiddenByPolicy' || kind === 'MfaNotEnrolled') {
        void loadStatus()
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] shadow-card p-8 flex items-center justify-center">
        <Spin />
      </div>
    )
  }

  if (loadError && !status) {
    return (
      <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] shadow-card p-6 space-y-4">
        <Alert type="error" showIcon message={loadError} />
        <Button onClick={() => { setLoading(true); void loadStatus() }}>Retry</Button>
      </div>
    )
  }

  if (!status) return null

  const lowRecoveryCodes = status.enabled && status.unusedRecoveryCodeCount <= 2

  return (
    <div className="space-y-4">
      <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] shadow-card px-6 py-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--sq-accent-soft)] text-[var(--sq-accent-text)] flex-shrink-0">
              <SafetyCertificateOutlined className="text-lg" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="m-0 text-base font-semibold text-[var(--sq-text-primary)]">Two-Factor Authentication (TOTP)</h2>
                <Tag color={status.enabled ? 'success' : 'default'}>
                  {status.enabled ? 'Enabled' : 'Not enabled'}
                </Tag>
                {status.requiredByPolicy ? <Tag color="blue">Required by policy</Tag> : null}
              </div>
              <p className="mt-1 mb-0 text-sm text-[var(--sq-text-secondary)]">
                Protect your account ({userName}) with a standard RFC 6238 authenticator app such as Google Authenticator,
                Microsoft Authenticator, 1Password, or Authy.
              </p>
            </div>
          </div>
        </div>

        {!status.enabled ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-4 py-3 text-sm text-[var(--sq-text-secondary)]">
              When enabled, signing in requires a 6-digit code from your authenticator app. You will also receive one-time
              recovery codes in case you lose access to your device.
            </div>

            <div>
              <Button type="primary" onClick={() => setEnrollOpen(true)}>
                Enable two-factor authentication
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-4 py-3">
                <div className="text-xs font-medium uppercase tracking-wide text-[var(--sq-text-tertiary)]">Authenticator App</div>
                <div className="mt-1 text-sm font-semibold text-[var(--sq-text-primary)]">
                  {(status.factorType ?? 'totp').toUpperCase()} active
                </div>
                {status.enabledAt ? (
                  <div className="mt-0.5 text-xs text-[var(--sq-text-tertiary)]">
                    Enabled on {new Date(status.enabledAt).toLocaleString()}
                  </div>
                ) : null}
              </div>

              <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-4 py-3">
                <div className="text-xs font-medium uppercase tracking-wide text-[var(--sq-text-tertiary)]">Recovery Codes</div>
                <div className="mt-1 text-sm font-semibold text-[var(--sq-text-primary)]">
                  {status.unusedRecoveryCodeCount} unused {status.unusedRecoveryCodeCount === 1 ? 'code' : 'codes'} remaining
                </div>
                <div className="mt-0.5 text-xs text-[var(--sq-text-tertiary)]">
                  Regenerating creates a new set and invalidates all previous recovery codes.
                </div>
              </div>
            </div>

            {lowRecoveryCodes ? (
              <Alert
                type="warning"
                showIcon
                message="You are running low on recovery codes"
                description={`You have ${status.unusedRecoveryCodeCount} unused recovery ${status.unusedRecoveryCodeCount === 1 ? 'code' : 'codes'} left. Regenerate a fresh set so you do not lose access if your device is unavailable.`}
              />
            ) : null}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button onClick={() => openActionModal('rotate')}>Regenerate recovery codes</Button>

              {status.requiredByPolicy ? (
                <Tooltip title="An administrator requires two-factor authentication for all interactive users.">
                  <span>
                    <Button danger disabled>
                      Disable two-factor authentication
                    </Button>
                  </span>
                </Tooltip>
              ) : (
                <Button danger onClick={() => openActionModal('disable')}>
                  Disable two-factor authentication
                </Button>
              )}
            </div>

            {status.requiredByPolicy ? (
              <div className="text-xs text-[var(--sq-text-tertiary)]">
                Two-factor authentication is required by instance policy and cannot be disabled.
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Self-enrollment modal (immediately updates local JWT on confirm) */}
      <SelfEnrollMfaModal
        open={enrollOpen}
        onCancel={() => setEnrollOpen(false)}
        confirmLabel="Done"
        onCompleted={() => {
          setEnrollOpen(false)
          message.success('Two-factor authentication is now enabled.')
          void loadStatus()
        }}
      />

      {/* Rotate recovery codes / Disable 2FA confirmation modal */}
      <Modal
        open={actionMode !== null}
        title={actionMode === 'rotate' ? 'Regenerate Recovery Codes' : 'Disable Two-Factor Authentication'}
        onCancel={closeActionModal}
        footer={[
          <Button key="cancel" onClick={closeActionModal} disabled={submitting}>
            Cancel
          </Button>,
          <Button
            key="confirm"
            type="primary"
            danger={actionMode === 'disable'}
            loading={submitting}
            disabled={!canSubmitAction}
            onClick={() => void handleActionSubmit()}
          >
            {rateLimit.isRateLimited
              ? `Try again in ${formatRetryAfterShort(rateLimit.remainingSeconds)}`
              : actionMode === 'rotate'
                ? 'Regenerate codes'
                : 'Disable 2FA'}
          </Button>,
        ]}
        destroyOnHidden
      >
        <form onSubmit={(event) => void handleActionSubmit(event)} className="space-y-4 pt-2">
          <div className="text-sm text-[var(--sq-text-secondary)]">
            {actionMode === 'rotate'
              ? 'Generating new recovery codes will immediately invalidate all existing unused recovery codes.'
              : 'Disabling two-factor authentication removes your authenticator and all recovery codes from this account.'}
          </div>

          <div>
            <label htmlFor="mfa-action-password" className="mb-1.5 block text-sm font-medium text-[var(--sq-text-primary)]">
              Current password
            </label>
            <Input.Password
              id="mfa-action-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              placeholder="Enter current password"
              disabled={submitting}
            />
          </div>

          <div>
            <label htmlFor="mfa-action-totp" className="mb-1.5 block text-sm font-medium text-[var(--sq-text-primary)]">
              6-digit authenticator code
            </label>
            <input
              id="mfa-action-totp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              disabled={submitting}
              value={totpCode}
              onChange={(event) => setTotpCode(normalizeTotpCode(event.target.value))}
              placeholder="000000"
              className="w-full h-11 rounded-[10px] border border-[var(--sq-border-control)] bg-[var(--sq-bg-surface)] px-3.5 font-mono text-[18px] tracking-[0.25em] text-center text-[var(--sq-text-primary)] placeholder:text-[var(--sq-text-quaternary)] outline-none transition-colors hover:border-[var(--sq-border-control-hover)] focus:border-[var(--sq-accent)] focus:ring-[3px] focus:ring-[var(--sq-accent-ring)]"
            />
          </div>

          {actionError ? (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
              <span>{actionError}</span>
            </div>
          ) : null}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>

      {/* One-time display modal for rotated recovery codes */}
      <Modal
        open={rotatedCodes !== null}
        title="New Recovery Codes"
        closable={false}
        maskClosable={false}
        keyboard={false}
        footer={null}
        destroyOnHidden
      >
        {rotatedCodes ? (
          <div className="pt-2">
            <RecoveryCodesPanel
              recoveryCodes={rotatedCodes}
              accountName={userName}
              confirmLabel="Done"
              onConfirm={() => {
                setRotatedCodes(null)
                message.success('Recovery codes updated.')
              }}
            />
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
