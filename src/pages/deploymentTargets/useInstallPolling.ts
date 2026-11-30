import { useCallback, useEffect, useRef, useState } from 'react'
import { getMachines } from 'pages/apis/machine'

export type PollingState = 'idle' | 'waiting' | 'done' | 'timedOut'

const POLL_INTERVAL_MS = 3000
const POLL_TIMEOUT_MS = 15 * 60 * 1000

// Waits for a freshly installed agent to phone home: checks every 3s, gives up after 15 minutes.
export function useInstallPolling() {
  const [state, setState] = useState<PollingState>('idle')
  const interval = useRef<ReturnType<typeof setInterval> | null>(null)
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stop = useCallback(() => {
    if (interval.current) clearInterval(interval.current)
    if (timeout.current) clearTimeout(timeout.current)
    interval.current = null
    timeout.current = null
  }, [])

  const reset = useCallback(() => {
    stop()
    setState('idle')
  }, [stop])

  const start = useCallback((check: () => Promise<boolean>, checkNow = false) => {
    stop()
    setState('waiting')

    const tick = async () => {
      try {
        if (!(await check())) return

        stop()
        setState('done')
      } catch { /* keep retrying until the timeout */ }
    }

    if (checkNow) void tick()
    interval.current = setInterval(() => { void tick() }, POLL_INTERVAL_MS)
    timeout.current = setTimeout(() => { stop(); setState('timedOut') }, POLL_TIMEOUT_MS)
  }, [stop])

  useEffect(() => stop, [stop])

  return { state, start, stop, reset }
}

// The id of the space's machine with this name (ignoring case), once it has registered.
export async function findMachineIdByName(spaceId: number, name: string): Promise<number | null> {
  const key = name.trim().toLowerCase()
  const res = await getMachines({ pageIndex: 1, pageSize: 1000, spaceId }, { silentLoading: true })
  return (res.machines ?? []).find((machine) => machine.name.trim().toLowerCase() === key)?.id ?? null
}
