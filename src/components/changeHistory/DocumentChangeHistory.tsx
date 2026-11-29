import React, { useEffect, useState } from 'react'
import { Button, Spin } from 'antd'
import type { EventDto, EventsPageDto } from 'pages/apis/events'
import { formatEventMessage } from 'utils/eventMessage'
import { apiErrorCode, apiErrorMessage } from 'utils/apiErrors'
import { describeValue, fieldLabel, isDocumentEvent, readDocumentReferences } from './documentChanges'

interface DocumentChangeHistoryProps {
  /** Loads one page of this document's events, newest first; `beforeId` is the cursor of the next (older) page. */
  loadPage: (beforeId?: number) => Promise<EventsPageDto>
  emptyText?: string
}

// Reading history needs ProjectView; without it the server answers 403 and the page says so instead of failing.
function describeLoadFailure(error: unknown) {
  if (apiErrorCode(error) === 403) return 'You do not have permission to see the change history (it needs the ProjectView permission).'

  return apiErrorMessage(error, 'Failed to load the change history')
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
export default function DocumentChangeHistory({ loadPage, emptyText = 'No changes have been recorded yet.' }: DocumentChangeHistoryProps) {
  const [events, setEvents] = useState<EventDto[]>([])
  const [cursor, setCursor] = useState<number | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const applyPage = (page: EventsPageDto, append: boolean) => {
    setEvents((previous) => (append ? [...previous, ...(page.events ?? [])] : page.events ?? []))
    setCursor(page.nextCursor ?? null)
    setHasMore(Boolean(page.hasMore) && page.nextCursor != null)
  }

  useEffect(() => {
    let cancelled = false

    setLoading(true)
    setError(null)
    setEvents([])

    loadPage()
      .then((page) => {
        if (!cancelled) applyPage(page, false)
      })
      .catch((err) => {
        if (!cancelled) setError(describeLoadFailure(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [loadPage])

  const loadOlder = () => {
    if (cursor == null) return

    setLoading(true)
    loadPage(cursor)
      .then((page) => applyPage(page, true))
      .catch((err) => setError(describeLoadFailure(err)))
      .finally(() => setLoading(false))
  }

  // The server filters to this document; only its create / edit / delete events are history.
  const shown = events.filter(isDocumentEvent)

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
