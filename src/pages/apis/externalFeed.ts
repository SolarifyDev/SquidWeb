import { apiV2, deleteEach, get, getPage, pageWindow, type RequestConfig } from 'utils/request'

export type ExternalFeedProperties = Record<string, string> | null

export interface ExternalFeedDto {
  id: number
  feedType: string
  feedUri: string
  username: string
  name: string
  slug: string
  packageAcquisitionLocationOptions: string[]
  passwordHasValue?: boolean
  properties?: ExternalFeedProperties
  spaceId: number
}

export interface GetExternalFeedsRequest {
  pageIndex?: number
  pageSize?: number
  spaceId?: number
}

export interface GetExternalFeedsResponseData {
  count: number
  externalFeeds: ExternalFeedDto[]
}

export async function getExternalFeeds(params?: GetExternalFeedsRequest, config?: RequestConfig): Promise<GetExternalFeedsResponseData> {
  const page = await getPage<ExternalFeedDto>('/v2/external-feeds', pageWindow(params?.pageIndex ?? 1, params?.pageSize ?? 1000), {}, config)

  return { count: page.totalCount, externalFeeds: page.items }
}

export interface CreateExternalFeedCommand {
  feedType: string
  feedUri: string
  username: string
  password: string
  name: string
  slug: string
  packageAcquisitionLocationOptions: string[]
  properties?: ExternalFeedProperties
  spaceId: number
}

export function createExternalFeed(command: CreateExternalFeedCommand) {
  return apiV2.post<{ externalFeed: ExternalFeedDto }>('/v2/external-feeds', command)
    .then((res) => res.externalFeed)
}

export interface UpdateExternalFeedCommand {
  id: number
  feedType: string
  feedUri: string
  username: string
  passwordNewValue?: string
  name: string
  slug: string
  packageAcquisitionLocationOptions: string[]
  properties?: ExternalFeedProperties
  spaceId: number
}

export function updateExternalFeed(command: UpdateExternalFeedCommand) {
  return apiV2.put<{ externalFeed: ExternalFeedDto }>(`/v2/external-feeds/${command.id}`, command)
    .then((res) => res.externalFeed)
}

export interface TestExternalFeedResult {
  success: boolean
  message?: string
}

export function testExternalFeed(id: number) {
  return apiV2.post<TestExternalFeedResult>(`/v2/external-feeds/${id}/connection-tests`, { id })
}

/** A feed that is already gone (404) counts as deleted, as the legacy bulk delete answered it with a failId instead of an error. */
export async function deleteExternalFeed(id: number): Promise<void> {
  await deleteEach([id], (feedId) => `/v2/external-feeds/${feedId}`)
}

export interface SearchExternalFeedPackagesRequest {
  feedId: number
  query: string
  take?: number
}

export interface SearchExternalFeedPackagesResponseData {
  packages: string[]
}

export function searchExternalFeedPackages(params: SearchExternalFeedPackagesRequest) {
  const query = {
    query: params.query,
    take: params.take ?? 20,
  }

  return apiV2.get<SearchExternalFeedPackagesResponseData>(`/v2/external-feeds/${params.feedId}/packages`, { params: query })
}

export interface ListExternalFeedPackageVersionsRequest {
  feedId: number
  packageId: string
  take?: number
  includePreRelease?: boolean
  filter?: string
}

export interface ListExternalFeedPackageVersionsResponseData {
  versions: string[]
}

/**
 * Stays on the legacy route: the canonical `GET /v2/external-feeds/{feedId}/packages/{packageId}/versions` carries the package id in a path
 * segment, which cannot hold an image name such as `bitnami/nginx` (an encoded `/` is not decoded in route values).
 */
export function listExternalFeedPackageVersions(params: ListExternalFeedPackageVersionsRequest) {
  const filter = params.filter?.trim()
  const query = {
    feedId: params.feedId,
    packageId: params.packageId,
    take: params.take ?? 30,
    includePreRelease: params.includePreRelease ?? false,
    ...(filter ? { filter } : {}),
  }

  return get<ListExternalFeedPackageVersionsResponseData>('/external-feeds/package-versions', { params: query })
}

export interface ExternalFeedPackageNotesRequestPackage {
  feedId: number
  packageId: string
  version: string
}

export interface ExternalFeedPackageNotesRequest {
  spaceId?: number
  packages: ExternalFeedPackageNotesRequestPackage[]
}

export interface ExternalFeedPackageNotesItem {
  feedId: number
  packageId: string
  version: string
  succeeded: boolean
  notes: string | null
  failureReason: string | null
  published: string | null
}

export interface ExternalFeedPackageNotesResponseData {
  packages: ExternalFeedPackageNotesItem[]
}

/** The packages as indexed query keys (`packages[0].feedId=1&packages[0].packageId=…`), the form the canonical GET binds. */
export function packageNotesQuery(command: ExternalFeedPackageNotesRequest) {
  const query = new URLSearchParams()

  if (command.spaceId != null) query.append('spaceId', String(command.spaceId))

  command.packages.forEach((item, index) => {
    query.append(`packages[${index}].feedId`, String(item.feedId))
    query.append(`packages[${index}].packageId`, item.packageId)
    query.append(`packages[${index}].version`, item.version)
  })

  return query.toString()
}

export function getExternalFeedPackageNotes(command: ExternalFeedPackageNotesRequest) {
  return apiV2.get<ExternalFeedPackageNotesResponseData>(`/v2/external-feeds/package-notes?${packageNotesQuery(command)}`)
}
