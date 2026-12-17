import { Tag } from 'antd'
import CommandBlock from 'components/assistant/CommandBlock'
import ToolMark from 'components/assistant/ToolMark'
import { onlineText, platformText, toolState } from 'components/assistant/myComputer'
import { absoluteTime } from 'components/apiKeys/apiKeyModel'
import type { AssistantRunner, AssistantRunnerHarness } from 'pages/apis/assistantRunner'

const ACTION_NAME = { 'sign-in': 'sign-in', check: 'safety check', 'install-adapter': 'add-on' } as const

/** Ready tools first, then the ones with something to do, each group in the computer's order. */
export function readyFirst(tools: readonly AssistantRunnerHarness[]): AssistantRunnerHarness[] {
  return [...tools].sort((a, b) => Number(b.ready) - Number(a.ready))
}

/** One AI tool of a computer: `Ready`, or what is wrong with it and, when it only needs signing in, the command for that. */
export function ToolStatus({ tool }: { tool: AssistantRunnerHarness }) {
  const state = toolState(tool)

  return (
    <div className="flex flex-col gap-1.5" data-testid={`tool-${tool.id}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px]">
        <ToolMark id={tool.id} name={tool.displayName} />
        <span className="font-medium text-[var(--sq-text-primary)]">{tool.displayName}</span>
        {tool.version ? <span className="text-[12px] text-[var(--sq-text-tertiary)]">{tool.version}</span> : null}
        {state.kind === 'ready' ? <Tag color="green" className="!mr-0">Ready</Tag> : <Tag color="orange" className="!mr-0 !whitespace-normal">{state.text}</Tag>}
      </div>
      {state.kind === 'action' ? (
        <div className="max-w-[560px]">
          <div className="mb-1 text-[12.5px] text-[var(--sq-text-secondary)]">{state.intro}</div>
          <CommandBlock command={state.command} copyLabel={`Copy the ${ACTION_NAME[state.action]} command for ${tool.displayName}`} />
        </div>
      ) : null}
    </div>
  )
}

function ComputerRow({ runner, onRemove }: { runner: AssistantRunner; onRemove: (runner: AssistantRunner) => void }) {
  const details = [platformText(runner.platform), runner.version ? `Version ${runner.version}` : ''].filter(Boolean).join(' · ')

  return (
    <li
      className="rounded-[12px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-4 py-3.5"
      data-testid={`computer-${runner.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--sq-text-primary)]" title={runner.name}>{runner.name}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[12.5px] text-[var(--sq-text-tertiary)]">
            <span className="inline-flex items-center gap-1.5" title={runner.lastSeenDate ? `Last seen ${absoluteTime(runner.lastSeenDate)}` : undefined}>
              <span className={`inline-block h-2 w-2 rounded-full ${runner.online ? 'bg-emerald-500' : 'bg-[var(--sq-border-control)]'}`} aria-hidden />
              <span data-testid={`computer-${runner.id}-status`}>{onlineText(runner)}</span>
            </span>
            {details ? <><span className="opacity-45" aria-hidden>·</span><span>{details}</span></> : null}
          </div>
        </div>
        <button type="button" className="sq-btn sq-btn-neutral" aria-label={`Remove ${runner.name}`} onClick={() => onRemove(runner)}><span>Remove</span></button>
      </div>

      <div className="mt-3 border-t border-[var(--sq-border-hairline)] pt-3">
        {runner.harnesses.length === 0 ? (
          <div className="text-[13px] text-[var(--sq-text-tertiary)]">No AI tool found on this computer yet. Install one such as Claude Code, Codex or Gemini CLI.</div>
        ) : (
          <ul className="m-0 list-none space-y-3 p-0">
            {readyFirst(runner.harnesses).map((tool) => <li key={tool.id}><ToolStatus tool={tool} /></li>)}
          </ul>
        )}
      </div>
    </li>
  )
}

export function ComputerList({ runners, onRemove }: { runners: readonly AssistantRunner[]; onRemove: (runner: AssistantRunner) => void }) {
  return (
    <ul className="m-0 list-none space-y-2.5 p-0" aria-label="Your computers">
      {[...runners].sort((a, b) => Number(b.online) - Number(a.online)).map((runner) => <ComputerRow key={runner.id} runner={runner} onRemove={onRemove} />)}
    </ul>
  )
}
