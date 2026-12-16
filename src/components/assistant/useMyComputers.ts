import { useCallback, useEffect, useRef, useState } from 'react'
import { listAssistantRunners, type AssistantRunner } from 'pages/apis/assistantRunner'

export interface MyComputers {
  runners: AssistantRunner[]
  /** The list was read at least once. */
  loaded: boolean
  error: string | null
  /** Reads the list again; the last good list stays while it is on its way and when it fails. */
  reload: () => Promise<void>
}

const NO_COMPUTERS: AssistantRunner[] = []

/**
 * The signed-in person's own computers. Nothing is read while `enabled` is false (a server that has none, or a closed panel);
 * while it is true the list is read at once and, when `pollMs` is given, again at that interval so "online" stays true to life.
 */
export function useMyComputers(enabled: boolean, pollMs?: number): MyComputers {
  const [runners, setRunners] = useState<AssistantRunner[]>(NO_COMPUTERS)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ticket = useRef(0)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => { mounted.current = false }
  }, [])

  const reload = useCallback(async () => {
    const mine = ++ticket.current

    try {
      const next = await listAssistantRunners()

      if (!mounted.current || mine !== ticket.current) return
      setRunners(next)
      setError(null)
    } catch (failure) {
      if (!mounted.current || mine !== ticket.current) return
      setError((failure as Error)?.message || 'Your computers could not be loaded.')
    } finally {
      if (mounted.current && mine === ticket.current) setLoaded(true)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return

    void reload()
    if (!pollMs) return

    const timer = window.setInterval(() => void reload(), pollMs)

    return () => window.clearInterval(timer)
  }, [enabled, pollMs, reload])

  return { runners, loaded, error, reload }
}
