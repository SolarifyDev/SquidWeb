import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { CheckCircleFilled, CopyOutlined, ExclamationCircleFilled, EyeInvisibleOutlined, EyeOutlined, LockOutlined } from '@ant-design/icons'
import { SECRET_SLOT_MAX_VALUE_LENGTH, getSecretSlot, revealSecretSlotValue, saveSecretSlotValue, type SecretSlot } from 'pages/apis/secretSlot'
import { acceptsValue, classifyFailure, failureMessage, formatTimeLeft, isRevealSlot, msUntilExpiry, slotPhase, type SecretSlotFailure, type SecretSlotPhase } from './secretSlotModel'

// The value lives only in the field's own DOM value: it is read once on submit and cleared after a save, never kept in React state, so
// it cannot show up in devtools, a re-render, an error, the URL or storage. A revealed value (reveal slots) is the same: it is held in a ref
// and written straight into a read-only field, never into React state, and both are cleared when the page is left.

const VALUE_CLASS =
  'block w-full rounded-[10px] border border-slate-900/[0.14] bg-white px-3.5 py-2.5 font-mono text-[13px] leading-relaxed text-slate-900 placeholder:text-slate-400 outline-none transition-all duration-150 hover:border-slate-900/[0.26] focus:border-squid-blue focus:ring-[3px] focus:ring-squid-blue/15'

const PHASE_LABEL: Record<SecretSlotPhase, string> = { pending: 'Waiting for you', filled: 'Saved', consumed: 'Used', expired: 'Expired' }

const PHASE_CLASS: Record<SecretSlotPhase, string> = {
  pending: 'bg-amber-50 text-amber-700 border-amber-200/80',
  filled: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
  consumed: 'bg-slate-100 text-slate-600 border-slate-200',
  expired: 'bg-slate-100 text-slate-600 border-slate-200',
}

const REVEAL_PHASE_LABEL: Record<SecretSlotPhase, string> = { pending: 'Ready to view', filled: 'Ready to view', consumed: 'Already shown', expired: 'Expired' }

const CLOSED_MESSAGE: Record<'consumed' | 'expired', string> = {
  consumed: 'Your AI tool already used this value, so it can no longer be changed here. If it needs a different value, ask it to request the secret again.',
  expired: 'This request expired before it was used. Ask your AI tool to request the secret again.',
}

function useNow(ticking: boolean) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!ticking) return

    const timer = window.setInterval(() => setNow(Date.now()), 1000)

    return () => window.clearInterval(timer)
  }, [ticking])

  return now
}

function Shell({ title = 'Secret requested', children }: { title?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[var(--sq-bg-canvas)] px-5 py-12">
      <div className="w-full max-w-[520px] rounded-[22px] border border-slate-900/[0.07] bg-white/95 px-8 py-9 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_24px_60px_-14px_rgba(15,23,42,0.12)] animate-slide-up">
        <div className="mb-6 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-squid-blue">
          <LockOutlined />{title}
        </div>
        {children}
      </div>
    </div>
  )
}

function Notice({ tone, children }: { tone: 'error' | 'success' | 'info' | 'warning'; children: ReactNode }) {
  const styles = {
    error: 'border-rose-200/80 bg-rose-50/80 text-rose-700',
    success: 'border-emerald-200/80 bg-emerald-50/80 text-emerald-700',
    info: 'border-slate-200 bg-slate-50 text-slate-600',
    warning: 'border-amber-200/80 bg-amber-50/80 text-amber-800',
  }[tone]
  const icon = tone === 'success' ? <CheckCircleFilled className="mt-0.5 flex-shrink-0 text-emerald-500" /> : <ExclamationCircleFilled className={`mt-0.5 flex-shrink-0 ${{ error: 'text-rose-500', warning: 'text-amber-500', info: 'text-slate-400' }[tone]}`} />

  return (
    <div role={tone === 'error' ? 'alert' : tone === 'warning' ? 'note' : 'status'} className={`flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-[13px] leading-relaxed ${styles}`}>
      {icon}
      <span>{children}</span>
    </div>
  )
}

