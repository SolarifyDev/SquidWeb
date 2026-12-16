import type { AssistantModelOptionDescriptor, AssistantModelOptions } from 'pages/apis/assistantModel'

/** What a field holds while it is edited: a number (or null) for an integer, the text for a JSON object, and for a kind this version does not know the value as it came. */
export type OptionDraft = unknown

export const JSON_OBJECT_EXAMPLE = '{"temperature": 0.2}'

const EDITABLE_KINDS = ['Integer', 'JsonObject']

export function isEditableKind(kind: string) {
  return EDITABLE_KINDS.includes(kind)
}

/** The field's starting content from what the server holds. An unset setting starts empty: the default is only ever shown as a placeholder. */
export function draftOf(descriptor: AssistantModelOptionDescriptor, options: AssistantModelOptions | null | undefined): OptionDraft {
  const raw = options?.[descriptor.key]

  if (descriptor.kind === 'Integer') return typeof raw === 'number' ? raw : null
  if (descriptor.kind === 'JsonObject') return raw == null ? '' : JSON.stringify(raw, null, 2)

  return raw ?? null
}

export function isSet(descriptor: AssistantModelOptionDescriptor, draft: OptionDraft) {
  if (descriptor.kind === 'JsonObject') return typeof draft === 'string' && draft.trim() !== ''

  return draft !== null && draft !== undefined && draft !== ''
}

/** How many settings hold a value instead of using the default. */
export function changedCount(descriptors: AssistantModelOptionDescriptor[], draftFor: (descriptor: AssistantModelOptionDescriptor) => OptionDraft) {
  return descriptors.filter((descriptor) => isSet(descriptor, draftFor(descriptor))).length
}

function lineAndColumn(text: string, position: number) {
  const before = text.slice(0, Math.min(position, text.length))
  const lines = before.split('\n')

  return { line: lines.length, column: lines[lines.length - 1].length + 1 }
}

interface JsonFailure {
  at: number
  reason: string
}

const ENDS_TOO_EARLY = 'The text ends too early'

/** Finds where a text stops being JSON, because the engines' own messages differ (and many carry no position at all). */
function locateJsonFailure(text: string): JsonFailure {
  let i = 0
  const fail = (reason: string): never => { throw { at: i, reason } as JsonFailure }
  const unexpected = (reason: string) => fail(i >= text.length ? ENDS_TOO_EARLY : reason)
  const skip = () => { while (i < text.length && /\s/.test(text[i])) i += 1 }
  const expect = (char: string, reason: string) => { skip(); if (text[i] !== char) unexpected(reason); i += 1 }

  const string = () => {
    expect('"', 'Expected a double-quoted string')
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1
    if (i >= text.length) fail('The string is not closed')
    i += 1
  }
  const literal = () => {
    const found = /^(true|false|null|-?\d+(\.\d+)?([eE][+-]?\d+)?)/.exec(text.slice(i))

    if (!found) unexpected(`Unexpected character '${text[i]}'`)
    i += found![0].length
  }
  const list = (close: string, item: () => void) => {
    i += 1
    skip()
    if (text[i] === close) { i += 1; return }
    for (;;) {
      item()
      skip()
      if (text[i] === close) { i += 1; return }
      if (text[i] !== ',') unexpected(`Expected ',' or '${close}'`)
      i += 1
    }
  }
  const value = (): void => {
    skip()
    if (text[i] === '{') list('}', () => { string(); expect(':', "Expected ':'"); value() })
    else if (text[i] === '[') list(']', value)
    else if (text[i] === '"') string()
    else literal()
  }

  try {
    value()
    skip()
    if (i < text.length) fail(`Unexpected character '${text[i]}' after the value`)
  } catch (failure) {
    return failure as JsonFailure
  }

  return { at: text.length, reason: 'Not valid JSON' }
}

/** Why a text is not a JSON object, with the place it fails; null when it is one (or empty, which means unset). */
export function describeJsonError(text: string): string | null {
  if (text.trim() === '') return null

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    const { at, reason } = locateJsonFailure(text)
    const { line, column } = lineAndColumn(text, at)

    return `Not valid JSON at line ${line}, column ${column}: ${reason}.`
  }

  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? null : `Must be a JSON object, for example ${JSON_OBJECT_EXAMPLE}.`
}

