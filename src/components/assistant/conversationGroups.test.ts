import { describe, expect, it } from 'vitest'
import type { AssistantConversation } from 'pages/apis/assistantConversation'
import { formatRelativeTime, groupConversationsByDate } from './conversationGroups'

function conv(id: string, updatedDate: string, title = id): AssistantConversation {
  return { id, spaceId: 1, title, createdDate: updatedDate, updatedDate }
}

describe('groupConversationsByDate', () => {
  const now = new Date(2026, 11, 15, 14, 30, 0) // Dec 15, 2026 14:30 local

  it('groupsConversationsIntoTodayYesterdayPrevious7DaysAndOlder', () => {
    const today = new Date(2026, 11, 15, 11, 0, 0).toISOString()
    const yesterday = new Date(2026, 11, 14, 18, 0, 0).toISOString()
    const fourDaysAgo = new Date(2026, 11, 11, 9, 0, 0).toISOString()
    const twoWeeksAgo = new Date(2026, 11, 1, 9, 0, 0).toISOString()

    const groups = groupConversationsByDate([
      conv('c-today', today),
      conv('c-yest', yesterday),
      conv('c-week', fourDaysAgo),
      conv('c-old', twoWeeksAgo),
    ], now)

    expect(groups.map((g) => g.label)).toEqual(['Today', 'Yesterday', 'Previous 7 days', 'Older'])
    expect(groups[0].items.map((c) => c.id)).toEqual(['c-today'])
    expect(groups[1].items.map((c) => c.id)).toEqual(['c-yest'])
    expect(groups[2].items.map((c) => c.id)).toEqual(['c-week'])
    expect(groups[3].items.map((c) => c.id)).toEqual(['c-old'])
  })

  it('omitsEmptyGroupsAndHandlesInvalidDatesUnderOlder', () => {
    const today = new Date(2026, 11, 15, 14, 25, 0).toISOString()

    const groups = groupConversationsByDate([
      conv('c1', today),
      conv('c2', 'not-a-date'),
    ], now)

    expect(groups.map((g) => g.label)).toEqual(['Today', 'Older'])
  })
})

describe('formatRelativeTime', () => {
  const now = new Date('2026-12-15T12:00:00Z').getTime()

  it('formatsSecondsMinutesHoursDaysAndDates', () => {
    expect(formatRelativeTime('2026-12-15T11:59:35Z', now)).toBe('Just now')
    expect(formatRelativeTime('2026-12-15T11:45:00Z', now)).toBe('15m ago')
    expect(formatRelativeTime('2026-12-15T09:00:00Z', now)).toBe('3h ago')
    expect(formatRelativeTime('2026-12-12T12:00:00Z', now)).toBe('3d ago')
    expect(formatRelativeTime('2026-11-01T12:00:00Z', now)).toMatch(/Nov|11/)
  })
})
