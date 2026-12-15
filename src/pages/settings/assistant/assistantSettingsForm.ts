import type { ProviderFieldDescriptor } from 'pages/apis/packageStore'
import type { AssistantModelConnection, AssistantModelFormat, AssistantModelLimits, SaveAssistantModelCommand } from 'pages/apis/assistantModel'
import { errorKindOf, ERROR_KIND } from 'components/assistant/assistantErrors'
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

export interface SaveFailure {
  text: string
  /** The field the person has to fix: the API key must be typed again. */
  field?: 'apiKey'
  /** The person has to run the connection test before saving with the assistant enabled. */
  pointAtTest?: boolean
}

/** Why a save was refused, in words that say what to do, by the server's `errorKind`; a kind not known here shows the server's own message. */
export function saveFailure(error: unknown): SaveFailure {
  const message = (error as { message?: string })?.message || 'Failed to save the settings.'

  switch (errorKindOf(error)) {
    case ERROR_KIND.modelKeyNeedsReentry:
      return { text: 'Enter the API key again: the endpoint now points to another host, so the stored key cannot be reused.', field: 'apiKey' }
    case ERROR_KIND.modelNotTested:
      return { text: 'Not saved: run Test connection for exactly these settings first, then save again.', pointAtTest: true }
    default:
      return { text: message }
  }
}
