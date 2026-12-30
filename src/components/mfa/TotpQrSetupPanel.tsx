import { useState } from 'react'
import { QRCode } from 'antd'
import { CheckOutlined, CopyOutlined, ExclamationCircleFilled } from '@ant-design/icons'
import type { MfaEnrollmentSetupDto } from 'pages/apis/mfa'
import { copyTextToClipboard, formatRetryAfterShort, normalizeTotpCode } from './mfaHelpers'

interface TotpQrSetupPanelProps {
  setup: MfaEnrollmentSetupDto
  code: string
  onCodeChange: (code: string) => void
  error?: string | null
  rateLimitSeconds?: number
  disabled?: boolean
  inputId?: string
  autoFocus?: boolean
}

export function TotpQrSetupPanel({
  setup,
  code,
  onCodeChange,
  error,
  rateLimitSeconds = 0,
  disabled = false,
  inputId = 'totp-enroll-code',
  autoFocus = true,
}: TotpQrSetupPanelProps) {
  const [copiedKey, setCopiedKey] = useState(false)

  const handleCopyKey = async () => {
    const ok = await copyTextToClipboard(setup.manualEntryKey.replace(/\s+/g, ''))
    if (ok) {
      setCopiedKey(true)
      window.setTimeout(() => setCopiedKey(false), 2000)
    }
  }

  return (
    <div className="space-y-4">
      <div className="text-[13px] leading-relaxed text-[var(--sq-text-secondary)]">
        Scan this QR code with an authenticator app such as Google Authenticator, Microsoft Authenticator, 1Password, or Authy.
      </div>

      {/* QR code is rendered 100% locally as inline SVG — otpAuthUri never leaves the browser.
          The inner quiet zone stays explicit #ffffff so dark mode never inverts the scan background. */}
      <div className="flex flex-col items-center rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-4 py-5">
        <div
          className="rounded-xl p-3 shadow-sm border border-[var(--sq-border-subtle)]"
          style={{ backgroundColor: '#ffffff' }}
          data-testid="totp-qr-code"
        >
          <QRCode value={setup.otpAuthUri} type="svg" size={176} bordered={false} bgColor="#ffffff" color="#0f172a" />
        </div>
        <div className="mt-2.5 text-xs text-[var(--sq-text-tertiary)]">
          {setup.issuer} · <span className="font-medium text-[var(--sq-text-primary)]">{setup.accountName}</span>
        </div>
      </div>

      <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-3.5 py-3">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-xs font-medium text-[var(--sq-text-secondary)]">Can&apos;t scan? Enter this setup key manually</span>
          <button
            type="button"
            onClick={() => void handleCopyKey()}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--sq-border-control)] bg-[var(--sq-bg-surface)] px-2 py-0.5 text-xs font-medium text-[var(--sq-text-primary)] hover:bg-[var(--sq-bg-hover)] transition-colors cursor-pointer"
          >
            {copiedKey ? <CheckOutlined className="text-emerald-600" /> : <CopyOutlined />}
            <span>{copiedKey ? 'Copied' : 'Copy key'}</span>
          </button>
        </div>
        <code
          data-testid="totp-manual-key"
          className="block break-all font-mono text-[13px] tracking-[0.06em] text-[var(--sq-text-primary)] select-all"
        >
          {setup.manualEntryKey}
        </code>
      </div>

      <div>
        <label htmlFor={inputId} className="mb-1.5 block text-[13px] font-medium text-[var(--sq-text-primary)]">
          6-digit verification code
        </label>
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={12}
          autoFocus={autoFocus}
          disabled={disabled}
          value={code}
          onChange={(event) => onCodeChange(normalizeTotpCode(event.target.value))}
          placeholder="000000"
          className="w-full h-11 rounded-[11px] border border-[var(--sq-border-control)] bg-[var(--sq-bg-surface)] px-3.5 font-mono text-[18px] tracking-[0.25em] text-center text-[var(--sq-text-primary)] placeholder:text-[var(--sq-text-quaternary)] outline-none transition-all duration-150 hover:border-[var(--sq-border-control-hover)] focus:border-[var(--sq-accent)] focus:ring-[3px] focus:ring-[var(--sq-accent-ring)]"
        />
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[11px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13px] text-rose-700"
        >
          <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
          <span>{error}</span>
        </div>
      ) : null}

      {rateLimitSeconds > 0 ? (
        <div role="status" className="text-xs text-amber-700">
          Please wait {formatRetryAfterShort(rateLimitSeconds)} before trying again.
        </div>
      ) : null}
    </div>
  )
}
