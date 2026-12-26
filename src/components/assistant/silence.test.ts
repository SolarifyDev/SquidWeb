import { describe, expect, it } from 'vitest'
import { SILENCE_NOTICE_AFTER_MS, silenceNotice } from './silence'

const T0 = 1_000_000

describe('silenceNotice', () => {
  it('isNothingBeforeSixtySeconds', () => {
    expect(SILENCE_NOTICE_AFTER_MS).toBe(60_000)
    expect(silenceNotice(T0 + 59_999, T0)).toBeNull()
  })

  it.each([
    [60_000, 1],
    [119_999, 1],
    [120_000, 2],
    [180_000, 3],
    [10 * 60_000 + 5_000, 10],
  ])('saysHowLongInWholeMinutes: %s ms -> %s min', (silent, minutes) => {
    expect(silenceNotice(T0 + silent, T0)).toBe(`No response from the model for ${minutes} min. It may still be working; you can keep waiting or stop.`)
  })

  it('isNothingWithoutAClockStart', () => {
    expect(silenceNotice(T0 + 999_999, null)).toBeNull()
  })

  it('isNothingWhenTheClockIsBehindTheStart', () => {
    expect(silenceNotice(T0 - 5_000, T0)).toBeNull()
  })
})
