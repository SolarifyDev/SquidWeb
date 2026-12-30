import { getReleases, type ReleaseDto } from 'pages/apis/release'

const PAGE_SIZE = 200
const MAX_PAGES = 50

/** A project's releases with exactly this version, newest first. A version can exist once in each channel. */
export async function findReleasesOfVersion(projectId: number, version: string): Promise<ReleaseDto[]> {
  const target = version.trim()

  if (!target) return []

  for (let pageIndex = 1; pageIndex <= MAX_PAGES; pageIndex += 1) {
    const response = await getReleases({ projectId, version: target, pageIndex, pageSize: PAGE_SIZE }).catch(() => null)
    const releases = response?.releases ?? []
    const matches = releases.filter((release) => release.version?.trim() === target)

    // A server too old to filter by version answers with every release, so keep reading until the version turns up.
    if (matches.length > 0 || releases.length < PAGE_SIZE) return matches
  }

  return []
}
