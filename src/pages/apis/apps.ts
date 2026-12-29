import { fileBodyConfig, type PushBuiltInPackageData, type PushBuiltInPackageOptions } from './builtInPackages'
import { apiV2, getPage, isNotFound, type RequestConfig } from 'utils/request'

export type AppStatus = 'Online' | 'Publishing' | 'NeedsAttention' | 'NotOnline'

/** What helps after a publish that did not work, for whoever may publish the app. The server decides it. */
export interface PublishHelp {
  /** The best first. One this page does not know is left out. */
  actions: string[]
  /** What `change_field` or `answer` is about, by its name in {@link PublishAppCommand}. */
  fields?: string[]
  repair?: string
  /** Who has to do something first: `publisher`, `server` or `administrator`. */
  who: string
}

export interface AppProblem {
  code: string
  detail?: string | null
  version?: string | null
  /** Absent for an older publish, and from a server that does not say. */
  help?: PublishHelp | null
}

export interface AppServerRef {
  id: number
  name: string
}

export interface AppDto {
  projectId: number
  name: string
  slug: string
  packageId: string
  /** The recipe it was made with: `dockerfile`, `build`, `static-site` or `kubernetes-containers`. */
  kind: string
  status: AppStatus
  /** `http://host:port`; absent when the server could not tell. */
  address?: string | null
  /** The version online now. */
  version?: string | null
  /** Empty for an app published by role, which runs on every target of its roles. */
  servers: AppServerRef[]
  problem?: AppProblem | null
  updatedAt?: string | null
  environmentId?: number | null
  canPublish: boolean
}

export interface AppVersion {
  releaseId: number
  deploymentId: number
  taskId?: number | null
  version: string
  state?: string | null
  at: string
  isOnline: boolean
  canGoBackTo: boolean
  /** The file the version has now. Absent when it is not known, and from a server that does not say. */
  packageSha256?: string
  problem?: AppProblem | null
  /** Where it came from. Absent when it is not known, and from a server that does not say. */
  origin?: AppVersionOrigin | null
}

export interface AppVersionOrigin {
  kind: string
  uploadedBy?: string | null
  commit?: string | null
  /** The repository Squid fetched it from. Absent, with the two below, for an uploaded file. */
  repository?: string | null
  reference?: string | null
  folder?: string | null
}

export interface AppDetail extends AppDto {
  lastTaskId?: number | null
  /** Whether they may upload a new version here, without the space's packages being theirs to edit. Absent when not, and from a server that cannot take one. */
  canUpload?: boolean
  /** Why nobody can upload one here: `used_elsewhere` or `no_single_package`. Absent for somebody who may not change the app anyway. */
  uploadRefusal?: string | null
  containerPort?: number | null
  healthPath?: string | null
  /** The folder in its container whose files every new version gets; absent when it keeps none, and from a server that cannot. */
  keepFolder?: string | null
  versions: AppVersion[]
}

export interface AppServer {
  id: number
  name: string
  available: boolean
  reason?: string | null
}

/** One of the variables an app itself runs with, as a publish gives it. One that is not named keeps what it has. */
export interface AppVariableInput {
  name: string
  value?: string
  isSensitive?: boolean
  /** Squid makes a random secret, unless it has a value already. */
  generate?: boolean
  /** Takes it away. */
  remove?: boolean
}

export interface AppVariable {
  name: string
  /** Absent when it is for the whole app. */
  part?: string | null
  /** Null for a secret. */
  value?: string | null
  isSensitive: boolean
  /** Made on the project's Variables page, for more or less than where the app runs. A publish does not touch it. */
  isFromVariablesPage: boolean
  /** Whether the online version has it as it is now; null when that cannot be told. */
  inUse?: boolean | null
}

export interface AppVariables {
  canEdit: boolean
  items: AppVariable[]
}

export interface PublishAppCommand {
  spaceId: number
  /** Left out for a new app. */
  projectId?: number
  name?: string
  machineId?: number
  /** With `version`, a package that was uploaded. Left out with `sourceAddress`. */
  packageId?: string
  version?: string
  /** Instead of a version: a public repository, or a folder in it. Only for a server that has publishes that go on by themselves. */
  sourceAddress?: string
  containerPort?: number
  healthPath?: string
  /** Left out, an app goes on keeping what it keeps; empty, it stops. An older server ignores it, so it is asked only where {@link listLeftFiles} is known. */
  keepFolder?: string
  variables?: AppVariableInput[]
  /** The file of the version that was shown: Squid publishes this one or nothing, as a version can be uploaded again with another file. An older server ignores it. */
  packageSha256?: string
  /** Values that look private and that the person says everybody may read. Only with `packageSha256`, the file they looked at. */
  confirmedPublicNames?: string[]
  /** Publishes also when the project holds scripts meant for the server, which Squid Apps does not run. */
  withoutPackageScripts?: boolean
  /** What becomes of the app's steps when somebody changed them: they stay, or Squid makes them again and what was changed is lost. */
  steps?: 'keep' | 'replace'
  /** With `replace`: the steps that may be lost, as {@link AppSteps.sha256}. Others by now, and nothing is replaced. */
  stepsSha256?: string
}

