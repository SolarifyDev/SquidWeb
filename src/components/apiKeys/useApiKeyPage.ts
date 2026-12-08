import { useCallback, useEffect, useRef, useState } from 'react'
import { listApiKeys, type ApiKeyFilter, type ApiKeyItem, type ApiKeySource } from 'pages/apis/apiKey'
import { apiErrorCode, apiErrorMessage, permissionDeniedMessage } from 'utils/apiErrors'

interface ApiKeyPageState {
  items: ApiKeyItem[]
  totalCount: number
  skip: number
  setSkip: (skip: number) => void
  loading: boolean
  /** Shown inline in place of the list; a 403 names the missing permission. */
  error: string | null
  reload: () => void
}

function loadFailureText(error: unknown): string {
  if (apiErrorCode(error) === 403) return permissionDeniedMessage(error)

  return apiErrorMessage(error, 'Failed to load API keys.')
}

function sourceKey(source: ApiKeySource) {
  return source.scope === 'user' ? `user:${source.userId}` : source.scope
}

/**
 * One server-side page (`skip`/`take`) of a source's keys. A new source or filter starts again at the first page, a page
 * emptied by a delete steps back one page, and only the latest request may update the state, so a slow earlier
 * answer cannot overwrite a newer one.
 */
export function useApiKeyPage(source: ApiKeySource, take: number, filter: ApiKeyFilter = {}): ApiKeyPageState {
  const [items, setItems] = useState<ApiKeyItem[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [paging, setPaging] = useState({ owner: '', skip: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const latest = useRef(0)

  // Source and filter are compared by value, so a new object with the same content does not refetch. A page position
  // belongs to the source + filter it was chosen under; under any other it reads as the first page.
  const key = sourceKey(source)
  const filterKey = JSON.stringify(filter)
  const owner = `${key}|${filterKey}`
  const skip = paging.owner === owner ? paging.skip : 0
  const setSkip = useCallback((next: number) => setPaging({ owner, skip: next }), [owner])

  useEffect(() => {
    const request = ++latest.current
    const isCurrent = () => request === latest.current

    setLoading(true)

    listApiKeys(source, { skip, take }, filter)
      .then((result) => {
        if (!isCurrent()) return
        setItems(result.items ?? [])
        setTotalCount(result.totalCount ?? 0)
        setError(null)
      })
      .catch((caught) => {
        if (!isCurrent()) return
        setItems([])
        setTotalCount(0)
        setError(loadFailureText(caught))
      })
      .finally(() => {
        if (isCurrent()) setLoading(false)
      })
  }, [key, filterKey, skip, take, version]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!loading && !error && items.length === 0 && skip > 0) setSkip(Math.max(0, skip - take))
  }, [error, items.length, loading, setSkip, skip, take])

  const reload = useCallback(() => setVersion((value) => value + 1), [])

  return { items, totalCount, skip, setSkip, loading, error, reload }
}
