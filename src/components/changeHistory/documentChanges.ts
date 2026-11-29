import { EventCategory, type EventDto } from 'pages/apis/events'

/** One changed field of an edited document, read from its DocumentModified event. Secrets carry no values. */
export interface DocumentFieldChange {
  field: string
  oldValue: string | null
  newValue: string | null
  isSecret: boolean
}

export interface DocumentEventReferences {
  documentType: string
  name: string
  changes: DocumentFieldChange[]
}

const DOCUMENT_CATEGORIES = new Set<number>([EventCategory.DocumentCreated, EventCategory.DocumentModified, EventCategory.DocumentDeleted])

// The references JSON has been written in both PascalCase and camelCase, so every key is read case-insensitively.
function pick(source: Record<string, unknown>, key: string): unknown {
  const match = Object.keys(source).find((candidate) => candidate.toLowerCase() === key.toLowerCase())

  return match == null ? undefined : source[match]
}

function asText(value: unknown): string | null {
  if (value == null) return null

  return typeof value === 'string' ? value : JSON.stringify(value)
}

function readChange(raw: unknown): DocumentFieldChange | null {
  if (!raw || typeof raw !== 'object') return null
  const source = raw as Record<string, unknown>
  const field = asText(pick(source, 'field'))

  if (!field) return null

  const isSecret = pick(source, 'isSecret') === true

  // A secret never shows a value, even if one were ever sent by mistake.
  return { field, isSecret, oldValue: isSecret ? null : asText(pick(source, 'oldValue')), newValue: isSecret ? null : asText(pick(source, 'newValue')) }
}

export function readDocumentReferences(referencesJson: string | null | undefined): DocumentEventReferences {
  let parsed: unknown = null

  try {
    parsed = referencesJson ? JSON.parse(referencesJson) : null
  } catch {
    parsed = null
  }

  const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  const changes = pick(source, 'changes')

  return {
    documentType: asText(pick(source, 'documentType')) ?? '',
    name: asText(pick(source, 'name')) ?? '',
    changes: Array.isArray(changes) ? changes.map(readChange).filter((change): change is DocumentFieldChange => !!change) : [],
  }
}

export function isDocumentEvent(event: EventDto) {
  return DOCUMENT_CATEGORIES.has(event.category)
}

/**
 * The create / edit / delete events of one document that events can only name (for example an account, whose events carry
 * no id). Events arrive newest first; when an edit renamed the document, the older events carry the old name, so the name
 * being followed switches to the old one from that event on.
 */
export function documentEventsByName(events: EventDto[], documentType: string, currentName: string): EventDto[] {
  const names = new Set([currentName])
  const matched: EventDto[] = []

  for (const event of events) {
    if (!isDocumentEvent(event)) continue

    const references = readDocumentReferences(event.referencesJson)

    if (references.documentType !== documentType || !names.has(references.name)) continue

    matched.push(event)

    const rename = references.changes.find((change) => change.field === 'Name')

    if (rename?.oldValue) names.add(rename.oldValue)
  }

  return matched
}

/** "Credentials.secretKey" → "Credentials › secret key". */
export function fieldLabel(field: string): string {
  return field
    .split('.')
    .map((part) => part.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (first) => first.toUpperCase()))
    .join(' › ')
}

export function describeValue(value: string | null): string {
  return value == null || value === '' ? '(empty)' : value
}
