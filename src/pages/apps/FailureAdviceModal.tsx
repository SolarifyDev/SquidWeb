import { useEffect, useRef, useState } from 'react'
import { Modal } from 'antd'
import type { AppDetail, FailureAdvice } from 'pages/apis/apps'
import { SuggestionItem } from './SuggestionsCard'
import { canAsk, failureOf, isOpenAdvice, standingOf, type PublishForm, type SettingsFill, type Suggestion } from './suggestions'
import { useAppVariables } from './useAppVariables'
import { useFailureAdvice } from './usePackageAdvice'
import { isChanged, withSuggested } from './variables'

/** The ones this page knows, with what they are about. The value of a secret is for the person to type, whatever the answer holds. */
function suggestionsOf({ proposals }: FailureAdvice) {
  return (proposals ?? [])
    .filter(({ kind, name, value }) => (kind === 'variable' ? name : (kind === 'port' || kind === 'healthPath') && value))
    .map((proposal) => (proposal.isSecret ? { ...proposal, value: null } : proposal) as Suggestion)
}

interface AnswerProps {
  advice: FailureAdvice
  app: AppDetail
  /** The one the settings publish. */
  version: string | undefined
  filled: SettingsFill | null
  onFill: (filled: SettingsFill) => void
}

/** What the AI said. Its suggestions are held against what the app's settings hold, and only fill them. */
function Answer({ advice, app, version, filled, onFill }: AnswerProps) {
  const { answer, rows: held } = useAppVariables(app, version)
  const [used, setUsed] = useState<string[]>([])
  const rows = filled?.rows ?? held
  const { explanation } = advice
  const variables = answer.state === 'shown' && answer.variables.canEdit ? answer : null
  const form: PublishForm = {
    port: app.kind === 'dockerfile' ? filled?.port ?? String(app.containerPort ?? '') : null,
    healthPath: filled?.healthPath ?? app.healthPath ?? '',
    // One the project names and the app has no value of is what it may miss.
    rows: variables ? rows.filter((row) => row.stored || row.suggested || isChanged(row)) : null,
    // One the project's Variables page gives is changed only there.
    buildTime: variables ? [...variables.known.filter(({ buildTime }) => buildTime), ...variables.variables.items.filter(({ isFromVariablesPage, part }) => isFromVariablesPage && !part)].map(({ name }) => name) : [],
  }
  const suggestions = suggestionsOf(advice)

  const use = ({ id, kind, name, value, isSecret }: Suggestion) => {
    setUsed((ids) => [...ids, id])
    onFill({ ...filled, ...(kind === 'port' ? { port: value ?? '' } : kind === 'healthPath' ? { healthPath: value ?? '' } : { rows: withSuggested(rows, name ?? '', value ?? null, Boolean(isSecret)) }) })
  }

  return (
    <>
      {explanation ? (
        <>
          <p className="m-0 mt-3 break-words text-[13.5px]">The AI says: <q>{explanation.text}</q></p>
          {explanation.quote ? <p className="apps-muted apps-quoted m-0 mt-1 break-words">{explanation.line ? `Line ${explanation.line}` : 'From the text'}: <code>{explanation.quote}</code></p> : null}
        </>
      ) : null}
      {!explanation && suggestions.length === 0 ? <p className="m-0 mt-3 text-[13.5px]">The AI found no reason in what it was sent. The technical log shows more.</p> : null}
      {suggestions.length > 0 && answer.state !== 'loading' ? (
        <ul className="apps-suggestions">
          {suggestions.map((suggestion) => {
            const standing = standingOf(suggestion, form)
            const note = used.includes(suggestion.id) ? undefined : standing ? 'Your app has this already.' : 'This cannot be filled in from here.'

            return <SuggestionItem key={suggestion.id} suggestion={suggestion} open={standing?.state === 'open' ? { now: standing.now } : undefined} where="under Settings" note={note} disabled={false} onUse={() => use(suggestion)} />
          })}
        </ul>
      ) : null}
    </>
  )
}