function SlotSummary({ slot, phase, now }: { slot: SecretSlot; phase: SecretSlotPhase; now: number }) {
  const reveal = isRevealSlot(slot)

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <h1 className="m-0 text-[22px] font-semibold tracking-[-0.02em] text-slate-900">{slot.label}</h1>
        <span data-testid="secret-slot-state" className={`mt-1 flex-shrink-0 rounded-full border px-2.5 py-0.5 text-[12px] font-medium ${PHASE_CLASS[phase]}`}>{(reveal ? REVEAL_PHASE_LABEL : PHASE_LABEL)[phase]}</span>
      </div>
      {slot.purpose && <p className="mb-0 mt-2 text-[14px] leading-relaxed text-slate-500">{slot.purpose}</p>}

      <div className="mt-5 rounded-[12px] border border-squid-blue/25 bg-squid-blue/[0.05] px-4 py-3">
        <div className="text-[12px] font-medium text-slate-500">{reveal ? 'This value is for' : 'This value will be used for'}</div>
        <div data-testid="secret-slot-target" className="mt-1 break-all font-mono text-[15px] font-semibold text-slate-900">{slot.target}</div>
        <div className="mt-1.5 text-[12px] text-slate-500">{reveal ? 'Squid wrote this, not your AI tool. Your AI tool never saw the value.' : 'Squid wrote this, not your AI tool. Check it is where you expect before you enter the value.'}</div>
      </div>

      {acceptsValue(phase) && (
        <div className="mt-3 text-[12px] text-slate-500">
          Expires in <span data-testid="secret-slot-countdown" className="font-medium tabular-nums text-slate-700">{formatTimeLeft(msUntilExpiry(slot, now))}</span>
        </div>
      )}
    </div>
  )
}

interface ValueFormProps {
  phase: SecretSlotPhase
  saving: boolean
  error: string | null
  onSubmit: (value: string) => Promise<boolean>
}

/** Whether the browser can mask a textarea (`-webkit-text-security`); Firefox, for one, cannot, and would show the value as typed. */
export function canMaskMultilineText(): boolean {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('-webkit-text-security', 'disc')
}

const FIELD_ATTRIBUTES = {
  id: 'secret-slot-value',
  name: 'secret-slot-value',
  maxLength: SECRET_SLOT_MAX_VALUE_LENGTH,
  autoComplete: 'off',
  autoCorrect: 'off',
  autoCapitalize: 'off',
  spellCheck: false,
  'data-1p-ignore': true,
  'data-lpignore': 'true',
  placeholder: 'Paste or type the value',
} as const

function ValueForm({ phase, saving, error, onSubmit }: ValueFormProps) {
  const valueRef = useRef<HTMLTextAreaElement & HTMLInputElement>(null)
  const [canMaskMultiline] = useState(canMaskMultilineText)
  const [multiline, setMultiline] = useState(canMaskMultiline)
  const [hasValue, setHasValue] = useState(false)
  const [revealed, setRevealed] = useState(false)
  const unmaskable = multiline && !canMaskMultiline

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()

    const field = valueRef.current
    if (!field?.value || saving) return

    if (!(await onSubmit(field.value))) return

    field.value = ''
    setHasValue(false)
    setRevealed(false)
  }

  // Switching between the one-line and the multi-line field replaces the element, so whatever was typed is dropped with it.
  const toggleMultiline = () => {
    setMultiline((on) => !on)
    setHasValue(false)
    setRevealed(false)
  }

  const onInput = (event: FormEvent<HTMLTextAreaElement | HTMLInputElement>) => setHasValue(event.currentTarget.value.length > 0)

  return (
    <form onSubmit={handleSubmit} className="mt-6 space-y-3" autoComplete="off">
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label htmlFor="secret-slot-value" className="text-[13px] font-medium text-slate-700">{phase === 'filled' ? 'Replace the value' : 'Value'}</label>
          <div className="flex items-center gap-1.5">
            {!canMaskMultiline && (
              <button type="button" className="sq-btn sq-btn-neutral !h-7 !px-2 !text-[12px]" aria-pressed={multiline} onClick={toggleMultiline}>
                {multiline ? 'Single-line value' : 'Multi-line value'}
              </button>
            )}
            {!unmaskable && (
              <button type="button" className="sq-btn sq-btn-neutral !h-7 !px-2 !text-[12px]" aria-pressed={revealed} onClick={() => setRevealed((shown) => !shown)}>
                {revealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}{revealed ? 'Hide' : 'Show'}
              </button>
            )}
          </div>
        </div>
        {multiline
          ? <textarea {...FIELD_ATTRIBUTES} ref={valueRef} rows={4} data-masked={!revealed && !unmaskable} onInput={onInput} className={`${VALUE_CLASS} min-h-[96px] resize-y ${revealed || unmaskable ? '' : '[-webkit-text-security:disc]'}`} />
          : <input {...FIELD_ATTRIBUTES} ref={valueRef} type={revealed ? 'text' : 'password'} data-masked={!revealed} onInput={onInput} className={`${VALUE_CLASS} h-11`} />}
        {unmaskable && (
          <div className="mt-2"><Notice tone="warning">Your browser cannot hide multi-line text, so this value will be visible on screen as you type or paste it. Make sure nobody can see your screen.</Notice></div>
        )}
        <div className="mt-1.5 text-[12px] text-slate-500">Stored encrypted. Squid never shows it again, and your AI tool never sees it.</div>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <button type="submit" disabled={!hasValue || saving} aria-busy={saving} className="sq-btn sq-btn-primary !mt-5 w-full !h-11 !rounded-[10px] !text-[14px]">
        {saving ? <span className="sq-btn-spinner" aria-hidden /> : null}
        {saving ? 'Saving…' : phase === 'filled' ? 'Replace value' : 'Save value'}
      </button>
    </form>
  )
}

