import { Alert, Button, Spin, Tag } from 'antd'
import { CloseOutlined } from '@ant-design/icons'
import { API_KEY_KIND_BOOTSTRAP, type ApiKeyItem, type ApiKeyOwnerSource } from 'pages/apis/apiKey'
import { ApiKeyExpiryPill } from './ApiKeyExpiryPill'
import { ApiKeyPager } from './ApiKeyPager'
import { absoluteTime, keyTitle, lastUsedText, maskedHint, relativeTime } from './apiKeyModel'
import { useApiKeyFlow } from './useApiKeyFlow'
import { useApiKeyPage } from './useApiKeyPage'

export const API_KEY_PAGE_SIZE = 30

interface ApiKeyListProps {
  /** My keys or one user's keys. The all-keys view is the table in Configuration → API Keys. */
  source: ApiKeyOwnerSource
  canCreate: boolean
  canDelete: boolean
  emptyText?: string
}

interface ApiKeyRowProps {
  apiKey: ApiKeyItem
  canDelete: boolean
  onDelete: (key: ApiKeyItem) => void
}

function ApiKeyRow({ apiKey, canDelete, onDelete }: ApiKeyRowProps) {
  const title = keyTitle(apiKey)
  const hint = maskedHint(apiKey.hint)

  return (
    <li className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm" data-testid={`api-key-${apiKey.id}`}>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-1 text-base font-semibold text-slate-900">
          <span className="min-w-0 truncate" title={title}>{title}</span>
          {hint ? <span className="shrink-0 whitespace-nowrap font-mono text-sm font-normal text-slate-500">({hint})</span> : null}
          {apiKey.kind === API_KEY_KIND_BOOTSTRAP ? <Tag className="ml-1 shrink-0 self-center" color="blue">Bootstrap</Tag> : null}
        </div>
        <div className="mt-1 text-sm text-slate-500">
          <span className="whitespace-nowrap">Created <abbr title={absoluteTime(apiKey.createdDate)} className="cursor-help no-underline">{relativeTime(apiKey.createdDate)}</abbr></span>
          <span className="mx-1.5 text-slate-300">·</span>
          <span className="whitespace-nowrap">Last used <abbr title={apiKey.lastUsedAt ? absoluteTime(apiKey.lastUsedAt) : undefined} className="no-underline" data-testid={`api-key-${apiKey.id}-last-used`}>{lastUsedText(apiKey)}</abbr></span>
        </div>
      </div>
      <span className="shrink-0"><ApiKeyExpiryPill apiKey={apiKey} /></span>
      {canDelete ? <Button type="text" icon={<CloseOutlined />} aria-label={`Delete ${title}`} onClick={() => onDelete(apiKey)} /> : null}
    </li>
  )
}

/** A user's keys as rows, with create/reveal/delete. Shared by My API Keys and a user's detail in Users settings. */
export function ApiKeyList({ source, canCreate, canDelete, emptyText = 'No API keys.' }: ApiKeyListProps) {
  const { items, totalCount, skip, setSkip, loading, error, reload } = useApiKeyPage(source, API_KEY_PAGE_SIZE)
  const flow = useApiKeyFlow(source, reload)

  const body = error ? (
    <Alert type="warning" showIcon message={error} />
  ) : loading && items.length === 0 ? (
    <div className="flex justify-center py-6"><Spin /></div>
  ) : items.length === 0 ? (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-500">{emptyText}</div>
  ) : (
    <ul className="m-0 list-none space-y-3 p-0">
      {items.map((item) => <ApiKeyRow key={item.id} apiKey={item} canDelete={canDelete && item.kind !== API_KEY_KIND_BOOTSTRAP} onDelete={flow.startDelete} />)}
    </ul>
  )

  return (
    <div className="space-y-4">
      {canCreate ? (
        <div className="flex justify-end">
          <Button type="primary" onClick={flow.startCreate}>New API Key</Button>
        </div>
      ) : null}

      {body}

      {totalCount > API_KEY_PAGE_SIZE ? <ApiKeyPager skip={skip} take={API_KEY_PAGE_SIZE} shown={items.length} totalCount={totalCount} onChange={setSkip} /> : null}

      {flow.dialogs}
    </div>
  )
}