/** The steps Squid made for an app, and whether they are still its own. */
export interface AppSteps {
  /** Empty when somebody deleted them. */
  names: string[]
  /** They are not as Squid made them. */
  changed: boolean
  /** A person said that they stay, so Squid no longer makes them. */
  kept: boolean
  sha256?: string | null
  /** The version that was published with the steps as they are now, so its release still shows them. */
  versionWithThem?: string | null
}

export interface PublishAppResult {
  projectId: number
  environmentId: number
  releaseId: number
  deploymentId: number
  taskId: number
}

/** Files Squid kept for an app on a server. */
export interface KeptFiles {
  id: number
  projectId: number
  /** What a person types to delete them. */
  appName: string
  machineId: number
  environmentId: number
  environmentName: string
  folder: string
  volume: string
  createdDate: string
}

export interface KeptFilesState {
  exists: boolean
  /** In Docker's words, such as `12.3MB`; absent when it did not say. */
  size?: string | null
  /** The containers that have them. While there are any, they cannot be deleted. */
  usedBy: string[]
}

const BASE = '/v2/apps'
// Status pages ask again and again; an answer kept from before would show an app as it was.
const FRESH: RequestConfig = { noCache: true, silentLoading: true }
const ALL = { skip: 0, take: Number.POSITIVE_INFINITY }

export async function listApps() {
  return (await getPage<AppDto>(BASE, ALL, {}, FRESH)).items
}

export function getApp(projectId: number) {
  return apiV2.get<AppDetail>(`${BASE}/${projectId}`, FRESH)
}

/** The app a project is, or null when it is not one (or the server has no apps yet). */
export function findApp(projectId: number) {
  return apiV2.getOrNull<AppDetail>(`${BASE}/${projectId}`, FRESH)
}

export function getAppSteps(projectId: number) {
  return apiV2.get<AppSteps>(`${BASE}/${projectId}/steps`, FRESH)
}

export function getAppVariables(projectId: number) {
  return apiV2.get<AppVariables>(`${BASE}/${projectId}/variables`, FRESH)
}

/** Null from a server that cannot keep files. */
export function listKeptFiles(projectId: number) {
  return apiV2.getOrNull<KeptFiles[]>(`${BASE}/${projectId}/kept-files`, FRESH)
}

/** What apps that were deleted left on the servers. Null from a server that cannot keep files. */
export async function listLeftFiles() {
  try {
    return (await getPage<KeptFiles>(`${BASE}/deleted/kept-files`, ALL, {}, FRESH)).items
  } catch (error) {
    if (isNotFound(error)) return null
    throw error
  }
}

/** Asks the server itself, so it takes a moment. */
export function getKeptFilesState({ projectId, id }: KeptFiles) {
  return apiV2.get<KeptFilesState>(`${BASE}/${projectId}/kept-files/${id}/state`, FRESH)
}

export function deleteKeptFiles({ projectId, id }: KeptFiles, appName: string) {
  return apiV2.delete<unknown>(`${BASE}/${projectId}/kept-files/${id}`, { data: { appName } })
}

/** Says that they are lost, so the app may start with an empty folder. */
export function forgetKeptFiles({ projectId, id }: KeptFiles) {
  return apiV2.post<unknown>(`${BASE}/${projectId}/kept-files/${id}/forget`)
}

export async function listAppServers() {
  return (await getPage<AppServer>(`${BASE}/servers`, ALL, {}, FRESH)).items
}

export function publishApp(command: PublishAppCommand) {
  return apiV2.post<PublishAppResult>(`${BASE}/publish`, command)
}

/** Stores a new version of the app's own package; the server knows which package that is. */
export function pushAppVersion(projectId: number, body: Blob, options: Pick<PushBuiltInPackageOptions, 'fileName' | 'signal' | 'onProgress'>) {
  return apiV2.post<PushBuiltInPackageData, Blob>(`${BASE}/${projectId}/versions`, body, { params: { fileName: options.fileName }, ...fileBodyConfig(body, options) })
}

/** Takes back a version just uploaded with {@link pushAppVersion}. */
export function deleteAppVersion(projectId: number, version: string) {
  return apiV2.delete<{ deleted: boolean }>(`${BASE}/${projectId}/versions/${encodeURIComponent(version)}`)
}

/** Deploys an earlier version again, on the app's own servers only. */
export function goBackTo(spaceId: number, app: AppDetail, version: AppVersion) {
  return apiV2.post<unknown>('/v2/deployments/rollbacks', {
    spaceId,
    projectId: app.projectId,
    environmentId: app.environmentId,
    releaseId: version.releaseId,
    specificMachineIds: app.servers.map((server) => String(server.id)),
  })
}
