import { apiV2 } from 'utils/request'

/** The administrator's switch for engines other than the server's own model. */
export interface AssistantEngineSettings {
  /** Whether people may run the assistant on their own computer. */
  allowLocalEngines: boolean
}

const URL = '/v2/assistant-engine-settings'

export function getAssistantEngineSettings() {
  return apiV2.get<AssistantEngineSettings>(URL, { noCache: true })
}

export function saveAssistantEngineSettings(allowLocalEngines: boolean) {
  return apiV2.put<AssistantEngineSettings, AssistantEngineSettings>(URL, { allowLocalEngines })
}
