import { useCallback, useEffect, useState } from 'react'
import { listDatabases, listLeftDatabases, type AppDatabase } from 'pages/apis/apps'

const WORKING_POLL_MS = 3_000

export const isWorking = (database: AppDatabase) => database.work.some(({ state }) => state === 'working')

/** What `load` gives, read again while something is done with one of them. Null until it is read, when it cannot be, and from a server that makes no databases. */
export function useDatabaseList(load: (() => Promise<AppDatabase[] | null>) | null) {
  const [databases, setDatabases] = useState<AppDatabase[] | null>(null)
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (!load) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const read = async () => {
      const found = await load().catch(() => undefined)
      if (stopped) return

      // One that cannot be read now leaves what is shown, and is asked again only while something is being done.
      if (found !== undefined) setDatabases(found)
      if (found?.some(isWorking) || (found === undefined && round > 0)) timer = setTimeout(() => void read(), WORKING_POLL_MS)
    }

    void read()

    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [load, round])

  return { databases, reload: () => setRound((value) => value + 1) }
}

/** The databases of an app, read again after each publish. */
export function useDatabases(projectId: number | null, lastTaskId: number | null | undefined, status: string | undefined) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a publish may have made one
  const load = useCallback(() => listDatabases(projectId ?? 0), [projectId, lastTaskId, status])

  return useDatabaseList(projectId === null ? null : load)
}

/** Whether the server can make databases at all: an older one would ignore the wish without a word. */
export function useCanMakeDatabases() {
  const [can, setCan] = useState(false)

  useEffect(() => {
    let stopped = false

    listLeftDatabases().then((left) => { if (!stopped) setCan(left !== null) }, () => {})

    return () => { stopped = true }
  }, [])

  return can
}
