import type { ProviderFieldDescriptor } from 'pages/apis/packageStore'
import type { AssistantModelConnection, AssistantModelFormat, AssistantModelLimits, SaveAssistantModelCommand } from 'pages/apis/assistantModel'
import { buildSubmission, type ProviderFormValue } from 'components/providerForm/providerFormValues'

export const LIMIT_FIELDS: { key: keyof AssistantModelLimits; label: string; min: number; max: number }[] = [
  { key: 'maxConcurrentConversations', label: 'Max concurrent conversations', min: 1, max: 50 },
  { key: 'maxTurnsPerRun', label: 'Max turns per run', min: 1, max: 100 },
  { key: 'maxOutputTokensPerTurn', label: 'Max output tokens per turn', min: 64, max: 200000 },
  { key: 'maxRunDurationSeconds', label: 'Max run duration (seconds)', min: 10, max: 3600 },
]

/** The fields a wire format declares, as the generic provider form takes them. */
export function formatFields(format: AssistantModelFormat | undefined): ProviderFieldDescriptor[] {
  return (format?.fields ?? []).map((field) => ({
    key: field.key,
    label: field.label,
    kind: field.kind === 'Secret' ? 'Secret' : 'Text',
    required: field.required,
    default: field.default,
    placeholder: field.placeholder,
    helpText: field.helpText,
    options: [],
  }))
}

/**
 * What a test or a save sends for the connection. The API key is sent only when it was typed: leaving it out tells the server to use
 * the stored one (which it refuses once the endpoint moved to another host).
 */
export function buildConnection(format: string, fields: ProviderFieldDescriptor[], value: ProviderFormValue): AssistantModelConnection {
  const { properties, secrets } = buildSubmission(fields, value)
  const connection: AssistantModelConnection = { format, endpoint: (properties.endpoint ?? '').trim(), model: (properties.model ?? '').trim() }

  if (secrets.apiKey) connection.apiKey = secrets.apiKey

  return connection
}

export function buildSaveCommand(enabled: boolean, connection: AssistantModelConnection, limits: AssistantModelLimits): SaveAssistantModelCommand {
  return { ...connection, enabled, limits }
}

/** Why a save was refused, in words that say what to do: the server answers 409 when enabling needs a passing test first. */
export function saveFailureText(error: unknown): string {
  const status = (error as { status?: number })?.status
  const message = (error as { message?: string })?.message || 'Failed to save the settings.'

  return status === 409 ? `Not saved. ${message}` : message
}
