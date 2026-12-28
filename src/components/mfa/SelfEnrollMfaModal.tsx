import { FormEvent, useEffect, useState } from 'react'
import { Alert, Button, Modal, Spin } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'
import {
  confirmMyMfaEnrollment,
  startMyMfaEnrollment,
  type MfaEnrollmentConfirmData,
  type MfaEnrollmentSetupDto,
} from 'pages/apis/mfa'
import { readErrorKind } from 'utils/apiErrors'
import { mfaErrorMessage, useRateLimitCountdown } from './mfaHelpers'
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
  const [loadingSetup, setLoadingSetup] = useState(false)
  const [setup, setSetup] = useState<MfaEnrollmentSetupDto | null>(null)
  const [setupError, setSetupError] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState<MfaEnrollmentConfirmData | null>(null)
  const [setupReloadCount, setSetupReloadCount] = useState(0)
  const rateLimit = useRateLimitCountdown()

  useEffect(() => {
    if (!open) {
      setSetup(null)
      setSetupError(null)
      setCode('')
      setSubmitError(null)
      setConfirmed(null)
      rateLimit.resetCountdown()
      return
    }

    let cancelled = false
    setLoadingSetup(true)
    setSetupError(null)
    setSubmitError(null)
    setCode('')

    startMyMfaEnrollment('totp')
      .then((data) => {
        if (!cancelled) setSetup(data)
      })
      .catch((error) => {
        if (!cancelled) {
          rateLimit.applyRateLimitFromError(error)
          setSetupError(mfaErrorMessage(error, 'Failed to start two-factor authentication setup.'))
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSetup(false)
      })

    return () => {
      cancelled = true
    }
  }, [open, setupReloadCount, rateLimit.applyRateLimitFromError, rateLimit.resetCountdown])

  const canConfirm = code.length === 6 && !submitting && !rateLimit.isRateLimited && setup != null

  const handleConfirm = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!canConfirm) return

    setSubmitting(true)
    setSubmitError(null)
    try {
      const result = await confirmMyMfaEnrollment({ code })
      // Clear pending secret & URI from component memory immediately once enrolled.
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

  return (
    <Modal
      open={open}
      title={isRecoveryStep ? 'Save Your Recovery Codes' : 'Set Up Two-Factor Authentication'}
      onCancel={isRecoveryStep ? undefined : onCancel}
      closable={!isRecoveryStep}
      maskClosable={!isRecoveryStep}
      keyboard={!isRecoveryStep}
      footer={
        isRecoveryStep || loadingSetup || setupError ? null : (
          <div className="flex justify-end gap-2">
            <Button onClick={onCancel} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="primary"
              loading={submitting}
              disabled={!canConfirm}
              onClick={() => void handleConfirm()}
            >
              {rateLimit.isRateLimited ? `Try again in ${rateLimit.remainingSeconds}s` : 'Verify & Enable'}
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
        ) : loadingSetup ? (
          <div className="flex items-center justify-center py-10">
            <Spin />
          </div>
        ) : setupError ? (
          <div className="space-y-4">
            <Alert type="error" showIcon message={setupError} />
            <div className="flex justify-end gap-2">
              <Button
                icon={<ReloadOutlined />}
                disabled={rateLimit.isRateLimited}
                onClick={() => setSetupReloadCount((count) => count + 1)}
              >
                {rateLimit.isRateLimited ? `Retry in ${rateLimit.remainingSeconds}s` : 'Retry'}
              </Button>
              <Button onClick={onCancel}>Close</Button>
            </div>
          </div>
        ) : setup ? (
          <form onSubmit={(event) => void handleConfirm(event)} className="space-y-2">
            <TotpQrSetupPanel
              setup={setup}
              code={code}
              onCodeChange={setCode}
              error={submitError}
              rateLimitSeconds={rateLimit.remainingSeconds}
              disabled={submitting}
              inputId="self-enroll-totp-code"
            />
            <div className="flex justify-end">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setSetupReloadCount((count) => count + 1)}
                className="inline-flex items-center gap-1 border-0 bg-transparent text-xs text-[var(--sq-text-tertiary)] hover:text-[var(--sq-accent-text)] cursor-pointer disabled:opacity-50"
              >
                <ReloadOutlined />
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
