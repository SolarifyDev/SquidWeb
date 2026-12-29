import { useCallback, useEffect, useState } from 'react'
import { usePermissions } from 'contexts/PermissionContext'
import { listAppServers, listLeftFiles, type AppServer, type KeptFiles } from 'pages/apis/apps'
import { KeptFilesCard } from './KeptFilesCard'

/** What deleted apps left on the servers. Nothing is shown when there is nothing. */
export function LeftFiles() {
  const { hasPermission } = usePermissions()
  const [files, setFiles] = useState<KeptFiles[]>([])
  const [servers, setServers] = useState<AppServer[]>([])

  const read = useCallback(async () => {
    try {
      const left = await listLeftFiles() ?? []
      setServers(left.length > 0 ? await listAppServers().catch(() => []) : [])
      setFiles(left)
    } catch {
      // The apps themselves are what this page is for.
    }
  }, [])

  useEffect(() => { void read() }, [read])

  if (files.length === 0) return null

  return <KeptFilesCard title="Files of deleted apps" namesApp files={files} serverNames={servers} canDelete={hasPermission('ProjectDelete')} canForget={false} onChanged={() => void read()} />
}
