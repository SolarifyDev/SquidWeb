import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Button } from 'antd'
import {
  ArrowDownOutlined,
  CheckCircleOutlined,
  CheckOutlined,
  ClockCircleOutlined,
  CloudServerOutlined,
  CopyOutlined,
  LaptopOutlined,
  MinusCircleOutlined,
  ReloadOutlined,
  StopOutlined,
} from '@ant-design/icons'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { toolLabel, type ApprovalEntry, type AssistantEntry, type ThreadEntry, type ToolEntry } from './thread'
import type { RunFailureAction } from './assistantErrors'
import CommandBlock from './CommandBlock'
import { operationHeading } from './approvalTargets'
import ApprovalCard from './ApprovalCard'
import SuggestionChips from './SuggestionChips'
import type { SuggestionChip } from './suggestions'
import { retryNotice, type ModelRetry } from './retry'
import { silenceNotice } from './silence'
import { formatDurationMs, ToolStepGroup } from './ToolStepList'
import TaskProgressCard from './TaskProgressCard'
import './assistantMarkdown.css'

export interface EndNote {
  kind: 'stopped' | 'failed' | 'incomplete'
  text: string
  /** A command the person can run to fix it, shown below the sentence with a copy button. */
  command?: string
  /** What the command does, said above it. */
  commandLabel?: string
  /** The next steps that fit this failure; without it the note offers a plain Retry. */
  actions?: RunFailureAction[]
}

const SAFE_LINK = /^(https?:|mailto:)/i

// Model output is untrusted (a log or repo file can steer it), so nothing in it may make the browser fetch or navigate on its own.
export const SAFE_MARKDOWN: Components = {
  // An image would load as soon as it renders, sending whatever is in its URL to another host: show it as text instead.
  img: ({ src, alt }) => <span className="break-all">[image{alt ? `: ${alt}` : ''}{src ? ` (${src})` : ''}]</span>,
  a: ({ href, children }) => {
    if (!href || !SAFE_LINK.test(href.trim())) return <span>{children}</span>

    return <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>
  },
}

export interface ApprovalActions {
  busyId: string | null
  onApprove: (planId: string, summary?: string) => void
  onReject: (planId: string) => void
}

const DEPLOYING_TEXT = 'Approved — deploying…'
const OUTCOME_TEXT = {
  approved: 'Approved',
  rejected: 'Rejected',
  expired: 'Expired',
  stopped: 'Not decided: the run was stopped',
} as const

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)

    return () => clearInterval(timer)
  }, [active])

  return now
}

function OutcomeIcon({ outcome }: { outcome: NonNullable<ApprovalEntry['approval']['outcome']> }) {
  switch (outcome) {
    case 'approved':
      return <CheckCircleOutlined aria-hidden />
    case 'rejected':
      return <StopOutlined aria-hidden />
    case 'expired':
      return <ClockCircleOutlined aria-hidden />
    case 'stopped':
      return <MinusCircleOutlined aria-hidden />
  }
}

function InlineApproval({ entry, actions, spaceId, now }: { entry: ApprovalEntry; actions: ApprovalActions; spaceId?: number; now: number }) {
  const { approval } = entry
  const readableSummary = operationHeading(approval.confirmation?.operations?.[0]) ?? null

  if (approval.outcome) {
    const statusText = approval.outcome === 'approved' && !entry.finished ? DEPLOYING_TEXT : OUTCOME_TEXT[approval.outcome]

    return (
      <div role="status" data-testid="approval-outcome" data-outcome={approval.outcome} className="sq-asst-approval-outcome">
        <OutcomeIcon outcome={approval.outcome} />
        <span className="font-medium">{statusText}</span>
        {readableSummary ? <span className="min-w-0 truncate text-[var(--sq-text-tertiary)]">· {readableSummary}</span> : null}
      </div>
    )
  }

  // Defensive guard: a settled/finished entry without an outcome must never render live Approve/Reject buttons.
  if (entry.finished) {
    return (
      <div role="status" data-testid="approval-outcome" data-outcome="stopped" className="sq-asst-approval-outcome">
        <OutcomeIcon outcome="stopped" />
        <span className="font-medium">{OUTCOME_TEXT.stopped}</span>
        {readableSummary ? <span className="min-w-0 truncate text-[var(--sq-text-tertiary)]">· {readableSummary}</span> : null}
      </div>
    )
  }

  return (
    <div className="my-0.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--sq-warning)]">
        <ClockCircleOutlined aria-hidden />
        <span>Waiting for your approval</span>
      </div>
      <ul className="m-0 list-none p-0">
        <ApprovalCard
          approval={{ confirmation: approval.confirmation, expiresAt: approval.expiresAt }}
          spaceId={spaceId}
          now={now}
          busy={actions.busyId != null}
          onApprove={(heading) => actions.onApprove(approval.planId, heading ?? readableSummary ?? undefined)}
          onReject={() => actions.onReject(approval.planId)}
        />
      </ul>
    </div>
  )
}

