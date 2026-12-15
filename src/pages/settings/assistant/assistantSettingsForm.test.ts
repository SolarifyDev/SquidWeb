import { describe, expect, it } from 'vitest'
import { buildConnection, buildSaveCommand, formatFields, saveFailureText } from './assistantSettingsForm'

const FORMAT = {
  kind: 'openai-chat',
  displayName: 'OpenAI chat',
  fields: [
    { key: 'endpoint', label: 'Endpoint', kind: 'Text', required: true, default: 'https://api.openai.com/v1' },
    { key: 'apiKey', label: 'API key', kind: 'Secret', required: true },
    { key: 'model', label: 'Model', kind: 'Text', required: true },
  ],
}
const LIMITS = { maxConcurrentConversations: 3, maxTurnsPerRun: 25, maxOutputTokensPerTurn: 4096, maxRunDurationSeconds: 300 }

describe('assistantSettingsForm', () => {
  const fields = formatFields(FORMAT)

  it('mapsTheDeclaredFieldsToTheGenericForm', () => {
    expect(fields.map((field) => [field.key, field.kind])).toEqual([['endpoint', 'Text'], ['apiKey', 'Secret'], ['model', 'Text']])
  })

  it('leavesTheKeyOutWhenNothingWasTyped', () => {
    const connection = buildConnection('openai-chat', fields, { properties: { endpoint: ' https://x.test/v1 ', model: 'gpt' }, secrets: {} })

    expect(connection).toEqual({ format: 'openai-chat', endpoint: 'https://x.test/v1', model: 'gpt' })
    expect('apiKey' in connection).toBe(false)
  })

  it('sendsTheKeyOnlyWhenTyped', () => {
    expect(buildConnection('openai-chat', fields, { properties: { endpoint: 'e', model: 'm' }, secrets: { apiKey: 'sk-1' } }).apiKey).toBe('sk-1')
  })

  it('buildsTheSaveCommand', () => {
    expect(buildSaveCommand(true, { format: 'f', endpoint: 'e', model: 'm' }, LIMITS)).toEqual({ format: 'f', endpoint: 'e', model: 'm', enabled: true, limits: LIMITS })
  })

  it('explainsAConflictAsNotSaved', () => {
    expect(saveFailureText({ status: 409, message: 'run the test' })).toBe('Not saved. run the test')
    expect(saveFailureText({ status: 400, message: 'bad' })).toBe('bad')
  })
})
