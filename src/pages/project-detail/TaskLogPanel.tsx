import { useEffect, useRef, useState, type ReactNode } from 'react'
import { message, Switch } from 'antd'
import { CheckOutlined, CopyOutlined, DownloadOutlined, SearchOutlined, VerticalAlignBottomOutlined } from '@ant-design/icons'
import { isLogIssue, type TaskLogCategory } from './deploymentTaskModel'
import './deploymentTask.css'

export function useTaskLogPanel(followLiveOutput: boolean, output: object | null, showDetails = false) {
  const [query, setQuery] = useState('')
  const [issuesOnly, setIssuesOnly] = useState(false)
  const [verbose, setVerbose] = useState(showDetails)
  const [autoFollow, setAutoFollow] = useState(true)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (followLiveOutput && autoFollow) endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' })
  }, [autoFollow, followLiveOutput, output])

  const normalizedQuery = query.trim().toLowerCase()
  const matches = (category: TaskLogCategory, text: string, detail?: string | null) => (
    (!issuesOnly || isLogIssue(category))
    && (!normalizedQuery || text.toLowerCase().includes(normalizedQuery) || (detail ?? '').toLowerCase().includes(normalizedQuery))
  )

  return { query, setQuery, issuesOnly, setIssuesOnly, verbose, setVerbose, autoFollow, setAutoFollow, endRef, matches }
}