function AssistantMessage({ entry, isStreaming }: { entry: AssistantEntry; isStreaming: boolean }) {
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current)
  }, [])

  const copy = async () => {
    const writeText = navigator.clipboard?.writeText

    if (typeof writeText !== 'function') return

    try {
      await writeText.call(navigator.clipboard, entry.text)
      setCopied(true)
      if (copyTimer.current) clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard API unavailable (non-secure context or denied).
    }
  }

  return (
    <div className="group sq-asst-reply" data-testid="assistant-message">
      <div className="assistant-markdown break-words text-[var(--sq-text-primary)]">
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={SAFE_MARKDOWN} urlTransform={(url) => url}>
          {entry.text}
        </ReactMarkdown>
      </div>
      {!isStreaming && entry.text.trim() ? (
        <div className="mt-1 flex justify-start opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            className="sq-asst-copy-btn"
            aria-label={copied ? 'Copied response' : 'Copy response'}
            onClick={() => void copy()}
          >
            {copied ? <CheckOutlined aria-hidden /> : <CopyOutlined aria-hidden />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      ) : null}
    </div>
  )
}

function WorkingBanner({ entries, runStartedAt, lastActivityAt, modelRetry, waiting = false, now }: { entries: ThreadEntry[]; runStartedAt?: number | null; lastActivityAt?: number | null; modelRetry?: ModelRetry | null; waiting?: boolean; now: number }) {
  const runningTool = [...entries].reverse().find((item): item is ToolEntry => item.kind === 'tool' && item.status === 'running')
  const lastEntry = entries[entries.length - 1]
  const label = waiting
    ? 'Waiting for your computer…'
    : runningTool
    ? `Running ${toolLabel(runningTool.name)}…`
    : lastEntry?.kind === 'assistant'
      ? 'Responding…'
      : 'Thinking…'
  const elapsedMs = runStartedAt != null ? Math.max(0, now - runStartedAt) : 0
  const showElapsed = runStartedAt != null && elapsedMs >= 2000
  const showSlowHint = runStartedAt != null && elapsedMs >= 20000
  // While the computer has not taken the run, nothing can come: that is not the model being quiet.
  const silence = waiting ? null : silenceNotice(now, lastActivityAt ?? null)
  const retrying = retryNotice(modelRetry ?? null, now)

  return (
    <div className="sq-asst-working" role="status" data-testid="working-indicator" data-silent={silence ? 'true' : undefined}>
      <div className="flex min-w-0 items-center gap-2">
        <span className="sq-breath-dot flex-shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {showElapsed ? <span className="flex-shrink-0 tabular-nums text-[11px] text-[var(--sq-text-tertiary)]">{formatDurationMs(elapsedMs)}</span> : null}
        {showSlowHint && !silence ? <span className="hidden text-[11px] text-[var(--sq-text-tertiary)] sm:inline">· still working</span> : null}
      </div>
      {waiting ? <div className="text-[11.5px] leading-snug text-[var(--sq-text-tertiary)]" data-testid="waiting-notice">It starts as soon as your computer picks it up. If it stays offline for about 2 minutes, the answer stops.</div> : null}
      {retrying ? <div className="text-[11.5px] leading-snug text-[var(--sq-warning)]" data-testid="retry-notice">{retrying}</div> : null}
      {silence ? <div className="text-[11.5px] leading-snug text-[var(--sq-warning)]" data-testid="silence-notice">{silence}</div> : null}
    </div>
  )
}

