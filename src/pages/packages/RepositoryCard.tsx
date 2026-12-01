import type { ReactNode } from 'react'
import { message } from 'antd'
import { CopyOutlined, WarningOutlined } from '@ant-design/icons'

/** The card shell the repository's side panels share (retention, storage, version rule, upload): title, one quiet action, body. */
export function RepositoryCard({ title, action, testId, children }: { title: ReactNode; action?: ReactNode; testId?: string; children: ReactNode }) {
  return (
    <section data-testid={testId} className="sq-list-card p-5">
      <div className="mb-2 flex min-h-[28px] items-center justify-between gap-2">
        <h2 className="m-0 text-[14px] font-semibold text-slate-900">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    message.success('Copied')
  } catch {
    message.error('Could not copy to the clipboard')
  }
}

/** A long path on one line: truncated in the middle of the card, full text on hover, one click to copy. */
export function CopyablePath({ value, testId }: { value: string; testId?: string }) {
  return (
    <div className="mt-1 flex min-w-0 items-center gap-1 rounded-md bg-slate-50 py-0.5 pl-2 pr-0.5">
      <span data-testid={testId} title={value} className="min-w-0 flex-1 truncate font-mono text-[12px] text-slate-600">{value}</span>
      <button type="button" className="sq-btn sq-btn-icon sq-btn-sm" aria-label="Copy path" title="Copy path" onClick={() => void copyText(value)}>
        <CopyOutlined aria-hidden />
      </button>
    </div>
  )
}

/** A calm amber note for something an administrator should look at, not an error. */
export function AmberCallout({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-200/80 bg-amber-50 px-3 py-2 text-[12.5px] leading-5 text-amber-900">
      <WarningOutlined aria-hidden className="mt-[3px] text-amber-600" />
      <span className="min-w-0 break-words">{children}</span>
    </div>
  )
}
