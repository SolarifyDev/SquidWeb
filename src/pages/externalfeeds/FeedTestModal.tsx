import React, { useEffect, useState } from 'react'
import { Input, Modal } from 'antd'
import { ExternalFeedDto, searchExternalFeedPackages, testExternalFeed } from 'pages/apis/externalFeed'
import { StatusChip } from 'components/listPage/ListPage'
import { apiErrorMessage } from 'utils/apiErrors'

type ConnectionCheck = { state: 'running' } | { state: 'done'; success: boolean; message: string }

type PackageSearch =
  | { state: 'idle' }
  | { state: 'running' }
  | { state: 'done'; query: string; packages: string[] }
  | { state: 'failed'; message: string }

const SEARCH_TAKE = 20

function useConnectionCheck(feed: ExternalFeedDto | null): ConnectionCheck {
  const [check, setCheck] = useState<ConnectionCheck>({ state: 'running' })

  useEffect(() => {
    if (!feed) return

    let active = true
    setCheck({ state: 'running' })

    testExternalFeed(feed.id)
      .then((result) => active && setCheck({ state: 'done', success: result.success, message: result.message || (result.success ? 'Squid reached the feed.' : 'Squid could not reach the feed. Check the URL and credentials.') }))
      .catch((error) => active && setCheck({ state: 'done', success: false, message: apiErrorMessage(error, 'The connection test could not be run.') }))

    return () => { active = false }
  }, [feed])

  return check
}

function ConnectionResult({ check }: { check: ConnectionCheck }) {
  if (check.state === 'running') {
    return <div className="flex items-center gap-2 text-[13px] text-slate-500" aria-busy="true"><span className="sq-btn-spinner" aria-hidden />Connecting to the feed…</div>
  }

  return (
    <div className="sq-feed-result space-y-1.5">
      <StatusChip tone={check.success ? 'success' : 'danger'}>{check.success ? 'Connected' : 'Connection failed'}</StatusChip>
      <p className="m-0 whitespace-pre-wrap break-words text-[13px] leading-5 text-slate-600">{check.message}</p>
    </div>
  )
}

function SearchResults({ search }: { search: PackageSearch }) {
  if (search.state === 'idle' || search.state === 'running') return null
  if (search.state === 'failed') return <p className="sq-feed-result m-0 text-[13px] text-red-700" role="alert">{search.message}</p>
  if (search.packages.length === 0) return <p className="sq-feed-result m-0 text-[13px] text-slate-500">No packages match “{search.query}”.</p>

  return (
    <div className="sq-feed-result">
      <div className="mb-1.5 text-xs text-slate-500">{search.packages.length === SEARCH_TAKE ? `First ${SEARCH_TAKE} matches` : `${search.packages.length} match${search.packages.length === 1 ? '' : 'es'}`}</div>
      <ul className="m-0 max-h-[260px] list-none overflow-auto rounded-lg border border-slate-200 p-0">
        {search.packages.map((name) => <li key={name} className="border-b border-slate-100 px-3 py-1.5 font-mono text-[12.5px] text-slate-700 last:border-b-0">{name}</li>)}
      </ul>
    </div>
  )
}

function PackageSearchForm({ feed }: { feed: ExternalFeedDto }) {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<PackageSearch>({ state: 'idle' })
  const running = search.state === 'running'

  const run = async (event: React.FormEvent) => {
    event.preventDefault()
    const term = query.trim()
    if (!term || running) return

    setSearch({ state: 'running' })
    try {
      const result = await searchExternalFeedPackages({ feedId: feed.id, query: term, take: SEARCH_TAKE })
      setSearch({ state: 'done', query: term, packages: result.packages ?? [] })
    } catch (error) {
      setSearch({ state: 'failed', message: apiErrorMessage(error, 'The search could not be run.') })
    }
  }

  return (
    <form onSubmit={run} className="space-y-3">
      <label className="block text-[13px] font-medium text-slate-700">Search for a package</label>
      <div className="flex gap-2">
        <Input aria-label="Package name" value={query} placeholder="Package name, image or chart" onChange={(event) => setQuery(event.target.value)} />
        <button type="submit" className={`sq-btn sq-btn-secondary ${running ? 'is-loading' : ''}`} aria-busy={running} disabled={!query.trim() || running}>
          {running ? <span className="sq-btn-spinner" aria-hidden /> : null}
          {running ? 'Searching…' : 'Search'}
        </button>
      </div>
      <SearchResults search={search} />
    </form>
  )
}

// Octopus "Test" page as a dialog: checks the connection right away, then lets you search the feed for a package.
export function FeedTestModal({ feed, onClose }: { feed: ExternalFeedDto | null; onClose: () => void }) {
  const check = useConnectionCheck(feed)

  return (
    <Modal open={!!feed} title={feed ? `Test “${feed.name}”` : 'Test feed'} onCancel={onClose} footer={<button type="button" className="sq-btn sq-btn-neutral" onClick={onClose}>Close</button>} destroyOnHidden centered>
      {feed ? (
        <div className="space-y-5 py-1">
          <ConnectionResult check={check} />
          <PackageSearchForm feed={feed} />
        </div>
      ) : null}
    </Modal>
  )
}
