import type { PublishAppCommand } from './apps'
import { apiV2, getPage, type RequestConfig } from 'utils/request'

export type AppSetupStatus = 'Queued' | 'Running' | 'Waiting' | 'Succeeded' | 'Failed' | 'Cancelled'
export type AppSetupItemState = 'Pending' | 'Active' | 'NeedsPerson' | 'Done' | 'Failed' | 'Cancelled'

/** One thing that has to happen for the app to be online. The server decides which there are. */
export interface AppSetupItem {
  code: string
  state: AppSetupItemState
  /** What can be done now, for whoever may: `cancel`, `open_task`. */
  actions: string[]
}

/** One thing Squid changed by itself to publish again. */
export interface AppSetupRepair {
  /** Why the publish before failed. */
  code: string
  /** What was changed, such as `container_port`. */
  changed: string
  from: string
  to: string
}

/** One publish of an app that goes on without the page that started it. */
export interface AppSetup {
  id: number
  /** Null while a new app has none yet. */
  projectId?: number | null
  name?: string | null
  packageId: string
  version: string
  status: AppSetupStatus
  taskId?: number | null
  resultCode?: string | null
  resultDetail?: string | null
  items: AppSetupItem[]
  /** In order. Absent when nothing was changed, and from a server that repairs nothing. */
  repairs?: AppSetupRepair[] | null
}

const BASE = '/v2/apps/setups'
const FRESH: RequestConfig = { noCache: true, silentLoading: true }
const ALL = { skip: 0, take: Number.POSITIVE_INFINITY }

export function startAppSetup(command: PublishAppCommand) {
  return apiV2.post<AppSetup>(BASE, command)
}

export function getAppSetup(setupId: number) {
  return apiV2.get<AppSetup>(`${BASE}/${setupId}`, FRESH)
}

export async function listOpenAppSetups(projectId?: number) {
  return (await getPage<AppSetup>(BASE, ALL, { openOnly: true, projectId }, FRESH)).items
}

export function cancelAppSetup(setupId: number) {
  return apiV2.post<AppSetup>(`${BASE}/${setupId}/cancellation`, {})
}

export const appSetupEventsPath = (setupId: number) => `${BASE}/${setupId}/events`
