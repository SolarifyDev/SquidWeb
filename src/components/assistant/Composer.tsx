import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Input } from 'antd'
import type { TextAreaRef } from 'antd/es/input/TextArea'
import { ArrowUpOutlined, CloseOutlined, CompassOutlined, LoadingOutlined, PlusOutlined } from '@ant-design/icons'
import { DEFAULT_ASSISTANT_ENGINE, type AssistantEngine } from './assistantEngine'
import EnginePicker from './EnginePicker'
import type { PageContext } from './pageContext'

const PENDING_FOCUS_TIMEOUT_MS = 5000

interface ComposerProps {
  /** A run is active, a message is being sent, or a thread is loading: sending is disabled. */
  disabled: boolean
  running: boolean
  stopping: boolean
  sending?: boolean
  loading?: boolean
  /** The run is paused for the person's approval. */
  awaiting?: boolean
  /** Whether the drawer is currently open (gates admin model name refresh). */
  active?: boolean
  /** Incremented by parent when selection / New conversation should move focus into the composer. */
  focusSeq?: number
  pageContext?: PageContext | null
  contextAttached?: boolean
  onToggleContext?: (attached: boolean) => void
  engine?: AssistantEngine
  onEngineChange?: (next: AssistantEngine) => void
  /** Replaces the engine picker: the fixed label of a conversation that exists, or the picker with the person's computers. */
  engineSlot?: ReactNode
  /** Text to put in the box (a question carried to another conversation); each new `seq` replaces what is typed. */
  draft?: { seq: number; text: string } | null
  /** Said in the empty box when nothing can be sent yet. */
  unavailableText?: string
  registerPopoverDismiss?: (dismiss: (() => boolean) | null) => void
  onSend: (text: string) => Promise<boolean>
  onStop: () => void
}