/** Where the question stands, in a sentence; '' before anybody asked. */
function stateOf(advice: FailureAdvice | null, unread: string | null) {
  if (unread) return `What would be sent could not be read, so nothing can be sent. ${unread}`
  if (!advice) return 'Getting what would be sent…'
  if (isOpenAdvice(advice)) return 'The AI is looking at it… You can close this, it goes on by itself.'
  if (advice.status === 'Done') return 'An AI can be wrong. Nothing changes until you use a suggestion.'
  if (advice.status === 'Failed') return failureOf(advice).text

  if (advice.available) return ''

  // There is a model, but no text: Squid could not make sure that no value is left in it, or nothing was written.
  return advice.provider ? 'There is nothing Squid can safely show you and send. The technical log may tell more.' : failureOf({ ...advice, resultCode: 'not_available' }).text
}

function Question({ app, taskId, version, filled, onFill }: Omit<AnswerProps, 'advice'> & { taskId: number }) {
  const { advice, unread, error, busy, ask, cancel } = useFailureAdvice(app.projectId, taskId)
  const state = useRef<HTMLDivElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const pressed = useRef(false)
  const maySend = advice !== null && canAsk(advice)

  // The button that was pressed may be gone, and another text has to be read first.
  useEffect(() => {
    if (busy || !pressed.current) return
    pressed.current = false
    ;(text.current ?? state.current)?.focus()
  }, [busy])

  const press = (work: () => Promise<void>) => {
    pressed.current = true
    void work()
  }

  return (
    <>
      <div ref={state} tabIndex={-1} role="status" className="text-[13.5px] empty:hidden">{stateOf(advice, unread)}</div>
      {advice && isOpenAdvice(advice) ? <button type="button" className="sq-btn sq-btn-neutral sq-btn-sm mt-3" disabled={busy} onClick={() => press(cancel)}>Stop</button> : null}
      {advice?.status === 'Done' ? <Answer key={advice.id} advice={advice} app={app} version={version} filled={filled} onFill={onFill} /> : null}
      {maySend && advice.text && advice.textSha256 ? (
        <>
          <p className="m-0 mt-3 break-words text-[13.5px]">This goes to <strong>{advice.provider}</strong> ({advice.model}), with Squid&apos;s own instructions to the AI, which hold nothing of your app:</p>
          <div key={advice.textSha256} ref={text} className="apps-sent" tabIndex={0} role="region" aria-label="The whole text that is sent">{advice.text}</div>
          <p className="m-0 mt-3 text-[13.5px]">Values of your variables were taken out. What your app writes can hold other private data that Squid cannot recognise, so read it before you send it.</p>
          {error ? <p className="apps-error" role="alert">{error}</p> : null}
          <button type="button" className={`sq-btn sq-btn-primary mt-3 ${busy ? 'is-loading' : ''}`} aria-busy={busy} disabled={busy} onClick={() => press(ask)}>
            {busy ? <span className="sq-btn-spinner" aria-hidden /> : null}Send this to {advice.provider}
          </button>
        </>
      ) : (
        <>
          {maySend ? <p className="m-0 mt-3 text-[13.5px]">The text could not be read, so nothing can be sent. Close this and open it again.</p> : null}
          {error ? <p className="apps-error" role="alert">{error}</p> : null}
        </>
      )}
    </>
  )
}

interface FailureAdviceModalProps extends Omit<AnswerProps, 'advice' | 'filled' | 'onFill'> {
  /** Of the publish that failed. */
  taskId: number
  open: boolean
  /** With what was used, for the settings; null when nothing was. */
  onClose: (filled: SettingsFill | null) => void
}

/** Asks an AI why a publish failed. Opening it sends nothing: it shows the whole text first, and only here is the button that sends it. */
export function FailureAdviceModal({ app, taskId, version, open, onClose }: FailureAdviceModalProps) {
  const [filled, setFilled] = useState<SettingsFill | null>(null)

  return (
    <Modal open={open} title="Ask AI why it failed" footer={null} width={620} destroyOnClose maskClosable={false} onCancel={() => onClose(filled)} afterClose={() => setFilled(null)}>
      <Question app={app} taskId={taskId} version={version} filled={filled} onFill={setFilled} />
      {filled ? <button type="button" className="sq-btn sq-btn-primary mt-4" onClick={() => onClose(filled)}>Look at it in Settings</button> : null}
    </Modal>
  )
}
