import { useEffect, useRef, useState } from 'react'
import { Button } from 'antd'
import { CheckOutlined, CopyOutlined } from '@ant-design/icons'

const COPIED_FEEDBACK_MS = 2000

interface CommandBlockProps {
  command: string
  /** What the copy button names, for a screen reader: `Copy the connect command`. */
  copyLabel?: string
  testId?: string
}

/** A command to run in a terminal, with a button that copies it. The command is only shown and copied: it is never stored or sent anywhere. */
export default function CommandBlock({ command, copyLabel = 'Copy command', testId }: CommandBlockProps) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const copy = async () => {
    if (timer.current) clearTimeout(timer.current)

    try {
      await navigator.clipboard.writeText(command)
      setState('copied')
    } catch {
      // Clipboard API unavailable (non-secure context or denied): the command stays selectable.
      setState('failed')
    }
    timer.current = setTimeout(() => setState('idle'), COPIED_FEEDBACK_MS)
  }

  return (
    <div>
      <div className="flex items-start gap-2 rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-canvas)] py-1.5 pl-2.5 pr-1.5">
        <code className="min-w-0 flex-1 select-all break-words py-0.5 font-mono text-[12px] leading-relaxed text-[var(--sq-text-primary)]" data-testid={testId}>{command}</code>
        <Button
          size="small"
          type="text"
          className="!h-6 flex-shrink-0 !px-2 text-xs"
          aria-label={state === 'copied' ? 'Copied' : copyLabel}
          icon={state === 'copied' ? <CheckOutlined className="text-emerald-600" aria-hidden /> : <CopyOutlined aria-hidden />}
          onClick={() => void copy()}
        >
          {state === 'copied' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <span className="sr-only" role="status">{state === 'copied' ? 'Copied' : ''}</span>
      {state === 'failed' ? <div className="mt-1 text-[11.5px] text-[var(--sq-warning)]" role="status">Could not copy. Select the command and copy it by hand.</div> : null}
    </div>
  )
}