// ── Reveal slots ────────────────────────────────────────────────────────

const REVEAL_CLOSED_MESSAGE: Record<'consumed' | 'expired', string> = {
  consumed: 'This value was already shown once, and Squid no longer has it. If you did not keep it, ask your AI tool to make a new one (for example a new API key).',
  expired: 'This value expired before it was viewed, and Squid deleted it. Ask your AI tool to make a new one (for example a new API key).',
}

/** A refused reveal in the words of this page; whatever it does not name is told as for a fill slot. */
function revealFailureMessage(failure: SecretSlotFailure, error: unknown): string {
  if (failure === 'closed') return 'This value was already shown once or has expired, so it cannot be shown again.'
  if (failure === 'humanOnly') return 'Only you, signed in to Squid in your browser, can view this value: not an AI agent or an API key.'

  return failureMessage(failure, error)
}

interface RevealPanelProps {
  slotId: string
  phase: SecretSlotPhase
  onRevealed: (slot: SecretSlot) => void
  onNotFound: (message: string) => void
  onClosed: () => void
}

function RevealPanel({ slotId, phase, onRevealed, onNotFound, onClosed }: RevealPanelProps) {
  const valueRef = useRef<string>('')
  const fieldRef = useRef<HTMLInputElement>(null)
  const [revealing, setRevealing] = useState(false)
  const [shown, setShown] = useState(false)
  const [unmasked, setUnmasked] = useState(false)
  const [copied, setCopied] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Leaving the page drops the value from the ref and from the field (captured here: React detaches the ref before this cleanup runs).
  useEffect(() => () => {
    valueRef.current = ''
  }, [])

  useEffect(() => {
    const field = shown ? fieldRef.current : null
    if (!field) return

    field.value = valueRef.current

    return () => {
      field.value = ''
    }
  }, [shown])

  const reveal = async () => {
    setRevealing(true)
    setError(null)

    try {
      const revealed = await revealSecretSlotValue(slotId)
      valueRef.current = revealed.value ?? ''
      setShown(true)
      if (revealed.slot) onRevealed(revealed.slot)
    } catch (caught) {
      const failure = classifyFailure(caught)
      if (failure === 'notFound') onNotFound(failureMessage(failure, caught))
      if (failure === 'closed') onClosed()
      setError(revealFailureMessage(failure, caught))
    } finally {
      setRevealing(false)
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(valueRef.current)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  if (shown) {
    return (
      <div className="mt-6 space-y-3">
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="secret-slot-revealed" className="text-[13px] font-medium text-slate-700">Your value</label>
            <div className="flex items-center gap-1.5">
              <button type="button" className="sq-btn sq-btn-neutral !h-7 !px-2 !text-[12px]" aria-pressed={unmasked} onClick={() => setUnmasked((on) => !on)}>
                {unmasked ? <EyeInvisibleOutlined /> : <EyeOutlined />}{unmasked ? 'Hide' : 'Show'}
              </button>
              <button type="button" className="sq-btn sq-btn-neutral !h-7 !px-2 !text-[12px]" onClick={copy}>
                <CopyOutlined />Copy
              </button>
            </div>
          </div>
          <input id="secret-slot-revealed" ref={fieldRef} readOnly type={unmasked ? 'text' : 'password'} data-masked={!unmasked} autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" className={`${VALUE_CLASS} h-11`} onFocus={(event) => event.currentTarget.select()} />
        </div>

        {copied === true && <Notice tone="success">Copied to your clipboard.</Notice>}
        {copied === false && <Notice tone="error">Your browser did not allow copying. Show the value and copy it by hand.</Notice>}

        <Notice tone="warning">Squid has deleted its copy and will not show this value again. Store it somewhere safe before you leave this page.</Notice>
      </div>
    )
  }

  if (!acceptsValue(phase)) return <div className="mt-6"><Notice tone="info">{REVEAL_CLOSED_MESSAGE[phase as 'consumed' | 'expired']}</Notice></div>

  return (
    <div className="mt-6 space-y-3">
      <Notice tone="warning">Shown once — copy it now. Squid deletes its copy as soon as you reveal it and can never show it again.</Notice>

      {error && <Notice tone="error">{error}</Notice>}

      <button type="button" onClick={reveal} disabled={revealing} aria-busy={revealing} className="sq-btn sq-btn-primary !mt-5 w-full !h-11 !rounded-[10px] !text-[14px]">
        {revealing ? <span className="sq-btn-spinner" aria-hidden /> : null}
        {revealing ? 'Revealing…' : 'Reveal'}
      </button>
    </div>
  )
}

export default function SecretSlotPage() {
  const { slotId = '' } = useParams()
  const [slot, setSlot] = useState<SecretSlot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const now = useNow(slot != null)

  const load = useCallback(async () => {
    try {
      setSlot(await getSecretSlot(slotId))
      setLoadError(null)
    } catch (error) {
      setLoadError(failureMessage(classifyFailure(error), error))
    }
  }, [slotId])

  useEffect(() => {
    load()
  }, [load])

  const submit = async (value: string) => {
    setSaving(true)
    setSaveError(null)
    setSaved(false)

    try {
      setSlot(await saveSecretSlotValue(slotId, value))
      setSaved(true)
      return true
    } catch (error) {
      const failure = classifyFailure(error)
      if (failure === 'notFound') setLoadError(failureMessage(failure, error))
      if (failure === 'closed') load()
      setSaveError(failureMessage(failure, error))
      return false
    } finally {
      setSaving(false)
    }
  }

  if (loadError) return <Shell><Notice tone="error">{loadError}</Notice></Shell>

  if (!slot) return <Shell><div className="text-[14px] text-slate-500">Loading…</div></Shell>

  const phase = slotPhase(slot, now)

  if (isRevealSlot(slot)) {
    return (
      <Shell title="Secret for you">
        <SlotSummary slot={slot} phase={phase} now={now} />
        <RevealPanel slotId={slotId} phase={phase} onRevealed={setSlot} onNotFound={setLoadError} onClosed={load} />
      </Shell>
    )
  }

  return (
    <Shell>
      <SlotSummary slot={slot} phase={phase} now={now} />

      {saved && phase === 'filled' && <div className="mt-6"><Notice tone="success">Saved — you can return to your AI tool. You can replace the value here until it is used.</Notice></div>}

      {acceptsValue(phase)
        ? <ValueForm phase={phase} saving={saving} error={saveError} onSubmit={submit} />
        : <div className="mt-6"><Notice tone="info">{CLOSED_MESSAGE[phase as 'consumed' | 'expired']}</Notice></div>}
    </Shell>
  )
}
