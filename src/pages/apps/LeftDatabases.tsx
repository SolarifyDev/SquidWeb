import { useEffect, useState } from 'react'
import { usePermissions } from 'contexts/PermissionContext'
import { listAppServers, listLeftDatabases, type AppServer } from 'pages/apis/apps'
import { DatabaseCard } from './DatabaseCard'
import { useDatabaseList } from './useDatabases'

/** The databases deleted apps left on the servers. Nothing is shown when there is none. */
export function LeftDatabases() {
  const { hasPermission } = usePermissions()
  const { databases, reload } = useDatabaseList(listLeftDatabases)
  const [servers, setServers] = useState<AppServer[]>([])
  const hasSome = Boolean(databases?.length)

  // For the names they have now.
  useEffect(() => {
    if (hasSome) listAppServers().then(setServers, () => {})
  }, [hasSome])

  if (!databases || databases.length === 0) return null

  return <DatabaseCard title="Databases of deleted apps" isLeft databases={databases} serverNames={servers} canBackUp={false} canRestore={false} canDelete={hasPermission('ProjectDelete')} canForget={false} onChanged={reload} />
}
