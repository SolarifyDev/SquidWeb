import { describe, expect, it } from 'vitest'
import { ApiError } from 'utils/request'
import { classifySendError, GENERIC_RUN_ERROR, runFailureText } from './assistantErrors'

const api = (message: string, status: number, raw: object = {}) => new ApiError(message, status, status, raw)

describe('runFailureText', () => {
  it('mapsKnownKindsAndFallsBackToAGenericSentence', () => {
    expect(runFailureText('ModelRateLimited')).toMatch(/limiting requests/)
    expect(runFailureText('ModelUnauthorized')).toMatch(/administrator/)
    expect(runFailureText('SomethingNew')).toBe(GENERIC_RUN_ERROR)
    expect(runFailureText(undefined)).toBe(GENERIC_RUN_ERROR)
  })
})

describe('classifySendError', () => {
  it.each([
    [api('The assistant is not enabled on this Squid instance', 409), 'disabled'],
    [api('The assistant is still answering the previous message in this conversation.', 409), 'busy'],
    [api('The assistant is not available in space 2: AI agents are disabled there', 403), 'spaceDisabled'],
    [api('You are not a member of space 2', 403), 'notMember'],
    [api('x', 403, { errorKind: 'InteractiveSessionRequired' }), 'notInteractive'],
    [api('The message is not valid: empty', 400), 'invalid'],
    [new Error('Network Error'), 'other'],
  ])('classifies %#', (error, problem) => {
    expect(classifySendError(error).problem).toBe(problem)
  })
})
