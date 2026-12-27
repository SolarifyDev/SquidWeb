import { useCallback, useEffect, useRef, useState } from 'react'
import { appSetupEventsPath, getAppSetup, type AppSetup } from 'pages/apis/appSetups'
import { pause } from 'utils/followLive'
import { ASK_MS, followWork, isRefusal, whileInSight } from 'utils/followWork'
import { isSetupOver } from './setups'

interface FollowSetup {
  setupId: number
  signal: AbortSignal
  onSetup: (setup: AppSetup) => void
  /** The first read failed. It is tried again unless it was refused. */
  onFailed: (error: unknown) => void
}

async function readFirst({ setupId, signal, onFailed }: FollowSetup): Promise<AppSetup | null> {
  while (!signal.aborted) {
    try {
      return await getAppSetup(setupId)
    } catch (error) {
      if (signal.aborted) return null
      onFailed(error)
      if (isRefusal(error)) return null
      await pause(ASK_MS, signal)
    }
  }

  return null
}

async function followSetup(follow: FollowSetup) {
  const { setupId, signal, onSetup, onFailed } = follow
  const first = await readFirst(follow)
  if (!first || signal.aborted) return

  onSetup(first)
  if (isSetupOver(first)) return

  const round = new AbortController()
  const endRound = () => round.abort()
  signal.addEventListener('abort', endRound)
  const keep = (setup: AppSetup) => {
    if (signal.aborted) return
    onSetup(setup)
    if (isSetupOver(setup)) endRound()
  }

  try {
    await followWork({
      path: appSetupEventsPath(setupId),
      after: () => 0,
      signal: round.signal,
      ask: () => getAppSetup(setupId),
      onAnswer: keep,
      onEvent: (_, data) => {
        const { state } = data as { state?: AppSetup }
        if (state) keep(state)
      },
      onConnection: () => {},
    })
  } catch (error) {
    if (!isRefusal(error)) throw error
    onFailed(error)
  } finally {
    signal.removeEventListener('abort', endRound)
  }
}

/** A publish as it happens, until it is over. */
export function useAppSetup(setupId: number) {
  const [setup, setSetup] = useState<AppSetup | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [round, setRound] = useState(0)
  const shown = useRef(0)

  useEffect(() => {
    const leaving = new AbortController()

    if (shown.current !== setupId) {
      shown.current = setupId
      setSetup(null)
      setError(null)
    }

    void whileInSight(leaving.signal, (signal) => followSetup({
      setupId,
      signal,
      onSetup: (next) => { setSetup(next); setError(null) },
      onFailed: setError,
    }))

    return () => leaving.abort()
  }, [setupId, round])

  return { setup, error, reload: useCallback(() => setRound((value) => value + 1), []) }
}
