import { describe, expect, it } from 'vitest'
import { ApiError } from 'utils/request'
import { classifySendError, deleteFailureText, GENERIC_RUN_ERROR, isLocalRunFailure, pairingFailureText, runFailureActions, runFailureText } from './assistantErrors'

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
    ['AssistantNotEnabled', 409, 'disabled'],
    ['AssistantRunActive', 409, 'busy'],
    ['AssistantSpaceDisabled', 403, 'spaceDisabled'],
    ['AssistantSpaceNotAccessible', 403, 'notMember'],
    ['InteractiveSessionRequired', 403, 'notInteractive'],
    ['AssistantConversationNotFound', 404, 'gone'],
    ['AssistantRunNotFound', 404, 'gone'],
    ['AssistantOperationNotAllowed', 403, 'other'],
    ['AssistantProtectedEnvironment', 403, 'other'],
  ])('classifiesTheKind%sBySomethingOtherThanItsMessage', (kind, status, problem) => {
    expect(classifySendError(api('words that match nothing', status, { errorKind: kind })).problem).toBe(problem)
  })

  it.each(['AssistantOperationNotAllowed', 'AssistantProtectedEnvironment'])('givesFriendlyTextForTheKind%s', (kind) => {
    expect(classifySendError(api('raw server words', 403, { errorKind: kind })).text).toMatch(/Make the change yourself/)
  })

  it('ignoresTheMessageText_SoSameWordsWithoutAKindAreNotClassified', () => {
    expect(classifySendError(api('The assistant is not enabled on this Squid instance', 409)).problem).toBe('other')
  })

  it.each([
    [api('The message is not valid: empty', 400, { errorKind: 'AssistantMessageInvalid' }), 'The message is not valid: empty'],
    [api('Something new', 409, { errorKind: 'FutureKind' }), 'Something new'],
    [new Error('Network Error'), 'Network Error'],
  ])('showsTheServersMessageForOtherErrors %#', (error, text) => {
    expect(classifySendError(error)).toEqual({ problem: 'other', text })
  })
})

describe('classifySendError on an older server', () => {
  it('saysTheAssistantIsNotAvailableForARouteTheServerDoesNotKnow', () => {
    expect(classifySendError(api('Not Found', 404))).toEqual({ problem: 'disabled', text: 'The assistant is not available on this server.' })
  })

  it('keepsTheSpecificMessageOfAConversationThatIsGone', () => {
    expect(classifySendError(api('Conversation not found', 404, { errorKind: 'AssistantConversationNotFound' })).problem).toBe('gone')
  })
})

describe('deleteFailureText', () => {
  it('saysToStopTheRunFirstWhileOneIsActive', () => {
    expect(deleteFailureText(api('active', 409, { errorKind: 'AssistantRunActive' }))).toMatch(/Stop it first/)
  })

  it('showsTheMessageOfAnyOtherFailureAndAFallbackWhenThereIsNone', () => {
    expect(deleteFailureText(new Error('Network Error'))).toBe('Network Error')
    expect(deleteFailureText('odd')).toBe('The conversation could not be deleted. Try again.')
  })
})

describe('classifySendError for too many runs', () => {
  it('hasItsOwnMessageAndDoesNotJoinARun', () => {
    const found = classifySendError(api('You already have 10', 429, { errorKind: 'AssistantTooManyRuns' }))

    expect(found.problem).toBe('other')
    expect(found.text).toBe('You already have the most assistant answers in progress that are allowed at once. Wait for one to finish or stop one, then send again.')
  })
})

describe('failures of the person\'s own computer', () => {
  const tool = { id: 'antigravity', name: 'Antigravity' }

  it.each([
    ['RunnerOffline', /did not pick this up in time/, ['retry', 'myComputer', 'builtin']],
    ['RunnerRevoked', /computer was removed/, ['myComputer', 'builtin']],
    ['HarnessNotSignedIn', /Antigravity is not signed in for Squid yet/, ['retry', 'myComputer']],
    ['HarnessCrashed', /Antigravity stopped unexpectedly/, ['retry', 'builtin']],
    ['HarnessUnavailable', /Antigravity could not be started/, ['retry', 'myComputer', 'builtin']],
    ['HarnessLimitReached', /Antigravity says you have reached its usage limit/, ['retry', 'builtin']],
    ['HarnessFailed', /Antigravity could not finish this answer/, ['retry', 'builtin']],
  ])('saysWhatHappenedAndWhatToDo_%s', (kind, text, actions) => {
    expect(runFailureText(kind, tool)).toMatch(text)
    expect(runFailureActions(kind)).toEqual(actions)
    expect(isLocalRunFailure(kind)).toBe(true)
  })

  it('usesPlainWordsAndNoneOfTheEngineersVocabulary', () => {
    for (const kind of ['RunnerOffline', 'RunnerRevoked', 'HarnessNotSignedIn', 'HarnessCrashed', 'HarnessUnavailable', 'HarnessLimitReached', 'HarnessFailed']) {
      expect(runFailureText(kind, tool)).not.toMatch(/runner|harness|ACP/i)
    }
  })

  it('namesTheToolGenericallyWhenTheConversationDoesNot', () => {
    expect(runFailureText('HarnessCrashed')).toMatch(/^The AI tool on your computer stopped/)
  })

  it('offersNoNextStepsForOtherFailures', () => {
    expect(runFailureActions('ModelRateLimited')).toEqual([])
    expect(isLocalRunFailure('ModelRateLimited')).toBe(false)
    expect(runFailureText('ModelRateLimited')).toMatch(/limiting requests/)
  })

  it('explainsRefusalsToStartOrPair', () => {
    expect(classifySendError(api('x', 409, { errorKind: 'AssistantLocalEnginesDisabled' }))).toMatchObject({ problem: 'localOff', text: expect.stringMatching(/switched off/) })
    expect(pairingFailureText(api('x', 409, { errorKind: 'RunnerLimitReached' }))).toMatch(/most computers allowed/)
    expect(pairingFailureText(api('x', 429, { errorKind: 'RunnerPairingRateLimited' }))).toMatch(/Wait a few minutes/)
    expect(pairingFailureText(api('Server said no', 500))).toBe('Server said no')
  })
})
