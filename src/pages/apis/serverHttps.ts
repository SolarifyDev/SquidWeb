import { apiV2, type RequestConfig } from 'utils/request'

export type ServerHttpsState = 'off' | 'starting' | 'on' | 'stopping' | 'failed'

/** Whether the apps of a server get an https address. */
export interface ServerHttps {
  state: ServerHttpsState
  /** The apps get names under it. Null when it is off. */
  baseDomain?: string | null
  /** What went wrong and what helps. Also while it is on, when its web server does not run or a newer one did not start. */
  message?: string | null
  /** The names of its apps, which lead nowhere once it is turned off. */
  names?: string[]
  /** When the server last said how its web server is. An older Squid does not say. */
  checkedDate?: string | null
  /** Squid has a newer web server for it, which it gets once a person turns https on again. */
  hasNewerWebServer?: boolean
  /** Why it cannot be turned on now. */
  refusal?: string | null
}

export interface TurnOnServerHttps {
  baseDomain?: string
  publicIp?: string
  accepted: boolean
}

const FRESH: RequestConfig = { noCache: true, silentLoading: true }
const pathOf = (machineId: number) => `/v2/machines/${machineId}/https`

/** Null from a server that cannot give apps an https address. */
export function getServerHttps(machineId: number) {
  return apiV2.getOrNull<ServerHttps>(pathOf(machineId), FRESH)
}

/** Answers at once; {@link getServerHttps} says how it went. */
export function turnOnServerHttps(machineId: number, wanted: TurnOnServerHttps) {
  return apiV2.put<ServerHttps>(pathOf(machineId), wanted)
}

/** Frees ports 80 and 443. Answers at once. */
export function turnOffServerHttps(machineId: number) {
  return apiV2.delete<ServerHttps>(pathOf(machineId))
}
