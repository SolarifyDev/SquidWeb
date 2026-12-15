import { useEffect, useRef, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { toolLabel, type ApprovalEntry, type ThreadEntry, type ToolEntry } from './thread'
import ApprovalCard from './ApprovalCard'
import './assistantMarkdown.css'

export interface EndNote {
  kind: 'stopped' | 'failed'
  text: string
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

const STATUS_TEXT: Record<ToolEntry['status'], string> = { running: 'running', waiting: 'waiting for approval', ok: 'ok', rejected: 'rejected', expired: 'expired', blocked: 'blocked', error: 'error', stopped: 'stopped' }

function ToolRow({ entry }: { entry: ToolEntry }) {
  const color = entry.status === 'error' ? 'text-red-600' : entry.status === 'waiting' ? 'text-amber-700' : entry.status === 'running' || entry.status === 'stopped' ? 'text-slate-500' : 'text-emerald-700'

  return (
    <details className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs" data-testid="tool-row">
      <summary className="cursor-pointer select-none" title={entry.name}>
        <span className="text-slate-800">{toolLabel(entry.name)}</span>
        <span className={`ml-2 ${color}`}>{STATUS_TEXT[entry.status]}</span>
      </summary>
      <div className="mt-1 font-mono text-slate-500">{entry.name}</div>
      {entry.preview ? <pre className="mt-1 mb-0 max-h-48 overflow-auto whitespace-pre-wrap break-words text-slate-700">{entry.preview}</pre> : <div className="mt-1 text-slate-500">No output yet.</div>}
    </details>
  )
}

export interface ApprovalActions {
  busyId: string | null
  onApprove: (planId: string) => void
  onReject: (planId: string) => void
}

const DEPLOYING_TEXT = 'Approved — deploying…'
const OUTCOME_TEXT = { approved: 'Approved', rejected: 'Rejected', expired: 'Expired', stopped: 'Not decided: the run was stopped' } as const

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)

    return () => clearInterval(timer)
  }, [active])

  return now
}

function InlineApproval({ entry, actions }: { entry: ApprovalEntry; actions: ApprovalActions }) {
  const { approval } = entry
  const now = useNow(approval.outcome == null)

  if (approval.outcome) return <div role="status" data-testid="approval-outcome" className="text-xs text-slate-500">{approval.outcome === 'approved' && !entry.finished ? DEPLOYING_TEXT : OUTCOME_TEXT[approval.outcome]}</div>

  return (
    <div>
      <div className="mb-1 text-xs font-medium text-amber-700">Waiting for your approval</div>
      <ul className="m-0 list-none p-0">
        <ApprovalCard approval={{ confirmation: approval.confirmation, expiresAt: approval.expiresAt }} now={now} busy={actions.busyId != null} onApprove={() => actions.onApprove(approval.planId)} onReject={() => actions.onReject(approval.planId)} />
      </ul>
    </div>
  )
}

function Entry({ entry, actions }: { entry: ThreadEntry; actions?: ApprovalActions }) {
  if (entry.kind === 'approval') return actions ? <InlineApproval entry={entry} actions={actions} /> : null

  if (entry.kind === 'user') {
    return <div className="ml-8 self-end whitespace-pre-wrap break-words rounded-lg bg-sky-600 px-3 py-2 text-sm text-white" data-testid="user-message">{entry.text}</div>
  }

  if (entry.kind === 'tool') return <ToolRow entry={entry} />

  return (
    <div className="assistant-markdown mr-8 break-words rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-900" data-testid="assistant-message">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={SAFE_MARKDOWN} urlTransform={(url) => url}>{entry.text}</ReactMarkdown>
    </div>
  )
}

function EndMarker({ note }: { note: EndNote }) {
  const color = note.kind === 'failed' ? 'text-red-600' : 'text-slate-500'

  return <div role={note.kind === 'failed' ? 'alert' : 'status'} data-testid={`end-${note.kind}`} className={`text-xs ${color}`}>{note.text}</div>
}

export default function ThreadView({ entries, working, endNote, approvalActions }: { entries: ThreadEntry[]; working: boolean; endNote?: EndNote | null; approvalActions?: ApprovalActions }) {
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' })
  }, [entries])

  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      {entries.map((entry) => <Entry key={entry.key} entry={entry} actions={approvalActions} />)}
      {working ? <div className="text-xs text-slate-500">The assistant is working...</div> : null}
      {endNote ? <EndMarker note={endNote} /> : null}
      <div ref={end} />
    </div>
  )
}
