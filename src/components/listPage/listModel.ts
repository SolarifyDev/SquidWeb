// Pure helpers behind the shared list pages: client-side filter, page slice and the "1–20 of 45" range text.

export const DEFAULT_PAGE_SIZE = 30

export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase()
}

// True when any of the given fields contains the query, ignoring case and surrounding spaces.
export function matchesQuery(query: string, ...fields: Array<string | null | undefined>): boolean {
  const needle = normalizeQuery(query)
  if (!needle) return true

  return fields.some((field) => (field ?? '').toLowerCase().includes(needle))
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize))
}

export function clampPage(page: number, total: number, pageSize: number): number {
  return Math.min(Math.max(1, page), pageCount(total, pageSize))
}

export function pageSlice<T>(items: T[], page: number, pageSize: number): T[] {
  const start = (clampPage(page, items.length, pageSize) - 1) * pageSize
  return items.slice(start, start + pageSize)
}

// A form is dirty when its current values differ from what was loaded (plain JSON data only).
export function isDirty(loaded: unknown, current: unknown): boolean {
  return JSON.stringify(loaded) !== JSON.stringify(current)
}

export function rangeLabel(page: number, pageSize: number, total: number): string {
  if (total === 0) return '0 items'

  const current = clampPage(page, total, pageSize)
  const first = (current - 1) * pageSize + 1
  const last = Math.min(total, current * pageSize)
  return `${first}–${last} of ${total}`
}