function byteLength(text: string) {
  return new TextEncoder().encode(text).length
}

function validateInteger(descriptor: AssistantModelOptionDescriptor, draft: OptionDraft) {
  if (draft === null || draft === undefined || draft === '') return null

  const { min, max } = descriptor
  const range = min != null && max != null ? ` from ${min} to ${max}` : ''
  const inRange = typeof draft === 'number' && Number.isInteger(draft) && (min == null || draft >= min) && (max == null || draft <= max)

  return inRange ? null : `Enter a whole number${range}, or leave it empty for the default.`
}

function validateJson(descriptor: AssistantModelOptionDescriptor, draft: OptionDraft) {
  const text = typeof draft === 'string' ? draft : ''
  const problem = describeJsonError(text)

  if (problem) return problem
  if (text.trim() === '' || descriptor.maxLength == null) return null

  return byteLength(JSON.stringify(JSON.parse(text))) > descriptor.maxLength ? `Too long: at most ${descriptor.maxLength} bytes.` : null
}

/** What is wrong with one field, null when it is fine. A kind this version does not know is read-only, so it has nothing to get wrong. */
export function validateOption(descriptor: AssistantModelOptionDescriptor, draft: OptionDraft): string | null {
  if (descriptor.kind === 'Integer') return validateInteger(descriptor, draft)
  if (descriptor.kind === 'JsonObject') return validateJson(descriptor, draft)

  return null
}

export function validateOptions(descriptors: AssistantModelOptionDescriptor[], draftFor: (descriptor: AssistantModelOptionDescriptor) => OptionDraft) {
  const errors: Record<string, string> = {}

  for (const descriptor of descriptors) {
    const problem = validateOption(descriptor, draftFor(descriptor))

    if (problem) errors[descriptor.key] = problem
  }

  return errors
}

function valueOfDraft(descriptor: AssistantModelOptionDescriptor, draft: OptionDraft): unknown {
  if (!isSet(descriptor, draft)) return null
  if (descriptor.kind === 'Integer') return draft
  if (descriptor.kind !== 'JsonObject') return draft

  try {
    return JSON.parse(draft as string)
  } catch {
    return null
  }
}

/**
 * The options a test or a save sends: every setting the server sent comes back (a save replaces them all), each field the page shows
 * is replaced by what it holds now, and an empty one is null. A setting of a kind this version does not know goes back as it came.
 */
export function buildOptions(loaded: AssistantModelOptions | null | undefined, descriptors: AssistantModelOptionDescriptor[], draftFor: (descriptor: AssistantModelOptionDescriptor) => OptionDraft): AssistantModelOptions {
  const options: AssistantModelOptions = { ...(loaded ?? {}) }

  for (const descriptor of descriptors.filter((item) => isEditableKind(item.kind))) options[descriptor.key] = valueOfDraft(descriptor, draftFor(descriptor))

  return options
}

function isLocalHost(hostname: string) {
  return hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '[::1]' || /^127(\.\d+){3}$/.test(hostname)
}

/** A warning (never a refusal) when the key and the conversations would cross the network unencrypted. */
export function insecureEndpointWarning(endpoint: string, keySet: boolean): string | null {
  const text = endpoint.trim()

  if (!keySet || !/^http:\/\//i.test(text)) return null

  try {
    if (isLocalHost(new URL(text).hostname)) return null
  } catch {
    return null
  }

  return 'This endpoint uses http://, so the API key and every conversation travel unencrypted to another machine. Use https:// unless the network between is one you trust. You can still save.'
}

/** The server names a setting by its label in quotes when it refuses it: put the message on that setting. */
export function optionErrorsFromMessage(message: string, descriptors: AssistantModelOptionDescriptor[]) {
  const errors: Record<string, string> = {}

  for (const descriptor of descriptors) {
    if (message.includes(`"${descriptor.label}"`)) errors[descriptor.key] = message
  }

  return errors
}
