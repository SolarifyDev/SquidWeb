import { ApiError } from 'utils/request'
import { describe, expect, it } from 'vitest'
import { buildConnection, buildSaveCommand, formatFields, saveFailure } from './assistantSettingsForm'

const FORMAT = {
  kind: 'openai-chat',
  displayName: 'OpenAI chat',
  options: [],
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

  it('sendsTheOptionsOnTheConnection_SoATestAndASaveCarryTheSameOnes', () => {
    const options = { maxSteps: null, maxRunMinutes: 30 }
    const connection = buildConnection('openai-chat', fields, { properties: { endpoint: 'e', model: 'm' }, secrets: {} }, options)

    expect(connection.options).toEqual(options)
    expect(buildSaveCommand(true, connection)).toEqual({ format: 'openai-chat', endpoint: 'e', model: 'm', options, enabled: true })
  })

  it('leavesTheOptionsOutForAServerThatDoesNotKnowThem', () => {
    const connection = buildConnection('openai-chat', fields, { properties: { endpoint: 'e', model: 'm' }, secrets: {} })

    expect('options' in connection).toBe(false)
  })

  it('sendsTheLimitsBackOnlyWhenTheServerSentThem', () => {
    expect(buildSaveCommand(true, { format: 'f', endpoint: 'e', model: 'm' }, LIMITS)).toEqual({ format: 'f', endpoint: 'e', model: 'm', enabled: true, limits: LIMITS })
    expect('limits' in buildSaveCommand(true, { format: 'f', endpoint: 'e', model: 'm' })).toBe(false)
  })

  it('pointsAtTheKeyFieldWhenTheKeyMustBeEnteredAgain', () => {
    expect(saveFailure(new ApiError('words', 400, 400, { errorKind: 'AssistantModelKeyNeedsReentry' }))).toMatchObject({ field: 'apiKey' })
  })

  it('pointsAtTheTestButtonWhenTheSettingsWereNotTested', () => {
    expect(saveFailure(new ApiError('words', 409, 409, { errorKind: 'AssistantModelNotTested' }))).toMatchObject({ pointAtTest: true })
  })

  it('showsTheServersMessageForAnyOtherKindOrNone_NeverMatchingItsText', () => {
    expect(saveFailure(new ApiError('Reload and try again', 409, 409, { errorKind: 'AssistantModelSettingsConcurrentChange' }))).toEqual({ text: 'Reload and try again' })
    expect(saveFailure(new ApiError('cannot be enabled until a connection test has passed', 409, 409, {}))).toEqual({ text: 'cannot be enabled until a connection test has passed' })
  })
})
