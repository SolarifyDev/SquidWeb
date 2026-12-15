import { useEffect, useRef } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { toolLabel, type ThreadEntry, type ToolEntry } from './thread'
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

const STATUS_TEXT: Record<ToolEntry['status'], string> = { running: 'running', ok: 'ok', error: 'error', stopped: 'stopped' }

function ToolRow({ entry }: { entry: ToolEntry }) {
  const color = entry.status === 'error' ? 'text-red-600' : entry.status === 'running' ? 'text-slate-500' : 'text-emerald-700'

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

function Entry({ entry }: { entry: ThreadEntry }) {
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

export default function ThreadView({ entries, working, endNote }: { entries: ThreadEntry[]; working: boolean; endNote?: EndNote | null }) {
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' })
  }, [entries])

  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      {entries.map((entry) => <Entry key={entry.key} entry={entry} />)}
      {working ? <div className="text-xs text-slate-500">The assistant is working...</div> : null}
      {endNote ? <EndMarker note={endNote} /> : null}
      <div ref={end} />
    </div>
  )
}
