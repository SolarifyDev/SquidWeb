import { useEffect, useRef, useState } from 'react'

/**
 * Loads now and, while `every` is a number, again that long after each answer; one request at a time. A failed reload keeps what is shown (the next one may work),
 * only a first load that fails is an error.
 */
export function usePolling<T>(load: () => Promise<T>, key: string, every: (data: T | null) => number | null) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [round, setRound] = useState(0)
  const latest = useRef({ load, every })
  const last = useRef<{ key: string; data: T } | null>(null)

  latest.current = { load, every }

  useEffect(() => {
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let shown = last.current?.key === key ? last.current.data : null

    const run = async () => {
      try {
        const answer = await latest.current.load()
        if (stopped) return

        shown = answer
        last.current = { key, data: answer }
        setData(shown)
        setError(null)
      } catch (failure) {
        if (stopped) return
        if (shown === null) setError(failure)
      }

      const wait = latest.current.every(shown)
      if (wait !== null) timer = setTimeout(() => void run(), wait)
    }

    void run()

    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [key, round])

  return { data, error, reload: () => setRound((value) => value + 1) }
}
