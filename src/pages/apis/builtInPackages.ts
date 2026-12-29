import { apiV2, get, getPage, post, type RequestConfig } from 'utils/request'

export const BUILT_IN_FEED_TYPE = 'BuiltIn'

export function isBuiltInFeedType(feedType: string | null | undefined) {
  return (feedType ?? '').toLowerCase() === BUILT_IN_FEED_TYPE.toLowerCase()
}

/** What inspection found in a package: computed facts only (a file list is not part of the wire contract). */
export interface PackageFacts {
  values: Record<string, string>
  /** The environment variables the project says it reads. Absent when it names none, and from an older server. */
  variables?: PackageVariable[] | null
  /** Absent when there is none, and from an older server. */
  findings?: { key: string }[] | null
  /** The programs it runs as, when it has several. Absent when not, and from an older server. */
  parts?: PackagePart[] | null
}

/** What the project's files say of one of its programs. A suggestion: what is not known is left out. */
export interface PackagePart {
  name: string
  dockerfile?: string | null
  folder?: string | null
  stage?: string | null
  command?: string | null
  /** There is a command, and it is not told because it may hold a secret or does not fit in one line. */
  commandLeftOut?: boolean
  port?: number | null
  public?: boolean | null
  healthPath?: string | null
  /** Only those by which it differs from the other parts. */
  variables?: PackageVariable[] | null
  source?: { file: string; line?: number | null } | null
  /** Its command was left out, or the Dockerfile it names is not there. */
  needsPerson?: boolean
}

