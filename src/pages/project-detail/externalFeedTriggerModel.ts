// Pure logic behind the External Feed trigger: configuration parsing, validation and the
// container-image / Helm-chart package candidates offered by a Channel's deployment process.
import type { PackageReferenceItem } from 'pages/apis/deploymentProcess'
import type { ExternalFeedDto } from 'pages/apis/externalFeed'

export const externalFeedCreateRelease = { triggerType: 'ExternalFeed', actionType: 'CreateRelease' } as const
export const externalFeedTriggerLabel = 'External Feed'
export const MAX_EXTERNAL_FEED_SOURCES = 100
export const MAX_EXTERNAL_FEED_NAME_LENGTH = 200

export type ExternalFeedKind = 'container' | 'helm'

export interface ExternalFeedSource {
  actionName: string
  packageReferenceName: string
}

export interface ExternalFeedConfiguration {
  schemaVersion: 1
  channelId: number
  sources: ExternalFeedSource[]
  useDefaultReleaseVersioning?: boolean
  [key: string]: unknown
}

export interface ExternalFeedConfigurationRead {
  channelId: number | null
  sources: ExternalFeedSource[]
  useDefaultReleaseVersioning: boolean
  /** The stored configuration still uses the pre-multi-source actionName / packageReferenceName fields. */
  legacy: boolean
}

export interface ExternalFeedPackageCandidate extends ExternalFeedSource {
  packageId: string
  stepDisabled: boolean
  bindingProblem?: string
  feedId: number
  feedName: string | null
  kind: ExternalFeedKind
  lastReleaseVersion: string | null
}

// Mirrors the backend's container-registry detection keywords; feed types themselves are not enumerated here.
const CONTAINER_FEED_KEYWORDS = [
  'docker',
  'container registry',
  'elastic container registry',
  'oci registry',
  'ecr',
  'acr',
  'gcr',
]

function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
}

export function externalFeedKind(feedType: string | null | undefined): ExternalFeedKind | null {
  const value = (feedType ?? '').toLowerCase()
  if (!value) return null
  if (value.includes('helm')) return 'helm'
  return CONTAINER_FEED_KEYWORDS.some((keyword) => value.includes(keyword)) ? 'container' : null
}

export function externalFeedKindLabel(kind: ExternalFeedKind) {
  return kind === 'container' ? 'Container image' : 'Helm chart'
}

/** Case-insensitive identity used by the backend when matching a source to a package reference. */
export function externalFeedSourceKey(source: ExternalFeedSource) {
  return `${source.actionName}\u0000${source.packageReferenceName}`.toLowerCase()
}

export function externalFeedSourceLabel(source: ExternalFeedSource) {
  const reference = source.packageReferenceName || '(unnamed container)'
  return `${source.actionName} — ${reference}`
}

export function readExternalFeedConfiguration(
  configuration: Record<string, unknown> | null | undefined,
): ExternalFeedConfigurationRead {
  const channelId = positiveInteger(configuration?.channelId)
  const useDefaultReleaseVersioning = configuration?.useDefaultReleaseVersioning === true
  const rawSources = configuration?.sources

  if (Array.isArray(rawSources)) {
    const sources: ExternalFeedSource[] = []
    for (const item of rawSources) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      if (typeof record.actionName !== 'string') continue
      sources.push({
        actionName: record.actionName,
        packageReferenceName: typeof record.packageReferenceName === 'string' ? record.packageReferenceName : '',
      })
    }
    return { channelId, sources, useDefaultReleaseVersioning, legacy: false }
  }

  const actionName = configuration?.actionName
  if (typeof actionName === 'string') {
    const packageReferenceName = configuration?.packageReferenceName
    return {
      channelId,
      sources: [{
        actionName,
        packageReferenceName: typeof packageReferenceName === 'string' ? packageReferenceName : '',
      }],
      useDefaultReleaseVersioning,
      legacy: true,
    }
  }

  return { channelId, sources: [], useDefaultReleaseVersioning, legacy: false }
}

export function validateExternalFeedSources(sources: ExternalFeedSource[]): string | null {
  if (!sources.length) return 'Select at least one package reference to monitor.'
  if (sources.length > MAX_EXTERNAL_FEED_SOURCES) {
    return `A trigger can monitor at most ${MAX_EXTERNAL_FEED_SOURCES} package references.`
  }

  const seen = new Set<string>()
  for (const source of sources) {
    if (!source.actionName.trim()) return 'Each package reference needs an action name.'
    if (source.actionName.length > MAX_EXTERNAL_FEED_NAME_LENGTH) {
      return `Action names must be ${MAX_EXTERNAL_FEED_NAME_LENGTH} characters or fewer.`
    }
    if (source.packageReferenceName.length > MAX_EXTERNAL_FEED_NAME_LENGTH) {
      return `Package reference names must be ${MAX_EXTERNAL_FEED_NAME_LENGTH} characters or fewer.`
    }
    const key = externalFeedSourceKey(source)
    if (seen.has(key)) return 'Each action and package reference pair can be selected only once.'
    seen.add(key)
  }

  return null
}

export function buildExternalFeedConfiguration(
  channelId: number,
  sources: ExternalFeedSource[],
  useDefaultReleaseVersioning = false,
): ExternalFeedConfiguration {
  return {
    schemaVersion: 1,
    channelId,
    sources: sources.map(({ actionName, packageReferenceName }) => ({ actionName, packageReferenceName })),
    ...(useDefaultReleaseVersioning ? { useDefaultReleaseVersioning: true } : {}),
  }
}

