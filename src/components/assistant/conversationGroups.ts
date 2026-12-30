import type { AssistantConversation } from 'pages/apis/assistantConversation'

export type ConversationGroupId = 'today' | 'yesterday' | 'previous7Days' | 'older'

export interface ConversationGroup {
  id: ConversationGroupId
  label: string
  items: AssistantConversation[]
}

const GROUP_META: ReadonlyArray<{ id: ConversationGroupId; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'previous7Days', label: 'Previous 7 days' },
  { id: 'older', label: 'Older' },
]

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Groups conversations into Today / Yesterday / Previous 7 days / Older, omitting empty groups. */
export function groupConversationsByDate(
  conversations: AssistantConversation[],
  now: Date = new Date(),
): ConversationGroup[] {
  const todayStart = startOfLocalDay(now)
  const yesterdayStart = todayStart - DAY_MS
  const sevenDaysStart = todayStart - 7 * DAY_MS

  const buckets: Record<ConversationGroupId, AssistantConversation[]> = {
    today: [],
    yesterday: [],
    previous7Days: [],
    older: [],
  }

  for (const item of conversations) {
    const parsed = new Date(item.updatedDate)
    const ts = parsed.getTime()

    if (!Number.isFinite(ts)) {
      buckets.older.push(item)
      continue
    }

    const itemDay = startOfLocalDay(parsed)

    if (itemDay >= todayStart) buckets.today.push(item)
    else if (itemDay >= yesterdayStart) buckets.yesterday.push(item)
    else if (itemDay >= sevenDaysStart) buckets.previous7Days.push(item)
    else buckets.older.push(item)
  }

  return GROUP_META
    .filter((meta) => buckets[meta.id].length > 0)
    .map((meta) => ({ id: meta.id, label: meta.label, items: buckets[meta.id] }))
}

/** Concise relative time string for conversation rows (`Just now`, `15m ago`, `3h ago`, `2d ago`, or short date). */
export function formatRelativeTime(iso: string, nowMs: number = Date.now()): string {
  const date = new Date(iso)
  const timestamp = date.getTime()

  if (!Number.isFinite(timestamp)) return ''

  const diffSeconds = Math.floor((nowMs - timestamp) / 1000)

  if (diffSeconds < 60) return 'Just now'
  if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)}m ago`
  if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)}h ago`
  if (diffSeconds < 7 * 86400) return `${Math.floor(diffSeconds / 86400)}d ago`

  const nowYear = new Date(nowMs).getFullYear()
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== nowYear ? { year: 'numeric' } : {}),
  })
}
