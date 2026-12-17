import type { AssistantAvailability, AssistantConversationEngine, LocalEngineRequest } from 'pages/apis/assistantConversation'
import type { AssistantRunner } from 'pages/apis/assistantRunner'
import { onlineText, toolState } from './myComputer'

/** Who answers a conversation, as the client chooses it. The built-in engine is the server's own model; `local` is an AI tool on one of the person's computers. */
export type AssistantEngine =
  | { kind: 'builtin' }
  | { kind: 'local'; runnerId: string; harness: string }

export type LocalEngine = Extract<AssistantEngine, { kind: 'local' }>

export const DEFAULT_ASSISTANT_ENGINE: AssistantEngine = { kind: 'builtin' }

/** The words for a computer's tool: `Claude Code · Mars's MacBook`. */
export function localEngineLabel(toolName: string, computerName: string): string {
  return `${toolName} · ${computerName}`
}

/** One tool of one computer, as the picker lists it. `reason` says why it cannot be chosen. */
export interface LocalEngineOption {
  key: string
  /** Null for a computer that reported no tool at all. */
  engine: LocalEngine | null
  label: string
  runnerId: string
  computerName: string
  /** The computer's state in words: `Online`, or when it was last seen. */
  computerStatus: string
  /** The tool's id and name; null for a computer that reported no tool. */
  tool: { id: string; name: string } | null
  usable: boolean
  online: boolean
  /** Why it cannot be chosen, in words for the person; null when it can. */
  reason: string | null
  /** The tool is on an online computer and has one thing to do to be ready: choosing it opens AI Agent in the personal settings, where the command is. */
  needsSetUp: boolean
}

/** A tool can be chosen when its computer is online and the tool itself is ready. */
export function localEngineOptions(runners: readonly AssistantRunner[], now: number = Date.now()): LocalEngineOption[] {
  return runners.flatMap((runner) => {
    const computerStatus = onlineText(runner, now)
    const common = { runnerId: runner.id, computerName: runner.name, computerStatus, online: runner.online }

    if (runner.harnesses.length === 0) {
      return [{ ...common, key: `${runner.id}:none`, engine: null, label: runner.name, tool: null, usable: false, reason: 'No AI tool found on this computer', needsSetUp: false }]
    }

    return runner.harnesses.map((harness): LocalEngineOption => {
      const state = toolState(harness)
      const reason = !runner.online ? computerStatus : state.kind === 'ready' ? null : state.text

      return {
        ...common,
        key: `${runner.id}:${harness.id}`,
        engine: { kind: 'local', runnerId: runner.id, harness: harness.id },
        label: localEngineLabel(harness.displayName, runner.name),
        tool: { id: harness.id, name: harness.displayName },
        usable: reason == null,
        reason,
        needsSetUp: runner.online && state.kind === 'action',
      }
    })
  })
}

export function sameEngine(a: AssistantEngine | null | undefined, b: AssistantEngine | null | undefined): boolean {
  if (!a || !b) return a === b
  if (a.kind === 'builtin' || b.kind === 'builtin') return a.kind === b.kind

  return a.runnerId === b.runnerId && a.harness === b.harness
}

export function isEngineUsable(engine: AssistantEngine, availability: Pick<AssistantAvailability, 'builtin' | 'localEngines'>, options: readonly LocalEngineOption[]): boolean {
  if (engine.kind === 'builtin') return availability.builtin
  if (!availability.localEngines) return false

  return options.some((option) => option.usable && sameEngine(option.engine, engine))
}

/**
 * The engine a new conversation starts on: the one asked for when it can be used, else the built-in one, else the first tool that works.
 * Null when nothing can answer. Falling back is silent; whoever asked is not told.
 */
export function resolveEngine(preferred: AssistantEngine | null, availability: Pick<AssistantAvailability, 'builtin' | 'localEngines'>, options: readonly LocalEngineOption[]): AssistantEngine | null {
  if (preferred && isEngineUsable(preferred, availability, options)) return preferred
  if (availability.builtin) return DEFAULT_ASSISTANT_ENGINE
  if (!availability.localEngines) return null

  return options.find((option) => option.usable)?.engine ?? null
}

/** What goes to the server for a new conversation: only a computer is named; the built-in engine is what is left out. */
export function engineRequest(engine: AssistantEngine | null): LocalEngineRequest | undefined {
  return engine?.kind === 'local' ? { kind: 'local', runnerId: engine.runnerId, harness: engine.harness } : undefined
}

/** The engine of a conversation the server returned. A server from before computers sends none: that is the built-in engine. */
export function conversationEngine(engine: AssistantConversationEngine | null | undefined): AssistantEngine {
  return engine?.kind === 'local' && engine.runnerId && engine.harness ? { kind: 'local', runnerId: engine.runnerId, harness: engine.harness } : DEFAULT_ASSISTANT_ENGINE
}

/** The label of a conversation's engine for its fixed place in the composer. */
export function conversationEngineLabel(engine: AssistantConversationEngine | null | undefined, builtinModelName?: string | null): string {
  if (engine?.kind !== 'local') return builtinModelName ? `Built-in · ${builtinModelName}` : 'Built-in'

  return localEngineLabel(engine.harnessName || engine.harness || 'Your computer', engine.runnerName || 'your computer')
}

export function formatEngineLabel(engine: AssistantEngine | null, builtinModelName?: string | null, options: readonly LocalEngineOption[] = []): string {
  if (engine == null) return 'Connect your computer'
  if (engine.kind === 'builtin') return builtinModelName ? `Built-in · ${builtinModelName}` : 'Built-in'

  return options.find((option) => sameEngine(option.engine, engine))?.label ?? engine.harness
}

const REMEMBERED_ENGINE_KEY_PREFIX = 'squid:assistant:engine:v1:'

function isStoredEngine(value: unknown): value is AssistantEngine {
  const engine = value as { kind?: string; runnerId?: unknown; harness?: unknown } | null

  if (engine?.kind === 'builtin') return true

  return engine?.kind === 'local' && typeof engine.runnerId === 'string' && typeof engine.harness === 'string'
}

/** The engine this person chose last in this browser; storage that is off or holds something else is no choice. */
export function readRememberedEngine(userId: number | string | null | undefined): AssistantEngine | null {
  if (userId == null) return null

  try {
    const stored = JSON.parse(window.localStorage.getItem(`${REMEMBERED_ENGINE_KEY_PREFIX}${userId}`) ?? 'null')

    return isStoredEngine(stored) ? stored : null
  } catch {
    return null
  }
}

export function writeRememberedEngine(userId: number | string | null | undefined, engine: AssistantEngine) {
  if (userId == null) return

  try {
    window.localStorage.setItem(`${REMEMBERED_ENGINE_KEY_PREFIX}${userId}`, JSON.stringify(engine))
  } catch {
    // Private browsing or disabled storage: the choice only lasts for this screen.
  }
}
