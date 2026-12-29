import { FormEvent, useEffect, useState } from 'react'
import { Alert, Button, Input, Modal } from 'antd'
import { ExclamationCircleFilled, ReloadOutlined } from '@ant-design/icons'
import {
  confirmMyMfaEnrollment,
  startMyMfaEnrollment,
  type MfaEnrollmentConfirmData,
  type MfaEnrollmentSetupDto,
} from 'pages/apis/mfa'
import { readErrorKind, readFieldErrors } from 'utils/apiErrors'
import { formatRetryAfterShort, mfaErrorMessage, useRateLimitCountdown } from './mfaHelpers'
import { RecoveryCodesPanel } from './RecoveryCodesPanel'
import { TotpQrSetupPanel } from './TotpQrSetupPanel'

interface SelfEnrollMfaModalProps {
  open: boolean
  onCancel: () => void
  onCompleted: (result: MfaEnrollmentConfirmData) => void
  confirmLabel?: string
}

export function SelfEnrollMfaModal({
  open,
  onCancel,
  onCompleted,
  confirmLabel = 'Done',
}: SelfEnrollMfaModalProps) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [loadingSetup, setLoadingSetup] = useState(false)
  const [setup, setSetup] = useState<MfaEnrollmentSetupDto | null>(null)
  const [setupError, setSetupError] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState<MfaEnrollmentConfirmData | null>(null)
  const rateLimit = useRateLimitCountdown()

  useEffect(() => {
    if (!open) {
      setCurrentPassword('')
      setLoadingSetup(false)
      setSetup(null)
      setSetupError(null)
      setCode('')
      setSubmitError(null)
      setConfirmed(null)
      rateLimit.resetCountdown()
    }
  }, [open, rateLimit.resetCountdown])

  const startEnrollment = async (passwordToUse: string) => {
    setLoadingSetup(true)
    setSetupError(null)
    setSubmitError(null)
    setCode('')
    try {
      const data = await startMyMfaEnrollment({
        currentPassword: passwordToUse,
        factorType: 'totp',
      })
      setSetup(data)
    } catch (error) {
      rateLimit.applyRateLimitFromError(error)
      const fieldMsg = readFieldErrors(error)[0]?.message
      const messageText = fieldMsg || mfaErrorMessage(error, 'Failed to start two-factor authentication setup.')
      // If refreshing QR failed due to auth/password error, return to password step cleanly.
      setSetup(null)
      setSetupError(messageText)
    } finally {
      setLoadingSetup(false)
    }
  }

  const canStart =
    currentPassword.trim().length > 0 &&
    !loadingSetup &&
    !rateLimit.isRateLimited

  const handlePasswordSubmit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!canStart) return
    await startEnrollment(currentPassword)
  }

  const canConfirm = code.length === 6 && !submitting && !loadingSetup && !rateLimit.isRateLimited && setup != null

  const handleConfirm = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!canConfirm) return

    setSubmitting(true)
    setSubmitError(null)
    try {
      const result = await confirmMyMfaEnrollment({ code })
      // Immediately scrub plaintext password and pending TOTP secret from component memory once enrolled.
      setCurrentPassword('')
      setSetup(null)
      setCode('')
      setConfirmed(result)
    } catch (error) {
      rateLimit.applyRateLimitFromError(error)
      if (readErrorKind(error) === 'MfaAlreadyEnrolled') {
        setSubmitError(mfaErrorMessage(error, 'Two-factor authentication is already enabled.'))
      } else {
        setSubmitError(mfaErrorMessage(error, 'Failed to verify code.'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleFinishRecovery = () => {
    if (!confirmed) return
    const result = confirmed
    setConfirmed(null)
    onCompleted(result)
  }

  const isRecoveryStep = confirmed != null
  const isPasswordStep = !isRecoveryStep && setup == null

  return (
    <Modal
      open={open}
      title={isRecoveryStep ? 'Save Your Recovery Codes' : 'Set Up Two-Factor Authentication'}
      onCancel={isRecoveryStep ? undefined : onCancel}
      closable={!isRecoveryStep}
      maskClosable={!isRecoveryStep}
      keyboard={!isRecoveryStep}
      footer={
        isRecoveryStep ? null : isPasswordStep ? (
          <div key="password-footer" className="flex justify-end gap-2">
            <Button onClick={onCancel} disabled={loadingSetup}>
              Cancel
            </Button>
            <Button
              key="continue"
              type="primary"
              loading={loadingSetup}
              disabled={!canStart}
              onClick={() => void handlePasswordSubmit()}
            >
              {rateLimit.isRateLimited
                ? `Try again in ${formatRetryAfterShort(rateLimit.remainingSeconds)}`
                : 'Continue'}
            </Button>
          </div>
        ) : (
          <div key="verify-footer" className="flex justify-end gap-2">
            <Button onClick={onCancel} disabled={submitting || loadingSetup}>
              Cancel
            </Button>
            <Button
              key="verify"
              type="primary"
              loading={submitting}
              disabled={!canConfirm}
              onClick={() => void handleConfirm()}
            >
              {rateLimit.isRateLimited
                ? `Try again in ${formatRetryAfterShort(rateLimit.remainingSeconds)}`
                : 'Verify & Enable'}
            </Button>
          </div>
        )
      }
      destroyOnHidden
    >
      <div className="pt-2">
        {isRecoveryStep ? (
          <RecoveryCodesPanel
            recoveryCodes={confirmed.recoveryCodes}
            accountName={confirmed.userAccount?.userName}
            confirmLabel={confirmLabel}
            onConfirm={handleFinishRecovery}
          />
        ) : isPasswordStep ? (
          <form onSubmit={(event) => void handlePasswordSubmit(event)} className="space-y-4">
            <Alert
              type="info"
              showIcon
              message="Confirm your password to continue"
              description="Enter your current password to verify your identity before generating a two-factor authenticator setup key."
            />

            <div>
              <label
                htmlFor="self-enroll-current-password"
                className="mb-1.5 block text-sm font-medium text-[var(--sq-text-primary)]"
              >
                Current password
              </label>
              <Input.Password
                id="self-enroll-current-password"
                aria-label="Current password"
                autoComplete="current-password"
                autoFocus
                maxLength={1024}
                disabled={loadingSetup}
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                placeholder="Enter your current password"
              />
            </div>

            {setupError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
                <span>{setupError}</span>
              </div>
            ) : null}

            <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
          </form>
        ) : setup ? (
          <form onSubmit={(event) => void handleConfirm(event)} className="space-y-2">
            <TotpQrSetupPanel
              setup={setup}
              code={code}
              onCodeChange={setCode}
              error={submitError}
              rateLimitSeconds={rateLimit.remainingSeconds}
              disabled={submitting || loadingSetup}
              inputId="self-enroll-totp-code"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={submitting || loadingSetup || rateLimit.isRateLimited}
                onClick={() => void startEnrollment(currentPassword)}
                className="inline-flex items-center gap-1 border-0 bg-transparent text-xs text-[var(--sq-text-tertiary)] hover:text-[var(--sq-accent-text)] cursor-pointer disabled:opacity-50"
              >
                <ReloadOutlined spin={loadingSetup} />
                <span>Refresh QR code</span>
              </button>
            </div>
            <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
          </form>
        ) : null}
      </div>
    </Modal>
  )
}
