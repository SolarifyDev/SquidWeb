import { apiV2, getPage } from 'utils/request'

export interface AssistantModelLimits {
  maxConcurrentConversations: number
  maxTurnsPerRun: number
  maxOutputTokensPerTurn: number
  maxRunDurationSeconds: number
}

export interface AssistantModelSettings {
  enabled: boolean
  format: string | null
  endpoint: string | null
  /** The key itself is never returned: only whether one is stored. */
  apiKeyConfigured: boolean
  model: string | null
  limits: AssistantModelLimits
  /** Whether the saved endpoint, format, model and key are exactly what the last passing test checked. Enabling needs it. */
  testedSuccessfully: boolean
  lastTestedDate?: string | null
}

export interface AssistantModelFieldDescriptor {
  /** The property name in the settings and commands: `endpoint`, `apiKey`, `model`. */
  key: string
  label: string
  /** The server sends the enum by name: `Text` or `Secret`. */
  kind: string
  required: boolean
  default?: string | null
  placeholder?: string | null
  helpText?: string | null
}

export interface AssistantModelFormat {
  kind: string
  displayName: string
  description?: string | null
  fields: AssistantModelFieldDescriptor[]
}

export interface AssistantModelCheck {
  name: string
  passed: boolean
  reason: string
  /** What to change when the check failed; null when it passed. */
  suggestion?: string | null
}

export interface AssistantModelTestResult {
  passed: boolean
  checks: AssistantModelCheck[]
}

/** What the Test connection button sends. `apiKey` is left out to test with the stored key. */
export interface AssistantModelConnection {
  format: string
  endpoint: string
  model: string
  apiKey?: string
}

export interface SaveAssistantModelCommand extends AssistantModelConnection {
  enabled: boolean
  limits: AssistantModelLimits
}

// A test makes several real calls to the model provider.
const TEST_TIMEOUT_MS = 90000
const EVERY_ROW = { skip: 0, take: Number.POSITIVE_INFINITY }

export function getAssistantModelSettings() {
  return apiV2.get<AssistantModelSettings>('/v2/assistant-model-settings', { noCache: true })
}

export async function getAssistantModelFormats() {
  return (await getPage<AssistantModelFormat>('/v2/assistant-model-settings/formats', EVERY_ROW)).items.map((format) => ({ ...format, fields: format.fields ?? [] }))
}

export function saveAssistantModelSettings(command: SaveAssistantModelCommand) {
  return apiV2.put<AssistantModelSettings, SaveAssistantModelCommand>('/v2/assistant-model-settings', command)
}

export function testAssistantModelConnection(command: AssistantModelConnection) {
  return apiV2.post<AssistantModelTestResult, AssistantModelConnection>('/v2/assistant-model-settings/connection-tests', command, { timeout: TEST_TIMEOUT_MS })
}
