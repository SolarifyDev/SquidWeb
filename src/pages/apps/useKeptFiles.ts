import { useEffect, useState } from 'react'
import { listKeptFiles, listLeftFiles, type KeptFiles } from 'pages/apis/apps'

/** The files an app kept, read again after each publish. Null until they are read, when they cannot be, and from a server that cannot keep any. */
export function useKeptFiles(projectId: number | null, lastTaskId: number | null | undefined, status: string | undefined) {
  const [kept, setKept] = useState<KeptFiles[] | null>(null)
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (projectId === null) return
    let stopped = false

    listKeptFiles(projectId).then((found) => { if (!stopped) setKept(found) }, () => { if (!stopped) setKept(null) })

    return () => { stopped = true }
  }, [projectId, lastTaskId, status, round])

  return { kept, reload: () => setRound((value) => value + 1) }
}

/** Whether the server can keep files at all: an older one would ignore the folder without a word. */
export function useCanKeepFiles() {
  const [can, setCan] = useState(false)

  useEffect(() => {
    let stopped = false

    listLeftFiles().then((left) => { if (!stopped) setCan(left !== null) }, () => {})

    return () => { stopped = true }
  }, [])

  return can
}
