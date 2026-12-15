import { useState, type KeyboardEvent } from 'react'
import { Button, Input, Tooltip } from 'antd'
import { CloseOutlined, CompassOutlined, PlusOutlined } from '@ant-design/icons'
import { buildContextPrefix, type PageContext } from './pageContext'

interface ComposerProps {
  /** A run is active or a message is being sent: typing stays possible, sending does not. */
  disabled: boolean
  running: boolean
  stopping: boolean
  /** The run is paused for the person's approval. */
  awaiting?: boolean
  pageContext?: PageContext | null
  contextAttached?: boolean
  onToggleContext?: (attached: boolean) => void
  onSend: (text: string) => Promise<boolean>
  onStop: () => void
}

export default function Composer({
  disabled,
  running,
  stopping,
  awaiting,
  pageContext,
  contextAttached = true,
  onToggleContext,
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

  return (
    <div className="flex flex-col gap-1.5">
      <div className="sq-asst-composer-box">
        {chipLabel ? (
          <div className="mb-1.5 flex items-center gap-1.5">
            {contextAttached ? (
              <Tooltip title={prefixPreview ? `Included visibly as "${prefixPreview}" when sent. Click × to exclude.` : undefined}>
                <span className="sq-asst-context-chip" data-testid="context-chip">
                  <CompassOutlined className="text-[11px]" aria-hidden />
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
                className="inline-flex items-center gap-1 rounded-md border border-dashed border-[var(--sq-border-control)] bg-transparent px-2 py-0.5 text-[11px] text-[var(--sq-text-tertiary)] hover:border-[var(--sq-accent)] hover:text-[var(--sq-accent-text)] cursor-pointer"
                onClick={() => onToggleContext(true)}
              >
                <PlusOutlined className="text-[10px]" aria-hidden />
                <span>Attach {chipLabel}</span>
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-end gap-2">
          <Input.TextArea
            aria-label="Message to the assistant"
            autoSize={{ minRows: 1, maxRows: 6 }}
            value={text}
            disabled={disabled}
            placeholder={awaiting ? 'Waiting for your approval' : running ? 'Answering…' : 'Ask the assistant…'}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
          />
          {running ? (
            <Button danger size="middle" loading={stopping} onClick={onStop}>Stop</Button>
          ) : (
            <Button type="primary" size="middle" disabled={disabled || !trimmed} onClick={() => void submit()}>Send</Button>
          )}
        </div>
      </div>
      <div className="px-0.5 text-[11px] text-[var(--sq-text-tertiary)]">Enter to send · Shift+Enter for a new line</div>
    </div>
  )
}
