import { describe, expect, it } from 'vitest'
import type { AssistantModelOptionDescriptor } from 'pages/apis/assistantModel'
import { buildOptions, changedCount, describeJsonError, draftOf, insecureEndpointWarning, isEditableKind, isSet, optionErrorsFromMessage, validateOption, validateOptions } from './assistantOptions'

const RUN_MINUTES: AssistantModelOptionDescriptor = { key: 'maxRunMinutes', label: 'Max run time (minutes)', kind: 'Integer', defaultText: 'No limit', defaultValue: null, min: 1, max: 1440 }
const STEPS: AssistantModelOptionDescriptor = { key: 'maxSteps', label: 'Max model calls per run', kind: 'Integer', defaultText: '200', defaultValue: 200, min: 1, max: 1000 }
const EXTRA: AssistantModelOptionDescriptor = { key: 'extraRequestFields', label: 'Extra request fields', kind: 'JsonObject', defaultText: 'Nothing added', maxLength: 64 }
const FUTURE: AssistantModelOptionDescriptor = { key: 'futureThing', label: 'Future thing', kind: 'Duration', defaultText: 'Never' }
const ALL = [RUN_MINUTES, STEPS, EXTRA, FUTURE]

describe('draftOf', () => {
  it('startsAnUnsetSettingEmpty_NeverWithItsDefault', () => {
    expect(draftOf(STEPS, { maxSteps: null })).toBeNull()
    expect(draftOf(STEPS, {})).toBeNull()
    expect(draftOf(STEPS, undefined)).toBeNull()
    expect(draftOf(EXTRA, { extraRequestFields: null })).toBe('')
  })

  it('showsASetValue_AndAnObjectAsIndentedText', () => {
    expect(draftOf(STEPS, { maxSteps: 50 })).toBe(50)
    expect(draftOf(EXTRA, { extraRequestFields: { temperature: 0.2 } })).toBe('{\n  "temperature": 0.2\n}')
  })

  it('carriesAKindItDoesNotKnowAsItCame', () => {
    expect(draftOf(FUTURE, { futureThing: 'PT5M' })).toBe('PT5M')
  })
})

describe('isEditableKind', () => {
  it.each([['Integer', true], ['JsonObject', true], ['Duration', false]])('%s -> %s', (kind, editable) => {
    expect(isEditableKind(kind)).toBe(editable)
  })
})

describe('isSet and changedCount', () => {
  it('countsOnlyTheSettingsThatHoldAValue', () => {
    const drafts: Record<string, unknown> = { maxRunMinutes: 30, maxSteps: null, extraRequestFields: '  ', futureThing: null }

    expect(isSet(RUN_MINUTES, 30)).toBe(true)
    expect(isSet(EXTRA, '  ')).toBe(false)
    expect(changedCount(ALL, (d) => drafts[d.key])).toBe(1)
  })

  it('countsAValueEqualToTheDefaultAsSet_BecauseItIsPinned', () => {
    expect(changedCount([STEPS], () => 200)).toBe(1)
  })

  it('countsAnUnknownKindThatHoldsAValue', () => {
    expect(changedCount([FUTURE], () => 'PT5M')).toBe(1)
  })

  it('isZeroForNoDescriptors', () => {
    expect(changedCount([], () => 1)).toBe(0)
  })
})

describe('validateOption', () => {
  it('acceptsEmptyAndInRangeIntegers', () => {
    expect(validateOption(RUN_MINUTES, null)).toBeNull()
    expect(validateOption(RUN_MINUTES, 1)).toBeNull()
    expect(validateOption(RUN_MINUTES, 1440)).toBeNull()
  })

  it.each([0, 1441, 2.5])('refusesAnIntegerOutOfRangeOrFractional: %s', (value) => {
    expect(validateOption(RUN_MINUTES, value)).toBe('Enter a whole number from 1 to 1440, or leave it empty for the default.')
  })

  it('refusesJsonThatIsNotAnObject', () => {
    expect(validateOption(EXTRA, '[1]')).toMatch(/Must be a JSON object/)
    expect(validateOption(EXTRA, '"x"')).toMatch(/Must be a JSON object/)
    expect(validateOption(EXTRA, 'null')).toMatch(/Must be a JSON object/)
  })

  it('treatsBlankJsonAsUnset', () => {
    expect(validateOption(EXTRA, '   ')).toBeNull()
  })

  it('refusesJsonLongerThanTheLimitInBytes', () => {
    const big = JSON.stringify({ a: 'é'.repeat(40) })

    expect(validateOption(EXTRA, big)).toBe('Too long: at most 64 bytes.')
    expect(validateOption(EXTRA, '{"a":1}')).toBeNull()
  })

  it('neverComplainsAboutAKindItDoesNotKnow', () => {
    expect(validateOption(FUTURE, 'anything')).toBeNull()
  })

  it('collectsErrorsByKey', () => {
    const drafts: Record<string, unknown> = { maxRunMinutes: 0, maxSteps: 5, extraRequestFields: '{', futureThing: 'x' }

    expect(Object.keys(validateOptions(ALL, (d) => drafts[d.key]))).toEqual(['maxRunMinutes', 'extraRequestFields'])
  })
})

