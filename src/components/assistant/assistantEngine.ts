export type LocalHarnessId = 'claude-code' | 'codex' | 'gemini-cli'

/**
 * Client-side representation of the selected agent harness.
 * Today only `{ kind: 'builtin' }` runs on Squid Server; local ACP harnesses are prepared here
 * so wiring the runner later only requires enabling entries and passing this choice to the server.
 */
export type AssistantEngine =
  | { kind: 'builtin' }
  | { kind: 'local'; harness: LocalHarnessId }

export interface LocalHarnessOption {
  id: LocalHarnessId
  name: string
  available: boolean
}

export const DEFAULT_ASSISTANT_ENGINE: AssistantEngine = { kind: 'builtin' }

export const LOCAL_HARNESS_OPTIONS: readonly LocalHarnessOption[] = [
  { id: 'claude-code', name: 'Claude Code', available: false },
  { id: 'codex', name: 'Codex', available: false },
  { id: 'gemini-cli', name: 'Gemini CLI', available: false },
]

export function formatEngineLabel(engine: AssistantEngine, builtinModelName?: string | null): string {
  if (engine.kind === 'builtin') {
    return builtinModelName ? `Built-in · ${builtinModelName}` : 'Built-in'
  }

  const found = LOCAL_HARNESS_OPTIONS.find((item) => item.id === engine.harness)
  return found ? found.name : engine.harness
}
