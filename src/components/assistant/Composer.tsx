import { useState, type KeyboardEvent } from 'react'
import { Button, Input } from 'antd'

interface ComposerProps {
  /** A run is active or a message is being sent: typing stays possible, sending does not. */
  disabled: boolean
  running: boolean
  stopping: boolean
  onSend: (text: string) => Promise<boolean>
  onStop: () => void
}

export default function Composer({ disabled, running, stopping, onSend, onStop }: ComposerProps) {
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

  return (
    <div className="flex items-end gap-2">
      <Input.TextArea
        aria-label="Message to the assistant"
        autoSize={{ minRows: 1, maxRows: 6 }}
        value={text}
        disabled={disabled}
        placeholder={running ? 'The assistant is answering...' : 'Ask the assistant (Enter to send, Shift+Enter for a new line)'}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {running ? (
        <Button danger loading={stopping} onClick={onStop}>Stop</Button>
      ) : (
        <Button type="primary" disabled={disabled || !trimmed} onClick={() => void submit()}>Send</Button>
      )}
    </div>
  )
}
