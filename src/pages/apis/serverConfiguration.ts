import { apiV2 } from 'utils/request'

export interface ServerConfigurationDto {
  serverUrl: string
  commsUrl: string
  serverThumbprint: string
  pollingEnabled: boolean
  pollingPort: number
}

function normalizeServerConfiguration(payload: Record<string, unknown>): ServerConfigurationDto {
  return {
    serverUrl: String(payload.serverUrl ?? payload.ServerUrl ?? ''),
    commsUrl: String(payload.commsUrl ?? payload.CommsUrl ?? ''),
    serverThumbprint: String(payload.serverThumbprint ?? payload.ServerThumbprint ?? ''),
    pollingEnabled: Boolean(payload.pollingEnabled ?? payload.PollingEnabled ?? false),
    pollingPort: Number(payload.pollingPort ?? payload.PollingPort ?? 0),
  }
}

export async function getServerConfiguration(): Promise<ServerConfigurationDto> {
  const data = await apiV2.get<Record<string, unknown> | null>('/v2/server-settings')

  return normalizeServerConfiguration(data ?? {})
}
