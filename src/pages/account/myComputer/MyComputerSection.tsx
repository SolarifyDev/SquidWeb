import { useEffect, useState } from 'react'
import { Alert, Spin } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import SupportedTools from 'components/assistant/SupportedTools'
import { useMyComputers } from 'components/assistant/useMyComputers'
import { getAssistantAvailability, type AssistantAvailability } from 'pages/apis/assistantConversation'
import type { AssistantRunner } from 'pages/apis/assistantRunner'
import { ComputerList } from './ComputerList'
import { ComputerSafety } from './ComputerSafety'
import { ConnectComputerDialog } from './ConnectComputerDialog'
import { RemoveComputerDialog } from './RemoveComputerDialog'

/** How often the list is read again while the page is open, so a computer that went to sleep shows as offline. */
const LIST_POLL_MS = 15_000

/** The person's own computers, and the way to connect another. Personal settings, not administration: everyone has it. */
export function MyComputerSection() {
  const [availability, setAvailability] = useState<AssistantAvailability | null | 'failed'>(null)
  const supported = availability != null && availability !== 'failed' && availability.supportsLocal
  const computers = useMyComputers(supported, LIST_POLL_MS)
  const [connecting, setConnecting] = useState(false)
  const [removing, setRemoving] = useState<AssistantRunner | null>(null)

  useEffect(() => {
    let current = true

    getAssistantAvailability().then((result) => current && setAvailability(result), () => current && setAvailability('failed'))

    return () => { current = false }
  }, [])

  if (availability == null) return <div className="flex justify-center py-8"><Spin /></div>
  if (!supported) return <Alert type="info" showIcon message="This Squid server cannot answer on your own computer yet. Ask an administrator to update it." />

  const localOff = !availability.localEngines
  const { runners, loaded, error } = computers
  // A failed first read says so; a failed later read keeps the list there was.
  const unreadable = error != null && runners.length === 0

  const closeConnect = () => {
    setConnecting(false)
    void computers.reload()
  }

  const removed = () => {
    setRemoving(null)
    void computers.reload()
  }

  return (
    <div className="space-y-4">
      {localOff ? (
        <Alert type="warning" showIcon data-testid="local-off" message="An administrator switched off answering with your own computer. Your computers stay listed, but none can answer or be connected until it is switched on again." />
      ) : null}

      {unreadable ? <Alert type="warning" showIcon message={error} action={<button type="button" className="sq-btn sq-btn-neutral" onClick={() => void computers.reload()}><span>Try again</span></button>} /> : null}

      {!loaded ? <div className="flex justify-center py-8"><Spin /></div> : null}

      {loaded && !unreadable && runners.length === 0 ? (
        <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-6 py-8 text-center" data-testid="my-computer-empty">
          <p className="mx-auto mb-4 mt-0 max-w-[520px] text-[14px] leading-relaxed text-[var(--sq-text-secondary)]">
            Pair your own computer, and the AI tool on it (Claude Code, Codex, Gemini CLI, Antigravity, Copilot and others) answers your assistant conversations, using your own subscription.
          </p>
          <button type="button" className="sq-btn sq-btn-primary" disabled={localOff} onClick={() => setConnecting(true)}>
            <PlusOutlined className="text-[12px]" aria-hidden="true" />
            <span>Connect a computer</span>
          </button>
          <SupportedTools className="mt-5" />
        </div>
      ) : null}

      {loaded && !unreadable && runners.length === 0 ? <ComputerSafety defaultOpen /> : null}

      {loaded && runners.length > 0 ? (
        <>
          <div className="flex justify-end">
            <button type="button" className="sq-btn sq-btn-primary" disabled={localOff} onClick={() => setConnecting(true)}>
              <PlusOutlined className="text-[12px]" aria-hidden="true" />
              <span>Connect a computer</span>
            </button>
          </div>
          <ComputerList runners={runners} onRemove={setRemoving} />
          <ComputerSafety />
        </>
      ) : null}

      <ConnectComputerDialog open={connecting} knownIds={runners.map((runner) => runner.id)} onConnected={() => void computers.reload()} onClose={closeConnect} />
      <RemoveComputerDialog runner={removing} onCancel={() => setRemoving(null)} onRemoved={removed} />
    </div>
  )
}
