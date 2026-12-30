import { describe, expect, it } from 'vitest'
import { approvalFailureText, formatCountdown, requesterText, riskLabel } from './approvalFormat'

describe('approvalFormat', () => {
  it('namesTheRiskWhetherTheServerSendsANumberOrAName', () => {
    expect([riskLabel(1), riskLabel(2), riskLabel(3), riskLabel('High'), riskLabel(null), riskLabel(9)]).toEqual(['Low', 'Medium', 'High', 'High', 'Unknown', 'Unknown'])
  })

  it('countsDownAndSaysExpired', () => {
    const now = Date.parse('2026-12-15T10:00:00Z')

    expect(formatCountdown('2026-12-15T10:04:05Z', now)).toBe('4m 05s left')
    expect(formatCountdown('2026-12-15T11:30:00Z', now)).toBe('1h 30m left')
    expect(formatCountdown('2026-12-15T10:00:00Z', now)).toBe('Expired')
    expect(formatCountdown('2026-12-15T09:00:00Z', now)).toBe('Expired')
    expect(formatCountdown('garbage', now)).toBe('Expired')
  })

  it('explainsEachRefusalByStatus', () => {
    expect(approvalFailureText(404, 'approve', '')).toMatch(/no longer waiting/)
    expect(approvalFailureText(409, 'reject', '')).toMatch(/already decided/)
    expect(approvalFailureText(410, 'approve', '')).toMatch(/expired/)
    expect(approvalFailureText(500, 'approve', 'Boom')).toBe('Boom')
  })

  it('saysWhoAsked_AndNothingForAPerson', () => {
    expect(requesterText({ origin: 3, label: 'Squid assistant' })).toBe('Requested by Squid assistant')
    expect(requesterText({ origin: 1, label: 'ci-agent' })).toBe('Requested by API key ci-agent')
    expect(requesterText({ origin: 2, label: 'deploy-bot' })).toBe('Requested by API key deploy-bot')
    expect(requesterText({ origin: 1, label: 'API key 2' })).toBe('Requested by API key 2')
    expect(requesterText({ origin: 2, label: 'api key for ci' })).toBe('Requested by api key for ci')
    expect(requesterText({ origin: 1, label: 'API keys bot' })).toBe('Requested by API key API keys bot')
    expect(requesterText({ origin: 0, label: null })).toBeNull()
    expect(requesterText(undefined)).toBeNull()
  })
})