interface EndMarkerProps {
  note: EndNote
  onRetry?: () => void
  canRetry: boolean
  onOpenMyComputer?: () => void
  onContinueWithBuiltin?: () => void
}

function EndMarkerActions({ note, onRetry, canRetry, onOpenMyComputer, onContinueWithBuiltin }: EndMarkerProps) {
  const actions = note.actions ?? []

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {actions.includes('retry') && onRetry && canRetry ? (
        <Button size="small" icon={<ReloadOutlined aria-hidden />} className="!h-6 !px-2 text-xs" onClick={onRetry}>Try again</Button>
      ) : null}
      {actions.includes('myComputer') && onOpenMyComputer ? (
        <Button size="small" icon={<LaptopOutlined aria-hidden />} className="!h-6 !px-2 text-xs" onClick={onOpenMyComputer}>Manage computers</Button>
      ) : null}
      {actions.includes('builtin') && onContinueWithBuiltin && canRetry ? (
        <Button size="small" icon={<CloudServerOutlined aria-hidden />} className="!h-6 !px-2 text-xs" onClick={onContinueWithBuiltin}>Continue with Built-in</Button>
      ) : null}
    </div>
  )
}

function EndMarker(props: EndMarkerProps) {
  const { note, onRetry, canRetry } = props
  const isFailed = note.kind === 'failed'

  if (note.actions) {
    return (
      <div
        role="alert"
        data-testid="end-failed"
        className="flex flex-col gap-2 rounded-lg border border-[var(--sq-danger-soft)] bg-[var(--sq-danger-soft)] px-2.5 py-2 text-xs text-[var(--sq-danger)]"
      >
        <span>{note.text}</span>
        {note.command ? (
          <div>
            {note.commandLabel ? <div className="mb-1 text-[11.5px]">{note.commandLabel}</div> : null}
            <CommandBlock command={note.command} copyLabel="Copy the command" testId="end-command" />
          </div>
        ) : null}
        <EndMarkerActions {...props} />
      </div>
    )
  }

  return (
    <div
      role={isFailed ? 'alert' : 'status'}
      data-testid={`end-${note.kind}`}
      className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
        isFailed
          ? 'border-[var(--sq-danger-soft)] bg-[var(--sq-danger-soft)] text-[var(--sq-danger)]'
          : 'border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] text-[var(--sq-text-secondary)]'
      }`}
    >
      <span>{note.text}</span>
      {onRetry && canRetry ? (
        <Button size="small" type="text" icon={<ReloadOutlined aria-hidden />} className="!h-6 !px-2 text-xs" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  )
}

type GroupedItem =
  | { kind: 'single'; entry: Exclude<ThreadEntry, ToolEntry> }
  | { kind: 'tools'; key: string; entries: ToolEntry[] }
  | { kind: 'task'; key: string; taskId: number }

/** Calls in a row are one group; below the first group that waits for a task comes that task's card, once however often it is waited for. */
function groupEntries(entries: ThreadEntry[]): GroupedItem[] {
  const result: GroupedItem[] = []

  for (const entry of entries) {
    if (entry.kind === 'tool') {
      const prev = result[result.length - 1]
      if (prev?.kind === 'tools') prev.entries.push(entry)
      else result.push({ kind: 'tools', key: `group-${entry.key}`, entries: [entry] })
    } else {
      result.push({ kind: 'single', entry })
    }
  }

  const shown = new Set<number>()

  return result.flatMap((item) => {
    if (item.kind !== 'tools') return [item]

    const cards = item.entries.flatMap(({ taskId }): GroupedItem[] => {
      if (taskId == null || shown.has(taskId)) return []
      shown.add(taskId)

      return [{ kind: 'task', key: `task-${taskId}`, taskId }]
    })

    return [item, ...cards]
  })
}

interface ThreadViewProps {
  entries: ThreadEntry[]
  working: boolean
  runStartedAt?: number | null
  /** When the run last sent anything; with `working`, it decides whether to say the model has been silent. */
  lastActivityAt?: number | null
  /** The model call failed and is waited on to be tried again. */
  modelRetry?: ModelRetry | null
  spaceId?: number
  endNote?: EndNote | null
  approvalActions?: ApprovalActions
  suggestions?: SuggestionChip[]
  onSelectSuggestion?: (chip: SuggestionChip) => void
  onRetry?: () => void
  scrollRef?: RefObject<HTMLDivElement>
  /** A run for the person's computer is queued and the computer has not taken it yet. */
  waitingForComputer?: boolean
  onOpenMyComputer?: () => void
  /** Starts a new built-in conversation with the last question typed in, not sent. Left out when the built-in assistant is not available. */
  onContinueWithBuiltin?: () => void
}

function ThreadView({
  entries,
  working,
  runStartedAt,
  lastActivityAt,
  modelRetry,
  spaceId,
  endNote,
  approvalActions,
  suggestions = [],
  onSelectSuggestion,
  onRetry,
  scrollRef,
  waitingForComputer = false,
  onOpenMyComputer,
  onContinueWithBuiltin,
}: ThreadViewProps) {
  const end = useRef<HTMLDivElement>(null)
  const [pinned, setPinned] = useState(true)

  const needsTicker = working || entries.some((entry) =>
    (entry.kind === 'approval' && entry.approval.outcome == null) ||
    (entry.kind === 'tool' && entry.status === 'running'),
  )
  const now = useNow(needsTicker)

  useEffect(() => {
    const container = scrollRef?.current

    if (!container) return
    const onScroll = () => {
      const distance = container.scrollHeight - container.scrollTop - container.clientHeight
      setPinned(distance < 72)
    }

    container.addEventListener('scroll', onScroll, { passive: true })
    return () => container.removeEventListener('scroll', onScroll)
  }, [scrollRef])

  useEffect(() => {
    if (!pinned) return
    end.current?.scrollIntoView?.({ block: 'end' })
  }, [entries, working, endNote, suggestions.length, pinned])

  // A task's card grows by itself, with no new entry in the thread.
  const keepEndInSight = useCallback(() => {
    if (pinned) end.current?.scrollIntoView?.({ block: 'end' })
  }, [pinned])

  const grouped = useMemo(() => groupEntries(entries), [entries])
  const lastEntryKey = entries[entries.length - 1]?.key

  const jumpToLatest = () => {
    setPinned(true)
    end.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' })
  }

  return (
    <div className="flex flex-col gap-2.5" aria-live="polite">
      {grouped.map((item) => {
        if (item.kind === 'tools') return <ToolStepGroup key={item.key} entries={item.entries} now={now} />
        if (item.kind === 'task') return <TaskProgressCard key={item.key} taskId={item.taskId} onGrow={keepEndInSight} />

        const { entry } = item
        if (entry.kind === 'approval') return approvalActions ? <InlineApproval key={entry.key} entry={entry} actions={approvalActions} spaceId={spaceId} now={now} /> : null
        if (entry.kind === 'user') return <div key={entry.key} className="sq-asst-user-msg" data-testid="user-message">{entry.text}</div>

        return <AssistantMessage key={entry.key} entry={entry} isStreaming={working && entry.key === lastEntryKey} />
      })}

      {working ? <WorkingBanner entries={entries} runStartedAt={runStartedAt} lastActivityAt={lastActivityAt} modelRetry={modelRetry} waiting={waitingForComputer} now={now} /> : null}
      {endNote ? <EndMarker note={endNote} onRetry={onRetry} canRetry={!working} onOpenMyComputer={onOpenMyComputer} onContinueWithBuiltin={onContinueWithBuiltin} /> : null}
      {!working && suggestions.length > 0 && onSelectSuggestion ? (
        <SuggestionChips items={suggestions} onSelect={onSelectSuggestion} />
      ) : null}
      {!pinned && entries.length > 0 ? (
        <button type="button" className="sq-asst-jump-btn" onClick={jumpToLatest}>
          <ArrowDownOutlined aria-hidden />
          <span>Jump to latest</span>
        </button>
      ) : null}
      <div ref={end} />
    </div>
  )
}

export default memo(ThreadView)
