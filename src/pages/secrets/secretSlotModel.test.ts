import { describe, expect, it } from 'vitest'
import { SecretSlotUnreachableError, type SecretSlot } from 'pages/apis/secretSlot'
import { ApiError } from 'utils/request'
import { acceptsValue, classifyFailure, formatTimeLeft, isRevealSlot, slotPhase } from './secretSlotModel'

const NOW = Date.parse('2026-12-06T10:00:00Z')

const slot = (state: unknown, expiresAt: string) => ({ id: 's1', state, expiresAt } as unknown as SecretSlot)

describe('secretSlotModel', () => {
  it.each([
    [1, '2026-12-06T10:05:00Z', 'pending'],
    [2, '2026-12-06T10:05:00Z', 'filled'],
    [3, '2026-12-06T10:05:00Z', 'consumed'],
    [3, '2026-12-06T09:00:00Z', 'consumed'],
    [1, '2026-12-06T10:00:00Z', 'expired'],
    [2, '2026-12-06T09:59:59Z', 'expired'],
    ['Filled', '2026-12-06T10:05:00Z', 'filled'],
    ['pending', 'not a date', 'expired'],
  ])('state %j expiring %s is %s', (state, expiresAt, phase) => {
    expect(slotPhase(slot(state, expiresAt), NOW)).toBe(phase)
  })

  it.each([
    ['pending', true],
    ['filled', true],
    ['consumed', false],
    ['expired', false],
  ] as const)('%s accepts a value: %s', (phase, expected) => {
    expect(acceptsValue(phase)).toBe(expected)
  })

  it.each([
    [-5000, '0s'],
    [0, '0s'],
    [9_999, '9s'],
    [249_000, '4m 09s'],
    [3_900_000, '1h 05m'],
  ])('formats %i ms left as %s', (ms, text) => {
    expect(formatTimeLeft(ms)).toBe(text)
  })

  it.each([
    [new SecretSlotUnreachableError(), 'unreachable'],
    [new ApiError('gone', 404, 404, { code: 404 }), 'notFound'],
    [new ApiError('closed', 409, 409, { code: 409, errorKind: 'SecretSlotClosed' }), 'closed'],
    [new ApiError('limit', 409, 409, { code: 409 }), 'closed'],
    [new ApiError('agent', 403, 403, { code: 403, errorKind: 'HumanOnlyOperation' }), 'humanOnly'],
    [new ApiError('too long', 400, 400, { code: 400 }), 'other'],
    [new Error('boom'), 'other'],
  ])('classifies %s as %s', (error, failure) => {
    expect(classifyFailure(error)).toBe(failure)
  })

  it.each([
    [2, true],
    ['Reveal', true],
    ['reveal', true],
    [1, false],
    ['Fill', false],
    [undefined, false],
  ])('kind %j is a reveal slot: %s', (kind, expected) => {
    expect(isRevealSlot({ id: 's1', kind } as unknown as SecretSlot)).toBe(expected)
  })
})
