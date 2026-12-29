import { useEffect, useRef, useState } from 'react'
import type { PackageAdvice } from 'pages/apis/builtInPackages'
import { canAsk, failureOf, isOpenAdvice, quoteOf, reasonOf, standingOf, type PublishForm, type Suggestion } from './suggestions'
import { usePackageAdvice } from './usePackageAdvice'

function titleOf({ kind, name, value, isSecret }: Suggestion) {
  if (kind === 'port') return `Port ${value}`
  if (kind === 'healthPath') return `Page to check: ${value}`
  if (value) return `Variable ${name} with the value ${value}`

  return isSecret ? `Variable ${name}, a secret` : `Variable ${name}`
}

interface ItemProps {
  suggestion: Suggestion
  /** What the form holds instead; absent when the suggestion is in the form. */
  open?: { now?: string }
  /** Where the form is. */
  where?: string
  /** Why it is not offered, for one that was not used. */
  note?: string
  disabled: boolean
  onUse: () => void
}

export function SuggestionItem({ suggestion, open, where = 'above', note, disabled, onUse }: ItemProps) {
  const { file, line } = suggestion
  const done = useRef<HTMLParagraphElement>(null)
  const pressed = useRef(false)
  const reason = reasonOf(suggestion)
  const quote = quoteOf(suggestion)
  const title = titleOf(suggestion)
  const place = [file, line ? `${file ? 'line' : 'Line'} ${line}` : ''].filter(Boolean).join(', ')

  // The button that was pressed is gone.
  useEffect(() => {
    if (open || !pressed.current) return
    pressed.current = false
    done.current?.focus()
  }, [open])

  return (
    <li className="apps-suggestion">
      <p className="apps-strong m-0 break-words">{title}</p>
      {reason ? <p className="m-0 mt-1 break-words text-[13.5px]">The AI says: <q>{reason}</q></p> : null}
      {place ? <p className="apps-muted m-0 mt-1 break-words">{place}{quote ? <>: <code>{quote}</code></> : null}</p> : null}
      {open?.now ? <p className="m-0 mt-1 whitespace-pre-wrap break-words text-[13.5px]">It would replace {open.now}</p> : null}
      {open
        ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm mt-2" disabled={disabled} aria-label={`Use it: ${title}`} onClick={() => { pressed.current = true; onUse() }}>Use it</button>
        : <p ref={done} tabIndex={-1} className="apps-muted m-0 mt-2">{note ?? (suggestion.value ? `Filled in ${where}. You can still change it.` : `Added ${where}. Type its value there.`)}</p>}
    </li>
  )
}

function Answer({ advice, form, disabled, onUse }: { advice: PackageAdvice; form: PublishForm; disabled: boolean; onUse: (suggestion: Suggestion) => void }) {
  const [used, setUsed] = useState<string[]>([])
  const shown = (advice.proposals ?? []).flatMap((proposal) => {
    const standing = standingOf(proposal, form)

    return standing && (standing.state === 'open' || used.includes(proposal.id)) ? [{ suggestion: proposal as Suggestion, open: standing.state === 'open' ? { now: standing.now } : undefined }] : []
  })

  if (shown.length === 0) return <p className="m-0 mt-2 text-[13.5px]" role="status">There is nothing the AI can fill in here.</p>

  return (
    <>
      <p className="apps-muted m-0 mt-1" role="status">An AI can be wrong. Nothing changes until you use a suggestion.</p>
      <ul className="apps-suggestions">
        {shown.map(({ suggestion, open }) => <SuggestionItem key={suggestion.id} suggestion={suggestion} open={open} disabled={disabled} onUse={() => { setUsed((ids) => [...ids, suggestion.id]); onUse(suggestion) }} />)}
      </ul>
    </>
  )
}

interface SuggestionsCardProps {
  spaceId: number
  packageId: string
  version: string
  packageSha256: string
  form: PublishForm
  disabled: boolean
  /** Fills the form; nothing is published by it. */
  onUse: (suggestion: Suggestion) => void
}

/** What an AI suggests for an uploaded project. It is asked only when somebody presses the button, under which stands what is sent and to whom. */
export function SuggestionsCard({ spaceId, packageId, version, packageSha256, form, disabled, onUse }: SuggestionsCardProps) {
  const { advice, error, busy, ask, cancel } = usePackageAdvice(spaceId, packageId, version, packageSha256)
  const [asked, setAsked] = useState(false)

  if (!error && !(advice && (advice.available || asked || (advice.status && advice.status !== 'Failed')))) return null

  const isOpen = advice !== null && isOpenAdvice(advice)
  const failure = advice?.status === 'Failed' ? failureOf(advice) : null

  return (
    <section className="sq-list-card mt-5 p-5" aria-label="Suggestions">
      <h2 className="apps-heading">Suggestions</h2>
      {isOpen ? (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="m-0 text-[13.5px]" role="status">The AI is looking at your project… You can publish without waiting for it.</p>
          <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={busy} onClick={() => void cancel()}>Stop</button>
        </div>
      ) : null}
      {advice?.status === 'Done' ? <Answer key={advice.id} advice={advice} form={form} disabled={disabled} onUse={onUse} /> : null}
      {failure ? <p className="m-0 mt-2 text-[13.5px]" role="status">{failure.text}</p> : null}
      {error ? <p className="apps-error" role="alert">{error}</p> : null}
      {advice && canAsk(advice) ? (
        <>
          <button type="button" className="sq-btn sq-btn-neutral mt-3" aria-describedby="app-advice-sends" disabled={busy || disabled} onClick={() => { setAsked(true); void ask() }}>{failure ? 'Ask again' : 'Ask AI to look at this project'}</button>
          <p id="app-advice-sends" className="apps-muted m-0 mt-2 break-words">Sends the project&apos;s file names and chosen files, with secrets hidden, to {advice.provider} ({advice.model}).</p>
        </>
      ) : null}
    </section>
  )
}