function formatLogTimestamp(value: string | null | undefined): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleTimeString(undefined, { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function TaskLogLine({ number, category, text, detail, occurredAt, depth }: {
  number: number
  category: TaskLogCategory
  text: string
  detail?: string | null
  occurredAt?: string | null
  depth?: number
}) {
  const timestamp = formatLogTimestamp(occurredAt)
  return (
    <div
      className="sq-task-line"
      data-category={category}
      data-has-time={timestamp ? 'true' : undefined}
      style={{ paddingLeft: depth != null ? depth * 18 + 22 : 8 }}
    >
      <span className="sq-task-line-no">{number}</span>
      {timestamp ? (
        <time
          dateTime={occurredAt ?? undefined}
          title={occurredAt ?? undefined}
          className="sq-task-line-time"
        >
          {timestamp}
        </time>
      ) : null}
      <div className="min-w-0 whitespace-pre-wrap break-words">
        {text}
        {detail ? <div className="mt-0.5 text-[var(--sq-text-tertiary)]">{detail}</div> : null}
      </div>
    </div>
  )
}

interface TaskLogPanelProps {
  viewer: ReturnType<typeof useTaskLogPanel>
  active: boolean
  hasLogs: boolean
  issueCount: number
  getLogText: () => string | Promise<string>
  taskId: number | null
  treeActions?: ReactNode
  pageActions?: ReactNode
  emptyMessage?: string | null
  children: ReactNode
}

export function TaskLogPanel({ viewer, active, hasLogs, issueCount, getLogText, taskId, treeActions, pageActions,
  emptyMessage = hasLogs ? null : active ? 'Waiting for live log stream…' : 'This task produced no log output.', children }: TaskLogPanelProps) {
  const { query, setQuery, issuesOnly, setIssuesOnly, verbose, setVerbose, autoFollow, setAutoFollow, endRef } = viewer
  const [copied, setCopied] = useState(false)
  const [exporting, setExporting] = useState<'copy' | 'download' | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])

  const isAbortError = (caught: unknown) => caught instanceof Error && caught.name === 'AbortError'

  const copyLogs = async () => {
    if (exporting) return
    setExporting('copy')
    try {
      const text = await getLogText()
      if (!mountedRef.current) return
      await navigator.clipboard.writeText(text)
      if (!mountedRef.current) return
      setCopied(true)
      message.success('Logs copied to clipboard')
    } catch (caught) {
      if (!isAbortError(caught) && mountedRef.current) message.error('Failed to copy logs')
    } finally {
      if (mountedRef.current) setExporting(null)
    }
  }

  const downloadLogs = async () => {
    if (exporting) return
    setExporting('download')
    try {
      const text = await getLogText()
      if (!mountedRef.current) return
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `task-${taskId}-log.txt`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (caught) {
      if (!isAbortError(caught) && mountedRef.current) message.error('Failed to download logs')
    } finally {
      if (mountedRef.current) setExporting(null)
    }
  }

  return (
    <div role="tabpanel" className="animate-step-enter px-6 pb-4 pt-0">
      <div className="sticky top-0 z-10 -mx-6 mb-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-6 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-8 w-52 items-center gap-1.5 rounded-lg border border-[var(--sq-border-subtle)] bg-[var(--sq-bg-canvas)] px-2.5 transition-colors focus-within:border-squid-blue focus-within:bg-[var(--sq-bg-surface)] focus-within:ring-[3px] focus-within:ring-squid-blue/12">
            <SearchOutlined aria-hidden="true" className="text-[12px] text-[var(--sq-text-tertiary)]" />
            <input
              type="search"
              aria-label="Filter logs"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter logs..."
              className="w-full border-0 bg-transparent text-[12.5px] text-[var(--sq-text-primary)] outline-none placeholder:text-[var(--sq-text-tertiary)]"
            />
          </label>

          <div className="inline-flex h-8 items-stretch rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-canvas)] p-0.5">
            <button type="button" aria-pressed={!issuesOnly} onClick={() => setIssuesOnly(false)}
              className={`inline-flex cursor-pointer items-center rounded-[6px] border-0 px-2.5 text-[12px] font-medium transition-colors ${!issuesOnly ? 'bg-[var(--sq-bg-surface)] text-[var(--sq-text-primary)] shadow-[var(--sq-shadow-xs)]' : 'bg-transparent text-[var(--sq-text-tertiary)] hover:text-[var(--sq-text-primary)]'}`}>
              All
            </button>
            <button type="button" aria-pressed={issuesOnly} onClick={() => setIssuesOnly(true)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border-0 px-2.5 text-[12px] font-medium transition-colors ${issuesOnly ? 'bg-[var(--sq-bg-surface)] text-[var(--sq-danger)] shadow-[var(--sq-shadow-xs)]' : 'bg-transparent text-[var(--sq-text-tertiary)] hover:text-[var(--sq-text-primary)]'}`}>
              <span>Issues</span>
              {issueCount > 0 ? <span className="rounded-full bg-[var(--sq-danger-soft)] px-1.5 text-[10px] font-semibold tabular-nums text-[var(--sq-danger)]">{issueCount}</span> : null}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {active ? (
            <button type="button" onClick={() => setAutoFollow((current) => !current)}
              className={`sq-btn sq-btn-sm ${autoFollow ? 'sq-btn-secondary !border-squid-blue/35 !bg-squid-blue/[0.06] !text-squid-blue' : 'sq-btn-quiet'}`}
              title="Automatically scroll to newest log output" aria-pressed={autoFollow}>
              <VerticalAlignBottomOutlined aria-hidden="true" />
              <span>{autoFollow ? 'Following' : 'Follow'}</span>
            </button>
          ) : null}
          <label className="mx-1 inline-flex cursor-pointer select-none items-center gap-1.5 text-[12.5px] text-[var(--sq-text-secondary)]">
            <Switch size="small" checked={verbose} onChange={setVerbose} aria-label="Verbose" />
            <span>Verbose</span>
          </label>
          {treeActions}
          <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={!hasLogs || exporting != null} aria-busy={exporting === 'copy' || undefined} onClick={() => void copyLogs()}>
            {copied ? <CheckOutlined aria-hidden="true" className="text-emerald-600" /> : <CopyOutlined aria-hidden="true" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={taskId == null || !hasLogs || exporting != null} aria-busy={exporting === 'download' || undefined} onClick={() => void downloadLogs()}>
            <DownloadOutlined aria-hidden="true" />
            <span>Download</span>
          </button>
          {pageActions}
        </div>
      </div>

      <div className="sq-task-log-surface rounded-[12px] border border-black/[0.06] bg-[#fafaf9]/65 p-2">
        {emptyMessage ? <div className="px-3 py-10 text-center text-[13px] text-[var(--sq-text-tertiary)]">{emptyMessage}</div> : children}
        <div ref={endRef} />
      </div>
    </div>
  )
}
