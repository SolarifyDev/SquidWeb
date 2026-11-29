import { get, post } from 'utils/request'

export const BUILT_IN_FEED_TYPE = 'BuiltIn'

export function isBuiltInFeedType(feedType: string | null | undefined) {
  return (feedType ?? '').toLowerCase() === BUILT_IN_FEED_TYPE.toLowerCase()
}

/** What inspection found in a package: computed facts only (a file list is not part of the wire contract). */
export interface PackageFacts {
  values: Record<string, string>
}

export interface BuiltInPackageDto {
  packageId: string
  versionCount: number
  lastPublishedDate: string
  /** Absent from an older server. */
  highestVersion?: string | null
  /** Absent from an older server. */
  totalSizeBytes?: number | null
}

/** A release that uses a package version. */
export interface PackageVersionUsage {
  projectId: number
  projectName: string
  releaseId: number
  releaseVersion: string
}

export interface BuiltInPackageVersionDto {
  id: number
  feedId: number
  packageId: string
  version: string
  fileExtension: string
  sizeBytes: number
  sha256: string
  publishedDate: string
  publishedBy: number
  source: string
  facts?: PackageFacts | null
  /** How many releases use this version. Absent from an older server. */
  usedByReleaseCount?: number | null
  /** At most five of those releases. Absent from an older server. */
  usedBy?: PackageVersionUsage[] | null
  /** An ephemeral upload: its stored file is removed once its deployments finish. Absent from an older server. */
  deleteAfterDeploy?: boolean | null
  /** When the stored file was removed after its deployments finished; the version and its releases stay. Absent while stored. */
  blobDeletedDate?: string | null
}

export interface ListBuiltInPackagesData {
  feedId: number
  /** The number of packages matching the filter, not only this page. Absent from an older server. */
  totalCount?: number | null
  packages: BuiltInPackageDto[]
}

export interface PackageRetention {
  keepForever: boolean
  days: number
  lastRunDate?: string | null
  lastRunDeletedCount?: number | null
}

export interface RetentionPreview {
  versionCount: number
  sizeBytes: number
  packageCount: number
}

export interface BuiltInFeedSummary {
  feedId: number
  packageCount: number
  versionCount: number
  totalSizeBytes: number
  storeId?: number | null
  storeName?: string | null
  storeLocation?: string | null
  storeWarnings?: string[] | null
}

export interface RecipeCandidate {
  kind: string
  score: number
  reasons: string[]
}

export interface RecipeRecommendations {
  inspected: boolean
  facts?: PackageFacts | null
  selection: {
    candidates: RecipeCandidate[]
    requestedKind?: string | null
    unknownRecipe?: string | null
    validKinds: string[]
  }
}

export interface PackageVersionRule {
  feedId: number
  packageId: string
  versionTemplate: string
  isDefault: boolean
}

export interface PushBuiltInPackageData {
  package: BuiltInPackageVersionDto
  deduplicated: boolean
  replaced: boolean
  /** The version's file had been removed after its deployments and this upload stored the same content again. Absent from an older server. */
  restored?: boolean | null
}

export interface PushBuiltInPackageOptions {
  spaceId: number
  fileName: string
  packageId?: string
  /** Empty means the package's version rule decides; no version parameter is sent. */
  version?: string
  replace?: boolean
  /** Remove the stored file once the deployments that use it finish. Off by default: the version is kept. */
  deleteAfterDeploy?: boolean
  onProgress?: (sentBytes: number, totalBytes: number) => void
  signal?: AbortSignal
}

const BASE = '/builtin-feed'

/** How many packages one list call asks for by default. */
export const PACKAGE_PAGE_SIZE = 30

export const MIN_RETENTION_DAYS = 1
export const MAX_RETENTION_DAYS = 3650

export interface ListBuiltInPackagesOptions {
  skip?: number
  take?: number
}

export function listBuiltInPackages(filter?: string, options: ListBuiltInPackagesOptions = {}) {
  const { skip = 0, take = PACKAGE_PAGE_SIZE } = options

  return get<ListBuiltInPackagesData>(`${BASE}/packages`, { params: { take, ...(skip > 0 ? { skip } : {}), ...(filter ? { filter } : {}) } })
}

/** The server answers 409 when a release uses the version and 404 when it is already gone. */
export function deleteBuiltInPackageVersion(spaceId: number, packageId: string, version: string) {
  return post<{ deleted: boolean }>(`${BASE}/packages/version/delete`, { spaceId, packageId, version })
}

export function getPackageRetention() {
  return get<PackageRetention>(`${BASE}/retention`)
}

export function setPackageRetention(spaceId: number, keepForever: boolean, days: number) {
  return post<PackageRetention>(`${BASE}/retention`, { spaceId, keepForever, days })
}

export function previewPackageRetention(days: number) {
  return get<RetentionPreview>(`${BASE}/retention/preview`, { params: { days } })
}

export function getBuiltInFeedSummary() {
  return get<BuiltInFeedSummary>(`${BASE}/summary`)
}

export function listBuiltInPackageVersions(packageId: string) {
  return get<{ versions: BuiltInPackageVersionDto[] }>(`${BASE}/packages/versions`, { params: { packageId } }).then((data) => data.versions)
}

export function getRecipeRecommendations(packageId: string, version: string) {
  return get<RecipeRecommendations>(`${BASE}/packages/version/recipes`, { params: { packageId, version } })
}

export function getPackageVersionRule(feedId: number, packageId: string) {
  return get<PackageVersionRule>('/package-version-rules', { params: { feedId, packageId } })
}

export function setPackageVersionRule(feedId: number, packageId: string, versionTemplate: string) {
  return post<PackageVersionRule>('/package-version-rules/set', { feedId, packageId, versionTemplate })
}

/** Builds the query of a push: optional values that are empty are left out, so the server falls back to its own rules. */
export function buildPushParams(options: PushBuiltInPackageOptions) {
  const packageId = options.packageId?.trim()
  const version = options.version?.trim()

  return {
    spaceId: options.spaceId,
    fileName: options.fileName,
    source: 'Upload',
    ...(packageId ? { packageId } : {}),
    ...(version ? { version } : {}),
    // Replacing only means something for a version the caller named.
    ...(options.replace && version ? { replace: true } : {}),
    // Left out unless asked for, so an older server sees exactly the request it always did.
    ...(options.deleteAfterDeploy ? { deleteAfterDeploy: true } : {}),
  }
}

/**
 * The request body is the file itself, not multipart. The space id travels in the query, so the helper's body
 * injection is skipped (it would otherwise try to spread the Blob), and the 15s default timeout is lifted for large files.
 */
export function pushBuiltInPackage(body: Blob, options: PushBuiltInPackageOptions) {
  return post<PushBuiltInPackageData>(`${BASE}/packages/push`, body, {
    params: buildPushParams(options),
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 0,
    signal: options.signal,
    // An upload can run for minutes: it must not hold the global top progress bar.
    silentLoading: true,
    skipSpaceIdInjection: true,
    onUploadProgress: (event) => options.onProgress?.(event.loaded, event.total ?? body.size),
  })
}
