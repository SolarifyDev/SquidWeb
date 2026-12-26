import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { DEFAULT_PAGE_SIZE, clampPage, pageSlice } from './listModel'

export interface ClientList<T> {
  query: string
  setQuery: (query: string) => void
  page: number
  setPage: (page: number) => void
  pageSize: number
  filtered: T[]
  visible: T[]
}

// Filter + paginate a list already in memory. Typing a filter returns to page 1; a shrinking list never leaves you on an empty page.
export function useClientList<T>(items: T[], matches: (item: T, query: string) => boolean, pageSize = DEFAULT_PAGE_SIZE): ClientList<T> {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)

  // A typed letter shows at once; the list follows.
  const appliedQuery = useDeferredValue(query)
  const filtered = useMemo(() => items.filter((item) => matches(item, appliedQuery)), [items, appliedQuery]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setPage(1), [query])

  const current = clampPage(page, filtered.length, pageSize)
  const visible = useMemo(() => pageSlice(filtered, current, pageSize), [filtered, current, pageSize])

  return { query, setQuery, page: current, setPage, pageSize, filtered, visible }
}
