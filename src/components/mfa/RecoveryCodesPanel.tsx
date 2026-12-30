import { useState } from 'react'
import { CheckOutlined, CopyOutlined, DownloadOutlined, WarningFilled } from '@ant-design/icons'
import { copyTextToClipboard, downloadRecoveryCodes } from './mfaHelpers'

interface RecoveryCodesPanelProps {
  recoveryCodes: string[]
  accountName?: string
  confirmLabel?: string
  onConfirm: () => void
  confirmLoading?: boolean
}

export function RecoveryCodesPanel({
  recoveryCodes,
  accountName,
  confirmLabel = 'Continue',
  onConfirm,
  confirmLoading = false,
}: RecoveryCodesPanelProps) {
  const [copied, setCopied] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)

  const handleCopyAll = async () => {
    const ok = await copyTextToClipboard(recoveryCodes.join('\n'))
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-[13px] text-amber-900">
        <WarningFilled className="mt-0.5 flex-shrink-0 text-amber-500" />
        <div>
          <div className="font-semibold">Save these recovery codes now</div>
          <div className="mt-0.5 text-amber-800">
            These one-time codes will not be shown again. Store them securely in case you lose access to your authenticator app.
          </div>
        </div>
      </div>

      <div
        data-testid="recovery-codes-list"
        className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-3.5"
      >
        {recoveryCodes.map((code) => (
          <div
            key={code}
            className="rounded-lg border border-[var(--sq-border-subtle)] bg-[var(--sq-bg-surface)] px-2.5 py-1.5 text-center font-mono text-[13px] font-medium tracking-[0.04em] text-[var(--sq-text-primary)] select-all"
          >
            {code}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleCopyAll()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sq-border-control)] bg-[var(--sq-bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--sq-text-primary)] hover:bg-[var(--sq-bg-hover)] transition-colors cursor-pointer"
        >
          {copied ? <CheckOutlined className="text-emerald-600" /> : <CopyOutlined />}
          <span>{copied ? 'Copied all codes' : 'Copy all'}</span>
        </button>
        <button
          type="button"
          onClick={() => downloadRecoveryCodes(recoveryCodes, accountName)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sq-border-control)] bg-[var(--sq-bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--sq-text-primary)] hover:bg-[var(--sq-bg-hover)] transition-colors cursor-pointer"
        >
          <DownloadOutlined />
          <span>Download .txt</span>
        </button>
      </div>

      <label className="flex items-start gap-2.5 pt-1 text-[13px] text-[var(--sq-text-secondary)] cursor-pointer select-none">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(event) => setAcknowledged(event.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-[var(--sq-border-control)] accent-[var(--sq-accent)] cursor-pointer"
        />
        <span>I have saved these recovery codes in a safe place.</span>
      </label>

      <button
        type="button"
        disabled={!acknowledged || confirmLoading}
        aria-busy={confirmLoading}
        onClick={onConfirm}
        className="sq-btn sq-btn-loud w-full !h-11 !rounded-[11px] !text-[14px] !font-medium"
      >
        {confirmLoading ? <span className="sq-btn-spinner" aria-hidden /> : null}
        {confirmLabel}
      </button>
    </div>
  )
}