export function sameExternalFeedSources(left: ExternalFeedSource[], right: ExternalFeedSource[]) {
  if (left.length !== right.length) return false
  const keys = new Set(left.map(externalFeedSourceKey))
  return right.every((source) => keys.has(externalFeedSourceKey(source)))
}

export function buildExternalFeedCandidates(
  packageReferences: PackageReferenceItem[],
  feeds: ExternalFeedDto[],
): ExternalFeedPackageCandidate[] {
  const feedKinds = new Map<number, ExternalFeedKind>()
  const helmOci = new Set<number>()
  for (const feed of feeds) {
    const kind = externalFeedKind(feed.feedType)
    if (kind) feedKinds.set(feed.id, kind)
    if (kind === 'helm' && /^oci:\/\//i.test(feed.feedUri?.trimStart())) helmOci.add(feed.id)
  }

  // The engine resolves a source by the action/reference pair across all channel bindings.
  const counts = new Map<string, number>()
  for (const reference of packageReferences) {
    const key = externalFeedSourceKey({ actionName: reference.actionName, packageReferenceName: reference.packageReferenceName ?? '' })
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const seen = new Set<string>()
  const candidates: ExternalFeedPackageCandidate[] = []
  for (const reference of packageReferences) {
    const kind = feedKinds.get(reference.feedId)
    if (!kind) continue
    const source: ExternalFeedSource = {
      actionName: reference.actionName,
      packageReferenceName: reference.packageReferenceName ?? '',
    }
    const key = externalFeedSourceKey(source)
    if (seen.has(key)) continue
    seen.add(key)
    candidates.push({
      ...source,
      packageId: reference.packageId,
      stepDisabled: reference.stepIsDisabled === true,
      bindingProblem: counts.get(key) !== 1
        ? 'Multiple package references match this action and reference name. Make the binding unique in the deployment process.'
        : helmOci.has(reference.feedId) ? 'Helm OCI repositories are not supported for External Feed triggers.' : undefined,
      feedId: reference.feedId,
      feedName: reference.feedName ?? null,
      kind,
      lastReleaseVersion: reference.lastReleaseVersion ?? null,
    })
  }

  return candidates
}

export interface ExternalFeedSourceRow {
  key: string
  actionName: string
  packageReferenceName: string
  packageLabel: string
  feedName: string | null
  kind: ExternalFeedKind | null
  selectable: boolean
  note: string | null
}

function sourceTextProblem(source: ExternalFeedSource): string | null {
  if (!source.actionName.trim()) return 'The deployment step has no action name.'
  if (source.actionName.length > MAX_EXTERNAL_FEED_NAME_LENGTH) {
    return `Action names must be ${MAX_EXTERNAL_FEED_NAME_LENGTH} characters or fewer.`
  }
  if (source.packageReferenceName.length > MAX_EXTERNAL_FEED_NAME_LENGTH) {
    return `Package reference names must be ${MAX_EXTERNAL_FEED_NAME_LENGTH} characters or fewer.`
  }
  return null
}

function candidateProblem(candidate: ExternalFeedPackageCandidate): string | null {
  if (candidate.bindingProblem) return candidate.bindingProblem
  const problem = sourceTextProblem(candidate)
  if (problem) return problem
  if (!candidate.packageId || candidate.packageId.includes('#{')) {
    return 'The package ID is not a concrete value.'
  }
  if (candidate.stepDisabled) {
    return 'This step is disabled.'
  }
  return null
}

/** Selected sources whose step is disabled; the server rejects binding them. */
export function disabledExternalFeedSources(
  sources: ExternalFeedSource[],
  candidates: ExternalFeedPackageCandidate[],
): ExternalFeedSource[] {
  const disabled = new Set(
    candidates.filter((candidate) => candidate.stepDisabled).map(externalFeedSourceKey),
  )
  return sources.filter((source) => disabled.has(externalFeedSourceKey(source)))
}

/** Rows for the Octopus-style "Trigger sources" table, including stored sources that no longer exist. */
export function buildExternalFeedSourceRows(
  candidates: ExternalFeedPackageCandidate[],
  unmatchedSources: ExternalFeedSource[] = [],
  unmatchedNote: string | null = 'No longer in the deployment process',
): ExternalFeedSourceRow[] {
  const rows: ExternalFeedSourceRow[] = candidates.map((candidate) => {
    const note = candidateProblem(candidate)
    return {
      key: externalFeedSourceKey(candidate),
      actionName: candidate.actionName,
      packageReferenceName: candidate.packageReferenceName,
      packageLabel: candidate.packageReferenceName || candidate.packageId,
      feedName: candidate.feedName,
      kind: candidate.kind,
      selectable: note == null,
      note,
    }
  })

  for (const source of unmatchedSources) {
    const key = externalFeedSourceKey(source)
    if (rows.some((row) => row.key === key)) continue
    rows.push({
      key,
      actionName: source.actionName,
      packageReferenceName: source.packageReferenceName,
      packageLabel: source.packageReferenceName || '(unnamed container)',
      feedName: null,
      kind: null,
      selectable: true,
      note: unmatchedNote,
    })
  }

  return rows
}

export function filterExternalFeedSourceRows(rows: ExternalFeedSourceRow[], keyword: string) {
  const value = keyword.trim().toLowerCase()
  if (!value) return rows
  return rows.filter((row) => (
    [row.actionName, row.packageReferenceName, row.packageLabel, row.feedName ?? '']
      .some((text) => text.toLowerCase().includes(value))
  ))
}
