import { useCallback, useEffect, useRef, useState } from 'react'
import { pairingFailureText } from 'components/assistant/assistantErrors'
import { createAssistantRunnerPairing, listAssistantRunners, type AssistantRunner, type AssistantRunnerPairing } from 'pages/apis/assistantRunner'

/** How often Squid is asked whether the new computer has appeared. Only while the dialog is open. */
export const PAIRING_POLL_MS = 3000
/** The computer reports its AI tools a moment after it connects: wait this long for them before saying none were found. */
export const TOOLS_WAIT_MS = 30_000

export type PairingPhase = 'creating' | 'waiting' | 'expired' | 'failed' | 'connected'

export interface ComputerPairing {
  phase: PairingPhase
  /** The one-time code. It lives in this state only while the dialog is open: it is never put in a URL, storage or a log. */
  pairing: AssistantRunnerPairing | null
  failure: string | null
  /** The computer that connected, as last read. */
  runner: AssistantRunner | null
  /** This screen's clock, ticking once a second while a code is waiting, for the countdown. */
  now: number
  /** The tools did not show up in time. */
  toolsMissing: boolean
  newCode: () => void
}

interface PairingState {
  phase: PairingPhase
  pairing: AssistantRunnerPairing | null
  failure: string | null
  runner: AssistantRunner | null
  toolsMissing: boolean
}

const IDLE: PairingState = { phase: 'creating', pairing: null, failure: null, runner: null, toolsMissing: false }

/**
 * The connect-a-computer flow. While `open` it makes a code, counts down to its end, and watches the person's computers for one that is
 * not in `knownIds` (the ones listed when the dialog opened). Nothing is asked of the server once the dialog is closed.
 */
export function useComputerPairing(open: boolean, knownIds: readonly string[], onConnected: () => void): ComputerPairing {
  const [state, setState] = useState<PairingState>(IDLE)
  const [now, setNow] = useState(() => Date.now())
  const [round, setRound] = useState(0)
  const known = useRef(knownIds)
  known.current = knownIds
  // The computers there were when the dialog opened: a computer not among them is the new one, even after the page lists it too.
  const baseline = useRef<readonly string[]>([])
  const announced = useRef(false)
  const connected = useRef(onConnected)
  connected.current = onConnected

  useEffect(() => {
    if (!open) return

    baseline.current = known.current
    announced.current = false
  }, [open])

  // A code for this round, made when the dialog opens and each time "New code" is pressed.
  useEffect(() => {
    if (!open) {
      setState(IDLE)
      return
    }

    let current = true

    setState(IDLE)
    createAssistantRunnerPairing().then(
      (pairing) => current && (setNow(Date.now()), setState({ ...IDLE, phase: 'waiting', pairing })),
      (error) => current && setState({ ...IDLE, phase: 'failed', failure: pairingFailureText(error) }),
    )

    return () => { current = false }
  }, [open, round])

  const waiting = state.phase === 'waiting'
  const expiresAt = state.pairing ? Date.parse(state.pairing.expiresAt) : NaN

  // The countdown, and the end of the code.
  useEffect(() => {
    if (!open || !(waiting || state.phase === 'connected')) return

    const timer = window.setInterval(() => setNow(Date.now()), 1000)

    return () => window.clearInterval(timer)
  }, [open, state.phase, waiting])

  useEffect(() => {
    if (waiting && Number.isFinite(expiresAt) && now >= expiresAt) setState((previous) => ({ ...previous, phase: 'expired' }))
  }, [expiresAt, now, waiting])

  // Looking for the new computer, and then for its tools. It stops when the code ends, when the tools are in, or when they took too long.
  const watching = open && (waiting || (state.phase === 'connected' && !state.toolsMissing && (state.runner?.harnesses.length ?? 0) === 0))
  useEffect(() => {
    if (!watching) return

    let current = true
    let seenAt: number | null = null
    let addedId: string | null = null

    const look = async () => {
      try {
        const runners = await listAssistantRunners()

        if (!current) return
        const added = runners.find((runner) => (addedId ? runner.id === addedId : !baseline.current.includes(runner.id)))

        if (!added) return
        addedId = added.id
        seenAt ??= Date.now()
        const missing = added.harnesses.length === 0 && Date.now() - seenAt >= TOOLS_WAIT_MS

        setState((previous) => (previous.phase === 'waiting' || previous.phase === 'connected' ? { ...previous, phase: 'connected', runner: added, toolsMissing: missing } : previous))
        if (!announced.current) {
          announced.current = true
          connected.current()
        }
      } catch {
        // The next look tries again; the code is still good.
      }
    }

    const timer = window.setInterval(() => void look(), PAIRING_POLL_MS)

    return () => {
      current = false
      window.clearInterval(timer)
    }
  }, [watching])

  const newCode = useCallback(() => setRound((value) => value + 1), [])

  return { ...state, now, newCode }
}
