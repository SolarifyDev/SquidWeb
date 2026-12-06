import { Alert, Spin } from 'antd'
import { CloseOutlined, PlusOutlined } from '@ant-design/icons'
import { API_KEY_KIND_BOOTSTRAP, type ApiKeyItem, type ApiKeyOwnerSource } from 'pages/apis/apiKey'
import { ApiKeyExpiryPill } from './ApiKeyExpiryPill'
import { ApiKeyKindTag } from './ApiKeyKindTag'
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
    <li
      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-[12px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] px-4 py-3.5 transition-colors hover:border-[var(--sq-border-subtle)] hover:bg-[var(--sq-bg-hover)]"
      data-testid={`api-key-${apiKey.id}`}
    >
      <div className="min-w-[200px] flex-1">
        <div className="flex min-w-0 items-baseline gap-1.5 text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--sq-text-primary)]">
          <span className="min-w-0 truncate" title={title}>{title}</span>
          {hint ? <span className="shrink-0 whitespace-nowrap font-mono text-[12.5px] font-normal text-[var(--sq-text-tertiary)]">({hint})</span> : null}
          <ApiKeyKindTag kind={apiKey.kind} className="ml-0.5 shrink-0 self-center" />
        </div>
        <div className="mt-1 text-[12.5px] text-[var(--sq-text-tertiary)]">
          <span className="whitespace-nowrap">Created <abbr title={absoluteTime(apiKey.createdDate)} className="cursor-help no-underline">{relativeTime(apiKey.createdDate)}</abbr></span>
          <span className="mx-1.5 opacity-45">·</span>
          <span className="whitespace-nowrap">Last used <abbr title={apiKey.lastUsedAt ? absoluteTime(apiKey.lastUsedAt) : undefined} className="no-underline" data-testid={`api-key-${apiKey.id}-last-used`}>{lastUsedText(apiKey)}</abbr></span>
        </div>
      </div>
      <span className="shrink-0"><ApiKeyExpiryPill apiKey={apiKey} /></span>
      {canDelete ? (
        <button
          type="button"
          className="sq-btn sq-btn-icon"
          aria-label={`Delete ${title}`}
          onClick={() => onDelete(apiKey)}
        >
          <CloseOutlined style={{ fontSize: 12 }} />
        </button>
      ) : null}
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
    <div className="rounded-[10px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-4 py-4 text-[13px] text-[var(--sq-text-tertiary)]">{emptyText}</div>
  ) : (
    <ul className="m-0 list-none space-y-2.5 p-0">
      {items.map((item) => <ApiKeyRow key={item.id} apiKey={item} canDelete={canDelete && item.kind !== API_KEY_KIND_BOOTSTRAP} onDelete={flow.startDelete} />)}
    </ul>
  )

  return (
    <div className="space-y-4">
      {canCreate ? (
        <div className="flex justify-end">
          <button type="button" className="sq-btn sq-btn-primary" onClick={flow.startCreate}>
            <PlusOutlined className="text-[12px]" aria-hidden="true" />
            <span>New API Key</span>
          </button>
        </div>
      ) : null}

      {body}

      {totalCount > API_KEY_PAGE_SIZE ? <ApiKeyPager skip={skip} take={API_KEY_PAGE_SIZE} shown={items.length} totalCount={totalCount} onChange={setSkip} /> : null}

      {flow.dialogs}
    </div>
  )
}
