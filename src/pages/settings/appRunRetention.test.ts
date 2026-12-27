import { describe, expect, it } from 'vitest'
import type { AppRunRetentionPolicy } from 'pages/apis/space'
import { chooseMode, describePolicy, isValidPolicy, mayDeleteMore } from './appRunRetention'

const byDefault: AppRunRetentionPolicy = { mode: 'Default', quantity: null }
const forever: AppRunRetentionPolicy = { mode: 'Forever', quantity: null }
const days = (quantity: number | null): AppRunRetentionPolicy => ({ mode: 'Days', quantity })
const runs = (quantity: number | null): AppRunRetentionPolicy => ({ mode: 'Runs', quantity })

describe('how long app publish records are kept', () => {
  it.each([
    [byDefault, days(7), true],
    [byDefault, days(30), false],
    [byDefault, days(90), false],
    [byDefault, runs(100), true],
    [byDefault, forever, false],
    [forever, byDefault, true],
    [forever, days(3650), true],
    [days(90), byDefault, true],
    [days(7), byDefault, false],
    [runs(10), runs(5), true],
    [runs(5), runs(10), false],
    [runs(5), days(365), true],
    [forever, forever, false],
  ])('from %o to %o may delete more: %s', (from, to, expected) => {
    expect(mayDeleteMore(from, to)).toBe(expected)
  })

  it.each([
    [byDefault, true, 'Kept for 30 days (default)'],
    [forever, true, 'Kept forever'],
    [days(1), true, 'Kept for 1 day'],
    [days(45), true, 'Kept for 45 days'],
    [runs(3), true, 'The last 3 publishes of each app are kept'],
    [runs(1), true, 'The last publish of each app is kept'],
    [runs(0), false, 'The last 0 publishes of each app are kept'],
    [days(null), false, 'Kept for … days'],
    [days(1.5), false, 'Kept for 1.5 days'],
  ])('%o is valid: %s, and reads "%s"', (policy, valid, text) => {
    expect(isValidPolicy(policy)).toBe(valid)
    expect(describePolicy(policy)).toBe(text)
  })

  it('goes back to the saved number when its way is chosen again', () => {
    expect(chooseMode('Days', days(45))).toEqual(days(45))
    expect(chooseMode('Runs', days(45))).toEqual(runs(10))
    expect(chooseMode('Forever', days(45))).toEqual(forever)
  })
})
