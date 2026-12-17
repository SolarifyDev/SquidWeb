import { describe, expect, it } from 'vitest'
import { retryNotice } from './retry'

const AT = 1_000_000
const retry = (reason: string, waitSeconds = 4, attempt = 2) => ({ attempt, waitSeconds, reason, at: AT })

describe('retryNotice', () => {
  it.each([
    ['rate_limited', 'The model is limiting requests.'],
    ['server_error', 'The model is busy.'],
    ['unreachable', 'The model could not be reached.'],
    ['connection_lost', 'The connection to the model was lost.'],
    ['stream_ended_early', 'The model stopped answering part way.'],
    ['request_timeout', 'The model took too long to answer.'],
    ['conflict', 'The model reported a conflict.'],
  ])('says %s in plain words with the wait and the attempt', (reason, words) => {
    expect(retryNotice(retry(reason), AT)).toBe(`${words} Retrying in 4 s (attempt 2)`)
  })

  it('saysHowManyTriesThereAreWhenTheServerSaysSo', () => {
    expect(retryNotice({ ...retry('server_error'), maxAttempts: 5 }, AT)).toBe('The model is busy. Retrying in 4 s (attempt 2 of 5)')
  })

  it('usesAGenericTextForAReasonItDoesNotKnow', () => {
    expect(retryNotice(retry('something_new'), AT)).toBe('The model did not answer. Retrying in 4 s (attempt 2)')
  })

  it('countsDownInWholeSecondsRoundedUp', () => {
    expect(retryNotice(retry('server_error', 4), AT + 1_500)).toContain('Retrying in 3 s')
    expect(retryNotice(retry('server_error', 1.2), AT)).toContain('Retrying in 2 s')
  })

  it('saysRetryingNowOnceTheWaitIsOver', () => {
    expect(retryNotice(retry('server_error', 4), AT + 4_000)).toBe('The model is busy. Retrying now (attempt 2)')
    expect(retryNotice(retry('server_error', 4), AT + 40_000)).toBe('The model is busy. Retrying now (attempt 2)')
  })

  it('isNullWithoutARetry', () => {
    expect(retryNotice(null, AT)).toBeNull()
  })
})
