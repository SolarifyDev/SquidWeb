import { apiV2, getPage, type RequestConfig } from 'utils/request'

export type AppStatus = 'Online' | 'Publishing' | 'NeedsAttention' | 'NotOnline'

export interface AppProblem {
  code: string
  detail?: string | null
  version?: string | null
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
  /** The recipe it was made with: `dockerfile`, `static-site` or `kubernetes-containers`. */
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
  problem?: AppProblem | null
}

export interface AppDetail extends AppDto {
  lastTaskId?: number | null
  containerPort?: number | null
  healthPath?: string | null
  versions: AppVersion[]
}

export interface AppServer {
  id: number
  name: string
  available: boolean
  reason?: string | null
}

export interface PublishAppCommand {
  spaceId: number
  /** Left out for a new app. */
  projectId?: number
  name?: string
  machineId?: number
  packageId: string
  version: string
  containerPort?: number
  healthPath?: string
}

export interface PublishAppResult {
  projectId: number
  environmentId: number
  releaseId: number
  deploymentId: number
  taskId: number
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

export async function listAppServers() {
  return (await getPage<AppServer>(`${BASE}/servers`, ALL, {}, FRESH)).items
}

export function publishApp(command: PublishAppCommand) {
  return apiV2.post<PublishAppResult>(`${BASE}/publish`, command)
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
