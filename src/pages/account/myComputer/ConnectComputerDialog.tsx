import { Alert, Modal, Spin } from 'antd'
import { CheckCircleFilled } from '@ant-design/icons'
import CommandBlock from 'components/assistant/CommandBlock'
import { formatCountdown } from 'components/assistant/approvalFormat'
import { connectCommand } from 'components/assistant/myComputer'
import type { AssistantRunner } from 'pages/apis/assistantRunner'
import { resolveAuthBaseUrl } from 'utils/apiBase'
import SupportedTools from 'components/assistant/SupportedTools'
import { ComputerSafety } from './ComputerSafety'
import { readyFirst, ToolStatus } from './ComputerList'
import { useComputerPairing } from './useComputerPairing'

interface ConnectComputerDialogProps {
  open: boolean
  /** The computers listed when the dialog opened: one that is not among them is the new one. */
  knownIds: readonly string[]
  onConnected: () => void
  onClose: () => void
}

const STEPS = [
  'Run it in a terminal on the computer you want to connect.',
  'Sign in once when the AI tool asks you to.',
  'Keep that window open. Your computer answers only while it is running.',
]

function Connected({ runner, toolsMissing }: { runner: AssistantRunner; toolsMissing: boolean }) {
  return (
    <div className="space-y-3" data-testid="pairing-connected">
      <div className="flex items-center gap-2 rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-3 py-2.5 text-[13.5px] font-medium text-[var(--sq-text-primary)]" role="status">
        <CheckCircleFilled className="text-emerald-600" aria-hidden />
        <span>{`${runner.name} is connected`}</span>
      </div>
      {runner.harnesses.length > 0 ? (
        <div>
          <div className="mb-1.5 text-[13px] font-medium text-[var(--sq-text-primary)]">AI tools found</div>
          <ul className="m-0 list-none space-y-2 p-0">
            {readyFirst(runner.harnesses).map((tool) => (
              <li key={tool.id}><ToolStatus tool={tool} /></li>
            ))}
          </ul>
        </div>
      ) : toolsMissing ? (
        <Alert type="warning" showIcon message="No supported AI tool was found on this computer yet. Install one, then connect again." />
      ) : (
        <div className="flex items-center gap-2 text-[13px] text-[var(--sq-text-secondary)]" role="status"><Spin size="small" />Looking for AI tools on this computer…</div>
      )}
    </div>
  )
}

/** Makes a one-time code, shows the command that uses it, and notices the new computer by itself. The code is destroyed with the dialog. */
export function ConnectComputerDialog({ open, knownIds, onConnected, onClose }: ConnectComputerDialogProps) {
  const flow = useComputerPairing(open, knownIds, onConnected)
  const { phase, pairing } = flow
  const done = phase === 'connected'

  return (
    <Modal
      open={open}
      title="Connect a computer"
      onCancel={onClose}
      maskClosable={false}
      // No closing animation: antd freezes a closing modal's content until it ends, which would keep the code in the DOM after Close.
      transitionName=""
      maskTransitionName=""
      destroyOnHidden
      footer={[<button key="close" type="button" className={`sq-btn ${done ? 'sq-btn-primary' : 'sq-btn-neutral'}`} onClick={onClose}><span>{done ? 'Done' : 'Cancel'}</span></button>]}
    >
      <div className="space-y-4 pt-1">
        {phase === 'creating' ? <div className="flex justify-center py-6" role="status" aria-label="Making a code"><Spin /></div> : null}

        {phase === 'failed' ? (
          <Alert
            type="error"
            showIcon
            message={flow.failure}
            action={<button type="button" className="sq-btn sq-btn-neutral" onClick={flow.newCode}><span>Try again</span></button>}
          />
        ) : null}

        {(phase === 'waiting' || phase === 'expired') && pairing ? (
          <>
            <p className="m-0 text-[13.5px] text-[var(--sq-text-secondary)]">The code below pairs one computer with your Squid account. It works once.</p>
            <SupportedTools className="!justify-start" />
            <ComputerSafety />
            <ol className="m-0 list-decimal space-y-3 pl-5 text-[13.5px] text-[var(--sq-text-primary)]">
              {STEPS.map((step, index) => (
                <li key={step}>
                  <span>{step}</span>
                  {index === 0 ? <div className="mt-2"><CommandBlock command={connectCommand(resolveAuthBaseUrl(), pairing.code)} copyLabel="Copy the connect command" testId="connect-command" /></div> : null}
                </li>
              ))}
            </ol>

            <div className="flex flex-wrap items-center justify-between gap-2">
              {phase === 'expired' ? (
                <span className="text-[13px] font-medium text-[var(--sq-danger)]" role="status">This code has expired.</span>
              ) : (
                <span className="text-[13px] tabular-nums text-[var(--sq-text-tertiary)]" data-testid="pairing-countdown">Code valid · {formatCountdown(pairing.expiresAt, flow.now)}</span>
              )}
              <button type="button" className={`sq-btn ${phase === 'expired' ? 'sq-btn-primary' : 'sq-btn-neutral'}`} onClick={flow.newCode}><span>New code</span></button>
            </div>

            {phase === 'waiting' ? (
              <div className="flex items-center gap-2 text-[13px] text-[var(--sq-text-secondary)]" role="status"><Spin size="small" />Waiting for your computer to connect…</div>
            ) : null}
          </>
        ) : null}

        {done && flow.runner ? <Connected runner={flow.runner} toolsMissing={flow.toolsMissing} /> : null}
      </div>
    </Modal>
  )
}
