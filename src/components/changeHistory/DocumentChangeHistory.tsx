import React, { useCallback, useEffect, useState } from 'react'
import { Button, Spin } from 'antd'
import type { EventDto, EventsPageDto } from 'pages/apis/events'
import { formatEventMessage } from 'utils/eventMessage'
import { describeValue, fieldLabel, readDocumentReferences } from './documentChanges'

interface DocumentChangeHistoryProps {
  /** Loads one page of events, newest first; `beforeId` is the cursor of the next (older) page. */
  loadPage: (beforeId?: number) => Promise<EventsPageDto>
  /** Picks this document's events out of everything loaded so far (called with all of it, newest first). */
  select: (events: EventDto[]) => EventDto[]
  /** Pages to read up front, for feeds where most events belong to other documents. */
  initialPages?: number
  emptyText?: string
}

function formatWhen(iso: string) {
  const date = new Date(iso)

  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString()
}

function ChangeList({ event }: { event: EventDto }) {
  const { changes } = readDocumentReferences(event.referencesJson)

  if (changes.length === 0) return null

  return (
    <ul className="list-none m-0 mt-2 p-0 space-y-1" aria-label="Changed fields">
      {changes.map((change) => (
        <li key={change.field} className="text-sm text-gray-700">
          <span className="font-medium">{fieldLabel(change.field)}</span>{' '}
          {change.isSecret ? (
            <span className="text-gray-500">changed (secret, value not shown)</span>
          ) : (
            <span>
              <span className="text-gray-500 line-through break-all">{describeValue(change.oldValue)}</span>
              {' → '}
              <span className="break-all">{describeValue(change.newValue)}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Who changed a document, when, and which fields — secrets only as "changed", never with a value. */
export default function DocumentChangeHistory({ loadPage, select, initialPages = 1, emptyText = 'No changes have been recorded yet.' }: DocumentChangeHistoryProps) {
  const [events, setEvents] = useState<EventDto[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const readPages = useCallback(async (count: number, from: number | undefined) => {
    const loaded: EventDto[] = []
    let next: number | null = from ?? null
    let more = true

    for (let page = 0; page < count && more; page++) {
      const result = await loadPage(next ?? undefined)

      loaded.push(...(result.events ?? []))
      next = result.nextCursor ?? null
      more = Boolean(result.hasMore) && next != null
    }

    return { loaded, next, more }
  }, [loadPage])

  useEffect(() => {
    let cancelled = false

    setLoading(true)
    setError(null)
    setEvents([])

    readPages(initialPages, undefined)
      .then(({ loaded, next, more }) => {
        if (cancelled) return
        setEvents(loaded)
        setCursor(next)
        setHasMore(more)
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Failed to load the change history')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [readPages, initialPages])

  const loadOlder = () => {
    if (cursor == null) return

    setLoading(true)
    readPages(initialPages, cursor)
      .then(({ loaded, next, more }) => {
        setEvents((previous) => [...previous, ...loaded])
        setCursor(next)
        setHasMore(more)
      })
      .catch((err) => setError(err?.message || 'Failed to load the change history'))
      .finally(() => setLoading(false))
  }

  const shown = select(events)

  return (
    <div data-testid="change-history">
      {error && <div className="text-sm text-red-600 mb-3">{error}</div>}
      {!error && shown.length === 0 && !loading && <div className="text-sm text-gray-500">{emptyText}</div>}
      <ul className="list-none m-0 p-0 divide-y divide-gray-200">
        {shown.map((event) => (
          <li key={event.id} className="py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm text-gray-900">{formatEventMessage(event)}</span>
              <span className="text-xs text-gray-500">
                <span className="font-medium text-gray-700">{event.username || 'system'}</span> · {formatWhen(event.occurred)}
              </span>
            </div>
            <ChangeList event={event} />
          </li>
        ))}
      </ul>
      {loading && <div className="py-3"><Spin size="small" /></div>}
      {hasMore && !loading && (
        <Button size="small" className="mt-3" onClick={loadOlder}>Load older history</Button>
      )}
    </div>
  )
}
