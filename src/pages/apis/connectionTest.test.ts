import { describe, expect, it } from 'vitest'
import { splitCauseAndOutput } from './connectionTest'

describe('splitCauseAndOutput', () => {
  it('putsTheFirstParagraphFirst_AndKeepsTheRestAsRawOutput', () => {
    expect(splitCauseAndOutput('The cluster rejected the token.\n\nerror: You must be logged in\nexit 1')).toEqual({ cause: 'The cluster rejected the token.', output: 'error: You must be logged in\nexit 1' })
  })

  it('prefersTheStatedCause_AndDropsItFromTheFrontOfTheOutput', () => {
    expect(splitCauseAndOutput('Token expired.\n\nUnauthorized', 'Token expired.')).toEqual({ cause: 'Token expired.', output: 'Unauthorized' })
    expect(splitCauseAndOutput('raw log only', 'The cluster did not answer.')).toEqual({ cause: 'The cluster did not answer.', output: 'raw log only' })
  })

  it('treatsADetailWithoutABlankLineAsAllCause', () => {
    expect(splitCauseAndOutput('Unreachable')).toEqual({ cause: 'Unreachable', output: '' })
    expect(splitCauseAndOutput(null)).toEqual({ cause: '', output: '' })
  })
})
