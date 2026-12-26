import { useCallback, useMemo, useState } from 'react'
import type { AssistantAvailability } from 'pages/apis/assistantConversation'
import { getAuthUser } from 'utils/auth'
import {
  DEFAULT_ASSISTANT_ENGINE,
  localEngineOptions,
  readRememberedEngine,
  resolveEngine,
  writeRememberedEngine,
  type AssistantEngine,
  type LocalEngineOption,
} from './assistantEngine'
import { useMyComputers, type MyComputers } from './useMyComputers'

/** How often the computers are read again while the panel is open, so "online" stays close to true. */
const COMPUTERS_POLL_MS = 20_000

/** What availability says when nothing has been read yet, and for a server that cannot pair computers: only the built-in assistant, as before. */
export const BUILTIN_ONLY: AssistantAvailability = { available: true, builtin: true, localEngines: false, supportsLocal: false }

export interface EngineChoice {
  /** The engine a new conversation starts on; null when nothing can answer. */
  engine: AssistantEngine | null
  /** The computers are still being read and the person's choice is one of them: sending waits, so the answer does not go to a different engine than they chose. */
  pending: boolean
  options: LocalEngineOption[]
  computers: MyComputers
  /** The person picked it: used now and remembered for this person in this browser. */
  choose: (engine: AssistantEngine) => void
  /** Used for the conversation about to start, but not remembered (continuing a question with the built-in assistant). */
  useOnce: (engine: AssistantEngine) => void
  /** Drops a choice made for one conversation, so the remembered one applies again. */
  forgetOnce: () => void
}

/**
 * Which engine a new conversation uses. The person's own choice (remembered per person in this browser) wins when it can be used;
 * when it cannot (the computer is off, the tool lost its sign-in) the next one that can is used without a word, and the remembered
 * choice is kept for when it works again.
 */
export function useEngineChoice(availability: AssistantAvailability, open: boolean): EngineChoice {
  const userId = getAuthUser()?.id
  const [remembered, setRemembered] = useState(() => readRememberedEngine(userId))
  const [once, setOnce] = useState<AssistantEngine | null>(null)
  const readsComputers = availability.supportsLocal && availability.localEngines
  const computers = useMyComputers(open && readsComputers, COMPUTERS_POLL_MS)
  const options = useMemo(() => localEngineOptions(computers.runners), [computers.runners])

  const engine = useMemo(
    () => resolveEngine(once ?? remembered, availability, options),
    [availability, once, options, remembered],
  )

  const choose = useCallback((next: AssistantEngine) => {
    writeRememberedEngine(userId, next)
    setRemembered(next)
    setOnce(null)
  }, [userId])

  const useOnce = useCallback((next: AssistantEngine) => setOnce(next), [])
  const forgetOnce = useCallback(() => setOnce(null), [])

  const pending = open && readsComputers && !computers.loaded && (once ?? remembered)?.kind === 'local'

  return { engine: availability.supportsLocal ? engine : DEFAULT_ASSISTANT_ENGINE, pending, options, computers, choose, useOnce, forgetOnce }
}
