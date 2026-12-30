import { apiV2, getPage } from 'utils/request'

/** What a server before the `options` change sends and expects. Only kept so such a server still loads and saves. */
export interface AssistantModelLimits {
  maxConcurrentConversations: number
  maxTurnsPerRun: number
  maxOutputTokensPerTurn: number
  maxRunDurationSeconds: number
}

/**
 * The optional settings, by the key each descriptor names. A null (or missing) value means "use the default": the page never fills a default in.
 * An integer setting is a number and a JSON-object setting is an object; a kind this version does not know is carried as it came.
 */
export type AssistantModelOptions = Record<string, unknown>

/** One optional setting, as the server describes it. A setting added on the server shows up by being listed here. */
export interface AssistantModelOptionDescriptor {
  key: string
  label: string
  /** The server sends the enum by name: `Integer` or `JsonObject`; a later one is shown read-only. */
  kind: string
  helpText?: string | null
  /** What an empty field stands for, in words: "No limit". */
  defaultText?: string | null
  defaultValue?: number | null
  min?: number | null
  max?: number | null
  /** The most bytes a JSON-object value may take. */
  maxLength?: number | null
}

export interface AssistantModelSettings {
  enabled: boolean
  format: string | null
  endpoint: string | null
  /** The key itself is never returned: only whether one is stored. */
  apiKeyConfigured: boolean
  model: string | null
  /** Absent on a server from before the `options` change. */
  options?: AssistantModelOptions | null
  /** Only on a server from before the `options` change. */
  limits?: AssistantModelLimits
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
  /** The optional settings this format takes; absent on a server from before the `options` change. */
  options: AssistantModelOptionDescriptor[]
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
  /** Every optional setting, the same ones a save sends: a test proves exactly what it was given. Left out only for a server from before `options`. */
  options?: AssistantModelOptions
}

export interface SaveAssistantModelCommand extends AssistantModelConnection {
  enabled: boolean
  /** Only for a server from before `options`, which requires it. */
  limits?: AssistantModelLimits
}

/** A test makes several real calls to the model provider, and the server lets a model that queues take up to 5 minutes: wait a little longer than that. */
export const TEST_TIMEOUT_MS = 330000
const EVERY_ROW = { skip: 0, take: Number.POSITIVE_INFINITY }

export function getAssistantModelSettings() {
  return apiV2.get<AssistantModelSettings>('/v2/assistant-model-settings', { noCache: true })
}

export async function getAssistantModelFormats() {
  return (await getPage<AssistantModelFormat>('/v2/assistant-model-settings/formats', EVERY_ROW)).items.map((format) => ({ ...format, fields: format.fields ?? [], options: format.options ?? [] }))
}

export function saveAssistantModelSettings(command: SaveAssistantModelCommand) {
  return apiV2.put<AssistantModelSettings, SaveAssistantModelCommand>('/v2/assistant-model-settings', command)
}

export function testAssistantModelConnection(command: AssistantModelConnection, signal?: AbortSignal) {
  return apiV2.post<AssistantModelTestResult, AssistantModelConnection>('/v2/assistant-model-settings/connection-tests', command, { timeout: TEST_TIMEOUT_MS, signal })
}
