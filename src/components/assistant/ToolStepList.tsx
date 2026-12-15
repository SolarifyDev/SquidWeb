import { useEffect, useState } from 'react'
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  DownOutlined,
  ExclamationCircleOutlined,
  LoadingOutlined,
  MinusCircleOutlined,
  RightOutlined,
  StopOutlined,
} from '@ant-design/icons'
import { parseLeadingJson, toolLabel, toolSubtitle, type ToolEntry, type ToolStatus } from './thread'

export const STATUS_TEXT: Record<ToolStatus, string> = {
  running: 'running',
  waiting: 'waiting for approval',
  ok: 'ok',
  rejected: 'rejected',
  expired: 'expired',
  blocked: 'blocked',
  error: 'error',
  stopped: 'stopped',
}

export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return ''
  if (ms < 1000) return '<1s'
  const totalSeconds = Math.round(ms / 1000)
  if (totalSeconds < 60) return `${totalSeconds}s`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`
}

function StatusIcon({ status }: { status: ToolStatus }) {
  switch (status) {
    case 'running':
      return <LoadingOutlined spin aria-hidden />
    case 'waiting':
      return <ClockCircleOutlined aria-hidden />
    case 'ok':
      return <CheckCircleOutlined aria-hidden />
    case 'rejected':
      return <StopOutlined aria-hidden />
    case 'blocked':
    case 'expired':
      return <ExclamationCircleOutlined aria-hidden />
    case 'error':
      return <CloseCircleOutlined aria-hidden />
    case 'stopped':
      return <MinusCircleOutlined aria-hidden />
  }
}

function redactToken(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactToken)
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = key.toLowerCase() === 'token' ? '[redacted]' : redactToken(item)
    }
    return out
  }
  return value
}

function formatToolArgs(argumentsJson?: string): string | null {
  if (!argumentsJson) return null
  const trimmed = argumentsJson.trim()
  if (!trimmed || trimmed === '{}') return null

  const parsed = parseLeadingJson(trimmed)
  if (!parsed || Object.keys(parsed).length === 0) return null

  try {
    return JSON.stringify(redactToken(parsed), null, 2)
  } catch {
    return trimmed
  }
}

function redactRawTokenText(text: string): string {
  return text.replace(/("token"\s*:\s*)"(?:[^"\\]|\\.)*"/gi, '$1"[redacted]"')
}

function formatPreview(preview?: string): string | null {
  if (!preview) return null
  const trimmed = preview.trim()
  if (!trimmed) return null

  const cap = (value: string) => (value.length > 2400 ? `${value.slice(0, 2400)}\n…` : value)

  if (trimmed.startsWith('{')) {
    const firstNewline = trimmed.indexOf('\n')
    const leading = firstNewline === -1 ? trimmed : trimmed.slice(0, firstNewline)
    const trailing = firstNewline === -1 ? '' : trimmed.slice(firstNewline)

    try {
      const pretty = JSON.stringify(redactToken(JSON.parse(leading)), null, 2)
      return cap(trailing ? `${pretty}${redactRawTokenText(trailing)}` : pretty)
    } catch {
      try {
        const pretty = JSON.stringify(redactToken(JSON.parse(trimmed)), null, 2)
        return cap(pretty)
      } catch {
        // Fall through to scrubbed plain text
      }
    }
  }

  return cap(redactRawTokenText(trimmed))
}

function statusIconColor(status: ToolStatus): string {
  switch (status) {
    case 'ok':
      return 'text-[var(--sq-success)]'
    case 'running':
      return 'text-[var(--sq-accent-text)]'
    case 'waiting':
    case 'blocked':
    case 'expired':
      return 'text-[var(--sq-warning)]'
    case 'rejected':
    case 'error':
      return 'text-[var(--sq-danger)]'
    case 'stopped':
      return 'text-[var(--sq-text-tertiary)]'
  }
}

export function ToolStepRow({ entry, now }: { entry: ToolEntry; now: number }) {
  const subtitle = toolSubtitle(entry.name, entry.argumentsJson)
  const durationMs = entry.startedAt != null
    ? (entry.finishedAt != null ? entry.finishedAt - entry.startedAt : entry.status === 'running' ? Math.max(0, now - entry.startedAt) : null)
    : null
  const durationText = durationMs != null ? formatDurationMs(durationMs) : ''
  const formattedArgs = formatToolArgs(entry.argumentsJson)
  const formattedPreview = formatPreview(entry.preview)

  return (
    <details className="sq-asst-tool-row" data-testid="tool-row" data-status={entry.status}>
      <summary className="sq-asst-tool-summary" title={entry.name}>
        <span className={`inline-flex flex-shrink-0 ${statusIconColor(entry.status)}`}>
          <StatusIcon status={entry.status} />
        </span>
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium text-[var(--sq-text-primary)]">{toolLabel(entry.name)}</span>
          {subtitle ? <span className="ml-1.5 text-[var(--sq-text-tertiary)]">{subtitle}</span> : null}
        </span>
        {durationText ? <span className="flex-shrink-0 tabular-nums text-[11px] text-[var(--sq-text-tertiary)]">{durationText}</span> : null}
        <span className="sq-asst-status-pill" data-tone={entry.status}>{STATUS_TEXT[entry.status]}</span>
      </summary>
      <div className="sq-asst-tool-details">
        <div className="font-mono text-[11px] text-[var(--sq-text-tertiary)]">{entry.name}</div>
        {formattedArgs ? (
          <div className="mt-1.5">
            <div className="text-[11px] font-medium text-[var(--sq-text-tertiary)]">Arguments</div>
            <pre className="sq-asst-tool-pre">{formattedArgs}</pre>
          </div>
        ) : null}
        <div className="mt-1.5">
          <div className="text-[11px] font-medium text-[var(--sq-text-tertiary)]">Output</div>
          {formattedPreview ? <pre className="sq-asst-tool-pre">{formattedPreview}</pre> : <div className="mt-0.5 text-xs text-[var(--sq-text-tertiary)]">No output yet.</div>}
        </div>
      </div>
    </details>
  )
}

export function ToolStepGroup({ entries, now }: { entries: ToolEntry[]; now: number }) {
  const hasAttention = entries.some((item) => item.status !== 'ok')
  const [open, setOpen] = useState(hasAttention)

  useEffect(() => {
    if (hasAttention) setOpen(true)
  }, [hasAttention])

  if (entries.length === 1) return <ToolStepRow entry={entries[0]} now={now} />

  const runningStep = entries.find((item) => item.status === 'running')
  const waitingStep = entries.find((item) => item.status === 'waiting')
  const rejectedCount = entries.filter((item) => item.status === 'rejected').length
  const blockedCount = entries.filter((item) => item.status === 'blocked').length
  const errorCount = entries.filter((item) => item.status === 'error').length

  const startTimes = entries.map((e) => e.startedAt).filter((v): v is number => v != null)
  const endTimes = entries.map((e) => e.finishedAt ?? (e.status === 'running' ? now : undefined)).filter((v): v is number => v != null)
  const totalDuration = startTimes.length > 0 && endTimes.length > 0
    ? formatDurationMs(Math.max(0, Math.max(...endTimes) - Math.min(...startTimes)))
    : ''

  let summaryText = `${entries.length} steps`
  if (runningStep) summaryText = `Running ${toolLabel(runningStep.name)}… (${entries.length} steps)`
  else if (waitingStep) summaryText = `Waiting for approval (${entries.length} steps)`
  else if (errorCount > 0) summaryText = `${entries.length} steps · ${errorCount} error`
  else if (rejectedCount > 0) summaryText = `${entries.length} steps · ${rejectedCount} rejected`
  else if (blockedCount > 0) summaryText = `${entries.length} steps · ${blockedCount} blocked`

  return (
    <details
      className="sq-asst-tool-group"
      open={open}
      onToggle={(event) => setOpen((event.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="sq-asst-tool-group-summary">
        <span className="flex min-w-0 items-center gap-1.5">
          {open ? <DownOutlined className="text-[10px]" aria-hidden /> : <RightOutlined className="text-[10px]" aria-hidden />}
          {runningStep ? <LoadingOutlined spin className="text-[var(--sq-accent-text)]" aria-hidden /> : null}
          <span className="truncate font-medium">{summaryText}</span>
        </span>
        {totalDuration ? <span className="flex-shrink-0 tabular-nums text-[11px] text-[var(--sq-text-tertiary)]">{totalDuration}</span> : null}
      </summary>
      <div className="sq-asst-tool-group-body">
        {entries.map((entry) => <ToolStepRow key={entry.key} entry={entry} now={now} />)}
      </div>
    </details>
  )
}