/** A variable the project's own files name. Its value is a default worth using, never a secret. */
export interface PackageVariable {
  name: string
  value?: string | null
  /** Who can give it a value: `Platform`, `RandomSecret`, `Service`, `Default` or `Person`. */
  kind: string
  secret: boolean
  /** Read while the app is built, so a value for the running app comes too late. */
  buildTime: boolean
  /** The example names localhost, which inside a container is the container itself. */
  namesLocalhost: boolean
  needsPerson: boolean
  source?: { file: string; line?: number | null } | null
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
  /** A release of a project this person may not see uses the version too. Absent from an older server. */
  isUsedOutOfSight?: boolean | null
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

/** How Squid builds a project that has no Dockerfile. */
export interface BuildDescription {
  /** `node`: an app. `static`: files for a web server. Others may follow. */
  kind: string
  /** The one Squid writes. */
  dockerfile: string
  /** `node`, `package-manager` or `start`; others may follow. `asked` is what the project wants when it is something else, and without a `source` it is Squid's default. */
  choices: { name: string; value: string; asked?: string | null; source?: { file: string; line?: number | null } | null }[]
  /** The project brings a Dockerfile, which is not used. */
  leavesOwnDockerfile?: boolean
  /** What the build puts into files everybody can read. Never the values themselves. */
  publicValues: { name: string; file: string; looksPrivate: boolean; confirmed: boolean }[]
}

export interface RecipeCandidate {
  kind: string
  score: number
  reasons: string[]
  /** Why this package cannot be published this way, in the server's words. */
  problem?: string | null
  /** An app of this kind gets the variables a publish gives. Absent when not, and from a server that would ignore them. */
  passesVariables?: boolean
  /** Only when Squid builds the project itself. */
  build?: BuildDescription | null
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
const CANONICAL_BASE = '/v2/packages'

const versionPath = (packageId: string, version: string) => `${CANONICAL_BASE}/${encodeURIComponent(packageId)}/versions/${encodeURIComponent(version)}`

/** How many packages one list call asks for by default. */
export const PACKAGE_PAGE_SIZE = 30

export const MIN_RETENTION_DAYS = 1
export const MAX_RETENTION_DAYS = 3650

export interface ListBuiltInPackagesOptions {
  skip?: number
  take?: number
}

/** Stays on the legacy route: the pages read the feed id from its answer, which the canonical `GET /v2/packages` page does not carry. */
export function listBuiltInPackages(filter?: string, options: ListBuiltInPackagesOptions = {}) {
  const { skip = 0, take = PACKAGE_PAGE_SIZE } = options

  return get<ListBuiltInPackagesData>(`${BASE}/packages`, { params: { take, ...(skip > 0 ? { skip } : {}), ...(filter ? { filter } : {}) } })
}

/** The server answers 409 when a release uses the version and 404 when it is already gone. */
export function deleteBuiltInPackageVersion(spaceId: number, packageId: string, version: string) {
  return apiV2.delete<{ deleted: boolean }>(versionPath(packageId, version), { params: { spaceId } })
}

export function getPackageRetention() {
  return apiV2.get<PackageRetention>(`${CANONICAL_BASE}/retention-policy`)
}

export function setPackageRetention(spaceId: number, keepForever: boolean, days: number) {
  return apiV2.post<PackageRetention>(`${CANONICAL_BASE}/retention-policy`, { spaceId, keepForever, days })
}

export function previewPackageRetention(days: number) {
  return apiV2.get<RetentionPreview>(`${CANONICAL_BASE}/retention-policy/preview`, { params: { days } })
}

export function getBuiltInFeedSummary() {
  return apiV2.get<BuiltInFeedSummary>(`${CANONICAL_BASE}/summary`)
}

/** Every stored version, newest first: the legacy route answered them all, the canonical one pages, so all pages are read. */
export async function listBuiltInPackageVersions(packageId: string) {
  const page = await getPage<BuiltInPackageVersionDto>(`${CANONICAL_BASE}/${encodeURIComponent(packageId)}/versions`, { skip: 0, take: Number.POSITIVE_INFINITY })

  return page.items
}

export function getRecipeRecommendations(packageId: string, version: string) {
  return apiV2.get<RecipeRecommendations>(`${versionPath(packageId, version)}/recipe-recommendations`)
}

/** Something the AI suggests, with the place in the project that shows it. Leave out a kind that is not known here. */
export interface PackageProposal {
  id: string
  kind: string
  /** The port, the page or the variable's value. Null for a secret, and when only a person can know it. */
  value?: string | null
  /** Of a variable. */
  name?: string | null
  isSecret?: boolean
  /** In the AI's words. */
  reason?: string | null
  file?: string | null
  line?: number | null
  quote?: string | null
}

export interface PackageAdvice {
  /** Whether it can be asked now. */
  available: boolean
  /** Where the project's files would go. */
  provider?: string | null
  model?: string | null
  /** The question asked last about this very file; all that follows is empty when nobody asked. */
  id?: number | null
  status?: 'Waiting' | 'Running' | 'Done' | 'Failed' | null
  resultCode?: string | null
  proposals?: PackageProposal[] | null
}

const advicePath = (packageId: string, version: string) => `${versionPath(packageId, version)}/advice`

export const packageAdviceEventsPath = (packageId: string, version: string) => `${advicePath(packageId, version)}/events`

export function getPackageAdvice(packageId: string, version: string) {
  return apiV2.get<PackageAdvice>(advicePath(packageId, version), { noCache: true, silentLoading: true })
}

/** Sends files of the version to the model. It is refused when that is not the named one any more. */
export function askForPackageAdvice(packageId: string, version: string, question: { spaceId: number; packageSha256: string; provider: string; model: string }) {
  return apiV2.post<PackageAdvice>(advicePath(packageId, version), question)
}

export function cancelPackageAdvice(packageId: string, version: string, spaceId: number) {
  return apiV2.post<PackageAdvice>(`${advicePath(packageId, version)}/cancellation`, { spaceId })
}

const versionRulesPath = (feedId: number) => `/v2/external-feeds/${feedId}/package-version-rules`

export function getPackageVersionRule(feedId: number, packageId: string) {
  return apiV2.get<PackageVersionRule>(`${versionRulesPath(feedId)}/${encodeURIComponent(packageId)}`)
}

export function setPackageVersionRule(feedId: number, packageId: string, versionTemplate: string) {
  return apiV2.post<PackageVersionRule>(versionRulesPath(feedId), { feedId, packageId, versionTemplate })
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
 * Stays on the legacy route: the canonical `POST /v2/packages/{packageId}/versions` needs the package id in the path, while an upload may
 * leave it out for the server to read from the file name.
 *
 * The request body is the file itself, not multipart. The space id travels in the query, so the helper's body
 * injection is skipped (it would otherwise try to spread the Blob), and the 15s default timeout is lifted for large files.
 */
export function pushBuiltInPackage(body: Blob, options: PushBuiltInPackageOptions) {
  return post<PushBuiltInPackageData>(`${BASE}/packages/push`, body, {
    params: buildPushParams(options),
    ...fileBodyConfig(body, options),
  })
}

/** How a request is sent whose body is the file itself. */
export function fileBodyConfig(body: Blob, options: Pick<PushBuiltInPackageOptions, 'signal' | 'onProgress'>): RequestConfig<Blob> {
  return {
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 0,
    signal: options.signal,
    // An upload can run for minutes: it must not hold the global top progress bar.
    silentLoading: true,
    skipSpaceIdInjection: true,
    onUploadProgress: (event) => options.onProgress?.(event.loaded, event.total ?? body.size),
  }
}
