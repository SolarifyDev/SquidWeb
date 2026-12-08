import { describe, expect, it } from 'vitest'
import { API_KEY_KIND_AI_AGENT, API_KEY_KIND_BOOTSTRAP, API_KEY_KIND_USER } from 'pages/apis/apiKey'
import { buildCreateCommand, expiryStatus, keyKindBadge, lastUsedText, maskedHint, pagerText, relativeTime, validateCreateKeyForm, type ExpiryChoice } from './apiKeyModel'

const NOW = Date.parse('2026-11-30T12:00:00Z')
const DAY_MS = 24 * 60 * 60 * 1000

describe('apiKeyModel', () => {
  it.each([
    ['API-H0G4', 'API-H0G4••••••••'],
    ['ab12', 'ab12••••••••'],
    ['', null],
    [null, null],
    [undefined, null],
  ])('maskedHint(%s) = %s', (hint, expected) => {
    expect(maskedHint(hint)).toBe(expected)
  })

  it.each([
    [{ expiresAt: new Date(NOW + 150 * DAY_MS).toISOString(), isExpired: false }, 'valid', 'Expires in 5 months'],
    [{ expiresAt: null, isExpired: false }, 'never', 'Does not expire'],
    [{ expiresAt: new Date(NOW - 120 * DAY_MS).toISOString(), isExpired: true }, 'expired', 'Expired 4 months ago'],
    [{ expiresAt: new Date(NOW - 60 * 1000).toISOString(), isExpired: false }, 'expired', 'Expired 1 minute ago'],
    [{ expiresAt: new Date(NOW + 10 * DAY_MS).toISOString(), isExpired: true }, 'expired', 'Expired'],
  ])('expiryStatus(%j) is %s: %s', (key, tone, text) => {
    expect(expiryStatus(key, NOW)).toEqual({ tone, text })
  })

  it('lastUsedText_IsRelativeOrNever', () => {
    expect(lastUsedText({ lastUsedAt: new Date(NOW - 3 * DAY_MS).toISOString() }, NOW)).toBe('3 days ago')
    expect(lastUsedText({ lastUsedAt: null }, NOW)).toBe('Never')
  })

  it.each([
    [{ expiresAt: new Date(NOW + 300 * DAY_MS).toISOString(), isExpired: false }, 'Expires in 10 mo.'],
    [{ expiresAt: new Date(NOW - 300 * DAY_MS).toISOString(), isExpired: true }, 'Expired 10 mo. ago'],
    [{ expiresAt: null, isExpired: false }, 'Does not expire'],
  ])('expiryStatus short style for narrow columns: %j → %s', (key, text) => {
    expect(expiryStatus(key, NOW, 'short').text).toBe(text)
  })

  it('relativeTime_PastAndFuture', () => {
    expect(relativeTime(new Date(NOW - 2 * DAY_MS).toISOString(), NOW)).toBe('2 days ago')
    expect(relativeTime(new Date(NOW - DAY_MS).toISOString(), NOW)).toBe('yesterday')
    expect(relativeTime('not a date', NOW)).toBe('not a date')
  })

  it.each<[ExpiryChoice, object]>([
    ['30', { purpose: 'CI', expiresInDays: 30 }],
    ['90', { purpose: 'CI', expiresInDays: 90 }],
    ['180', { purpose: 'CI', expiresInDays: 180 }],
    ['365', { purpose: 'CI', expiresInDays: 365 }],
    ['never', { purpose: 'CI' }],
  ])('buildCreateCommand for %s sends %j', (expiry, expected) => {
    expect(buildCreateCommand({ purpose: '  CI ', expiry, customDate: null })).toEqual(expected)
  })

  it.each([
    [API_KEY_KIND_AI_AGENT, { purpose: 'CI', expiresInDays: 30, kind: API_KEY_KIND_AI_AGENT }],
    [API_KEY_KIND_USER, { purpose: 'CI', expiresInDays: 30 }],
    [undefined, { purpose: 'CI', expiresInDays: 30 }],
  ])('buildCreateCommand with kind %s sends %j (a standard key leaves kind to the server default)', (kind, expected) => {
    expect(buildCreateCommand({ purpose: 'CI', expiry: '30', customDate: null, kind })).toEqual(expected)
  })

  it.each([
    [API_KEY_KIND_USER, null],
    [API_KEY_KIND_BOOTSTRAP, 'Bootstrap'],
    [API_KEY_KIND_AI_AGENT, 'AI agent'],
  ])('keyKindBadge(%s) → %s', (kind, label) => {
    expect(keyKindBadge(kind)?.label ?? null).toBe(label)
  })

  it('buildCreateCommand_Custom_SendsTheEndOfThatLocalDay', () => {
    const command = buildCreateCommand({ purpose: 'CI', expiry: 'custom', customDate: new Date(2027, 0, 15, 9, 30) })

    expect(command).toEqual({ purpose: 'CI', expiresAt: new Date(2027, 0, 15, 23, 59, 59, 999).toISOString() })
    expect(command).not.toHaveProperty('expiresInDays')
  })

  it('validateCreateKeyForm_RequiresPurposeAndAFutureCustomDate', () => {
    const now = new Date(2026, 10, 30, 12).getTime()

    expect(validateCreateKeyForm({ purpose: ' ', expiry: '180', customDate: null }, now)).toEqual({ purpose: 'Purpose is required.' })
    expect(validateCreateKeyForm({ purpose: 'CI', expiry: 'custom', customDate: null }, now)).toEqual({ customDate: 'Choose the date the key expires.' })
    expect(validateCreateKeyForm({ purpose: 'CI', expiry: 'custom', customDate: new Date(2026, 10, 29) }, now)).toEqual({ customDate: 'The expiry date must be in the future.' })
    expect(validateCreateKeyForm({ purpose: 'CI', expiry: 'custom', customDate: new Date(2026, 11, 1) }, now)).toEqual({})
    expect(validateCreateKeyForm({ purpose: 'CI', expiry: 'never', customDate: new Date(2020, 0, 1) }, now)).toEqual({})
  })

  it.each([
    [0, 30, 134, '1 - 30 of 134 API Keys'],
    [30, 30, 134, '31 - 60 of 134 API Keys'],
    [120, 14, 134, '121 - 134 of 134 API Keys'],
    [0, 0, 0, '0 API Keys'],
  ])('pagerText(skip %d, shown %d, total %d) = %s', (skip, shown, total, expected) => {
    expect(pagerText(skip, shown, total)).toBe(expected)
  })
})