export default function Composer({
  disabled,
  running,
  stopping,
  sending = false,
  loading = false,
  awaiting = false,
  active = true,
  focusSeq = 0,
  pageContext,
  contextAttached = true,
  onToggleContext,
  engine = DEFAULT_ASSISTANT_ENGINE,
  onEngineChange,
  engineSlot,
  draft = null,
  unavailableText,
  registerPopoverDismiss,
  onSend,
  onStop,
}: ComposerProps) {
  const [text, setText] = useState('')
  const shellRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<TextAreaRef>(null)
  const lastHandledFocusSeq = useRef(0)
  const pendingFocusSeq = useRef(0)
  const stateRef = useRef({ disabled, running })
  stateRef.current = { disabled, running }
  const trimmed = text.trim()
  const handledDraft = useRef(0)

  useEffect(() => {
    if (!draft || draft.seq === handledDraft.current) return
    handledDraft.current = draft.seq
    setText(draft.text)
    textareaRef.current?.resizableTextArea?.textArea?.focus()
  }, [draft])

  const isInsideDrawer = (target: EventTarget | null): boolean => {
    if (!(target instanceof Node)) return false
    const drawer = shellRef.current?.closest('.sq-asst-drawer')
    if (drawer) return drawer.contains(target)
    return Boolean(shellRef.current?.contains(target))
  }

  const isFocusOutsideDrawer = (target: EventTarget | null): boolean => {
    if (!(target instanceof Node) || target === document.body || target === document.documentElement) return false
    return !isInsideDrawer(target)
  }

  useEffect(() => {
    if (focusSeq <= 0 || focusSeq === lastHandledFocusSeq.current) return
    lastHandledFocusSeq.current = focusSeq

    // Never defer focus across a running turn; otherwise focus would jump back into the drawer when the run ends.
    if (stateRef.current.running) {
      pendingFocusSeq.current = 0
      return
    }

    pendingFocusSeq.current = focusSeq
    if (!stateRef.current.disabled) return

    const drop = () => {
      if (pendingFocusSeq.current === focusSeq) pendingFocusSeq.current = 0
    }
    const onFocusIn = (event: FocusEvent) => {
      if (isFocusOutsideDrawer(event.target)) drop()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!isInsideDrawer(event.target)) drop()
    }

    document.addEventListener('focusin', onFocusIn, true)
    document.addEventListener('pointerdown', onPointerDown, true)
    const timer = window.setTimeout(drop, PENDING_FOCUS_TIMEOUT_MS)

    return () => {
      document.removeEventListener('focusin', onFocusIn, true)
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.clearTimeout(timer)
    }
  }, [focusSeq])

  useEffect(() => {
    if (running) {
      pendingFocusSeq.current = 0
      return
    }
    if (pendingFocusSeq.current <= 0) return
    if (disabled) {
      if (!loading) pendingFocusSeq.current = 0
      return
    }
    pendingFocusSeq.current = 0
    if (isFocusOutsideDrawer(document.activeElement)) return
    textareaRef.current?.resizableTextArea?.textArea?.focus()
  }, [disabled, focusSeq, loading, running])

  const submit = async () => {
    if (disabled || !trimmed) return
    if (await onSend(trimmed)) setText('')
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    void submit()
  }

  const chipLabel = pageContext?.chipLabel ?? null
  const composerState = awaiting ? 'awaiting' : running ? 'running' : disabled ? 'disabled' : 'idle'
  const canSend = !disabled && Boolean(trimmed)
  const composerStatusText = awaiting
    ? 'Waiting for your approval'
    : sending
      ? 'Sending…'
      : loading
        ? 'Loading conversation…'
        : ''
  const placeholder = awaiting
    ? 'Waiting for your approval'
    : running
      ? 'Answering…'
      : sending
        ? 'Sending…'
        : loading
          ? 'Loading conversation…'
          : unavailableText ?? 'Ask the assistant…'

  return (
    <div className="flex flex-col gap-1.5">
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="composer-status">
        {composerStatusText}
      </span>
      <div ref={shellRef} className="sq-asst-composer-shell" data-testid="composer-shell" data-state={composerState}>
        <Input.TextArea
          ref={textareaRef}
          aria-label="Message to the assistant"
          variant="borderless"
          autoSize={{ minRows: 1, maxRows: 7 }}
          value={text}
          disabled={disabled}
          placeholder={placeholder}
          className="sq-asst-composer-input"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />

        <div className="sq-asst-composer-toolbar">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {chipLabel ? (
              contextAttached ? (
                <span className="sq-asst-context-chip" data-testid="context-chip">
                  <CompassOutlined className="flex-shrink-0 text-[11px]" aria-hidden />
                  <span className="sq-asst-context-label">
                    {pageContext?.chipKindLabel ? <span className="opacity-75">{pageContext.chipKindLabel}: </span> : null}
                    <span>{chipLabel}</span>
                  </span>
                  {onToggleContext ? (
                    <button
                      type="button"
                      className="sq-asst-context-remove"
                      aria-label="Remove page context"
                      onClick={() => onToggleContext(false)}
                    >
                      <CloseOutlined className="text-[10px]" aria-hidden />
                    </button>
                  ) : null}
                </span>
              ) : onToggleContext ? (
                <button
                  type="button"
                  data-testid="restore-context"
                  className="sq-asst-context-restore"
                  onClick={() => onToggleContext(true)}
                >
                  <PlusOutlined className="flex-shrink-0 text-[10px]" aria-hidden />
                  <span className="sq-asst-context-label">Attach {chipLabel}</span>
                </button>
              ) : null
            ) : null}

            {engineSlot !== undefined ? engineSlot : onEngineChange ? (
              <EnginePicker
                value={engine}
                onChange={onEngineChange}
                active={active}
                registerDismiss={registerPopoverDismiss}
              />
            ) : null}
          </div>

          <div className="flex flex-shrink-0 items-center">
            {running ? (
              <button
                type="button"
                aria-label="Stop"
                data-action="stop"
                disabled={stopping}
                className="sq-asst-send-btn"
                onClick={onStop}
              >
                {stopping ? (
                  <LoadingOutlined spin className="sq-asst-send-icon" aria-hidden />
                ) : (
                  <span className="sq-asst-stop-square" aria-hidden />
                )}
              </button>
            ) : (
              <button
                type="button"
                aria-label="Send"
                data-action="send"
                disabled={!canSend}
                className="sq-asst-send-btn"
                onClick={() => void submit()}
              >
                <ArrowUpOutlined className="sq-asst-send-icon" aria-hidden />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="sq-asst-composer-hint">Enter to send · Shift+Enter for a new line</div>
    </div>
  )
}
