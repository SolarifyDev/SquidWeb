import { useEffect, useState } from 'react'
import type { AppSetup } from 'pages/apis/appSetups'
import type { PublishAppCommand } from 'pages/apis/apps'
import { getRecipeRecommendations, listBuiltInPackageVersions } from 'pages/apis/builtInPackages'
import type { PublicName } from './setups'

interface PublicNamesOfVersion {
  asked: PublicName[]
  /** The very file the names were read from: a confirmation is about that one, also when it came from a repository. */
  file: Pick<PublishAppCommand, 'packageId' | 'version' | 'packageSha256'>
}

/** What a publish that ended for its public values has to be asked about; null while that is not known, and when it cannot be. */
export function usePublicNames(setup: Pick<AppSetup, 'packageId' | 'version'> | null) {
  const [found, setFound] = useState<PublicNamesOfVersion | null>(null)
  const packageId = setup?.packageId
  const version = setup?.version

  useEffect(() => {
    if (!packageId || !version) return
    let stopped = false

    // The file first: were it replaced in between, its names would be confirmed for a file that is refused, and never the other way round.
    const read = async () => {
      const file = (await listBuiltInPackageVersions(packageId)).find((stored) => stored.version === version)
      const { selection } = await getRecipeRecommendations(packageId, version)
      const asked = selection.candidates.flatMap(({ build }) => build?.publicValues ?? []).filter(({ looksPrivate, confirmed }) => looksPrivate && !confirmed)

      if (!stopped && file && asked.length > 0) setFound({ asked, file: { packageId, version, packageSha256: file.sha256 } })
    }
    read().catch(() => {})

    return () => { stopped = true }
  }, [packageId, version])

  return packageId && version ? found : null
}