describe('describeJsonError', () => {
  it('saysWhereItFails_ByLineAndColumn', () => {
    const text = '{\n  "a": 1,\n  "b": }'

    expect(describeJsonError(text)).toMatch(/^Not valid JSON at line 3, column 8/)
  })

  it('pointsAtTheEndForATruncatedObject', () => {
    expect(describeJsonError('{"a": 1')).toMatch(/^Not valid JSON at line 1, column 8/)
  })

  it('isNullForBlankAndForAnObject', () => {
    expect(describeJsonError('')).toBeNull()
    expect(describeJsonError('{"temperature": 0.2}')).toBeNull()
  })

  it('asksForAnObjectWithTheExample', () => {
    expect(describeJsonError('[1, 2]')).toBe('Must be a JSON object, for example {"temperature": 0.2}.')
  })
})

describe('buildOptions', () => {
  const loaded = { maxRunMinutes: null, maxSteps: 50, maxOutputTokens: 4000, extraRequestFields: null, futureThing: 'PT5M' }
  const drafts: Record<string, unknown> = { maxRunMinutes: null, maxSteps: null, extraRequestFields: '', futureThing: 'PT5M' }

  it('sendsNullForEveryEmptySettingSoTheServerUsesItsDefault', () => {
    const options = buildOptions(loaded, ALL, (d) => drafts[d.key])

    expect(options).toMatchObject({ maxRunMinutes: null, maxSteps: null, extraRequestFields: null })
  })

  it('sendsASetIntegerAsANumberAndJsonAsAnObject', () => {
    const next: Record<string, unknown> = { ...drafts, maxRunMinutes: 30, extraRequestFields: '{"temperature": 0.2}' }

    expect(buildOptions(loaded, ALL, (d) => next[d.key])).toMatchObject({ maxRunMinutes: 30, extraRequestFields: { temperature: 0.2 } })
  })

  it('keepsWhatTheScreenDoesNotShow_AKindItDoesNotKnowAndAKeyNoDescriptorNames', () => {
    const options = buildOptions(loaded, ALL, (d) => drafts[d.key])

    expect(options.futureThing).toBe('PT5M')
    expect(options.maxOutputTokens).toBe(4000)
  })

  it('startsFromNothingWhenTheServerSentNoOptions', () => {
    expect(buildOptions(null, [STEPS], () => 7)).toEqual({ maxSteps: 7 })
  })

  it('leavesAnInvalidJsonDraftOutAsNull_BecauseValidationStopsTheSendFirst', () => {
    expect(buildOptions({}, [EXTRA], () => '{')).toEqual({ extraRequestFields: null })
  })
})

describe('insecureEndpointWarning', () => {
  it('warnsForPlainHttpToAnotherHostWithAKey', () => {
    expect(insecureEndpointWarning('http://llm.example.com/v1', true)).toMatch(/unencrypted/)
    expect(insecureEndpointWarning(' HTTP://10.0.0.5:8000/v1', true)).toMatch(/unencrypted/)
  })

  it.each(['http://localhost:11434/v1', 'http://127.0.0.1:8000', 'http://[::1]:8000', 'http://api.localhost/v1', 'https://api.example.com/v1', '', 'http://'])('doesNotWarnFor %s', (endpoint) => {
    expect(insecureEndpointWarning(endpoint, true)).toBeNull()
  })

  it('doesNotWarnWithoutAKey', () => {
    expect(insecureEndpointWarning('http://llm.example.com/v1', false)).toBeNull()
  })
})

describe('optionErrorsFromMessage', () => {
  it('putsAServerComplaintOnTheSettingItNames', () => {
    const message = '"Max run time (minutes)" must be between 1 and 1440'

    expect(optionErrorsFromMessage(message, ALL)).toEqual({ maxRunMinutes: message })
  })

  it('isEmptyForAMessageThatNamesNone', () => {
    expect(optionErrorsFromMessage('Something else', ALL)).toEqual({})
  })
})
