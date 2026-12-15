import { useState, type KeyboardEvent } from 'react'
import { Input, Tooltip } from 'antd'
import { ArrowUpOutlined, CloseOutlined, CompassOutlined, LoadingOutlined, PlusOutlined } from '@ant-design/icons'
import { DEFAULT_ASSISTANT_ENGINE, type AssistantEngine } from './assistantEngine'
import EnginePicker from './EnginePicker'
import { buildContextPrefix, type PageContext } from './pageContext'

interface ComposerProps {
  /** A run is active or a message is being sent: sending is disabled. */
  disabled: boolean
  running: boolean
  stopping: boolean
  /** The run is paused for the person's approval. */
  awaiting?: boolean
  /** Whether the drawer is currently open (gates admin model name lookup). */
  active?: boolean
  pageContext?: PageContext | null
  contextAttached?: boolean
  onToggleContext?: (attached: boolean) => void
  engine?: AssistantEngine
  onEngineChange?: (next: AssistantEngine) => void
  onSend: (text: string) => Promise<boolean>
  onStop: () => void
}

export default function Composer({
  disabled,
  running,
  stopping,
  awaiting = false,
  active = true,
  pageContext,
  contextAttached = true,
  onToggleContext,
  engine = DEFAULT_ASSISTANT_ENGINE,
  onEngineChange,
  onSend,
  onStop,
}: ComposerProps) {
  const [text, setText] = useState('')
  const trimmed = text.trim()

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
  const prefixPreview = pageContext ? buildContextPrefix(pageContext) : null
  const composerState = awaiting ? 'awaiting' : running ? 'running' : disabled ? 'disabled' : 'idle'
  const canSend = !disabled && Boolean(trimmed)

  const sendTooltip = awaiting
    ? 'Waiting for your approval'
    : disabled
      ? 'Sending…'
      : canSend
        ? 'Send (Enter)'
        : 'Type a message to send'

  return (
    <div className="flex flex-col gap-1.5">
      <div className="sq-asst-composer-shell" data-testid="composer-shell" data-state={composerState}>
        <Input.TextArea
          aria-label="Message to the assistant"
          variant="borderless"
          autoSize={{ minRows: 1, maxRows: 7 }}
          value={text}
          disabled={disabled}
          placeholder={awaiting ? 'Waiting for your approval' : running ? 'Answering…' : 'Ask the assistant…'}
          className="sq-asst-composer-input"
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />

        <div className="sq-asst-composer-toolbar">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            {chipLabel ? (
              contextAttached ? (
                <Tooltip title={prefixPreview ? `Included visibly as "${prefixPreview}" when sent. Click × to exclude.` : undefined}>
                  <span className="sq-asst-context-chip" data-testid="context-chip">
                    <CompassOutlined className="flex-shrink-0 text-[11px]" aria-hidden />
                    <span className="truncate">
                      {pageContext?.chipKindLabel ? <span className="opacity-75">{pageContext.chipKindLabel}: </span> : null}
                      <span>{chipLabel}</span>
                    </span>
                    {onToggleContext ? (
                      <button
                        type="button"
                        className="sq-asst-context-remove"
                        aria-label="Remove page context"
                        title="Remove page context"
                        onClick={() => onToggleContext(false)}
                      >
                        <CloseOutlined className="text-[10px]" aria-hidden />
                      </button>
                    ) : null}
                  </span>
                </Tooltip>
              ) : onToggleContext ? (
                <button
                  type="button"
                  data-testid="restore-context"
                  className="sq-asst-context-restore"
                  onClick={() => onToggleContext(true)}
                >
                  <PlusOutlined className="text-[10px]" aria-hidden />
                  <span className="truncate">Attach {chipLabel}</span>
                </button>
              ) : null
            ) : null}

            {onEngineChange ? (
              <EnginePicker value={engine} onChange={onEngineChange} active={active} />
            ) : null}
          </div>

          <div className="flex flex-shrink-0 items-center">
            {running ? (
              <Tooltip title={stopping ? 'Stopping…' : 'Stop run'} placement="topRight">
                <span className="sq-asst-send-wrap">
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
                </span>
              </Tooltip>
            ) : (
              <Tooltip title={sendTooltip} placement="topRight">
                <span className="sq-asst-send-wrap">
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
                </span>
              </Tooltip>
            )}
          </div>
        </div>
      </div>

      <div className="sq-asst-composer-hint">Enter to send · Shift+Enter for a new line</div>
    </div>
  )
}
