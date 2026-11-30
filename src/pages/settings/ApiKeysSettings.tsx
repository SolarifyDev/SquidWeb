import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Alert, Button, Input, Select, Table, Tag, Tooltip } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { DeleteOutlined, SearchOutlined } from '@ant-design/icons'
import { ALL_API_KEYS, API_KEY_KIND_BOOTSTRAP, type ApiKeyFilter, type ApiKeyItem, type ApiKeyState } from 'pages/apis/apiKey'
import { getUsers, type UserDto } from 'pages/apis/user'
import { ApiKeyExpiryPill } from 'components/apiKeys/ApiKeyExpiryPill'
import { ApiKeyPager } from 'components/apiKeys/ApiKeyPager'
import { absoluteTime, keyTitle, lastUsedText, maskedHint, relativeTime } from 'components/apiKeys/apiKeyModel'
import { useApiKeyFlow } from 'components/apiKeys/useApiKeyFlow'
import { useApiKeyPage } from 'components/apiKeys/useApiKeyPage'

export const ALL_KEYS_PAGE_SIZE = 30
export const PURPOSE_SEARCH_DEBOUNCE_MS = 300
export const EXPIRING_WITHIN_DAYS = 14
// Fixed widths for the short columns; Purpose takes what is left. Below the minimum the table scrolls inside its card.
export const COLUMN_WIDTHS = { user: 220, hint: 170, created: 130, lastUsed: 130, expires: 170, actions: 56 }
export const TABLE_MIN_WIDTH = 1060

export const BOOTSTRAP_DELETE_TOOLTIP = 'Bootstrap keys are rotated from the install-script settings, not deleted here.'

const STATE_OPTIONS: Array<{ value: ApiKeyState; label: string }> = [
  { value: 'active', label: 'Active' },
  { value: 'expired', label: 'Expired' },
  { value: 'expiring', label: `Expiring within ${EXPIRING_WITHIN_DAYS} days` },
]

interface ApiKeysSettingsProps {
  spaceId: string
  /** Deleting another user's key needs UserEdit. */
  canEdit: boolean
}

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs)
    return () => window.clearTimeout(timer)
  }, [delayMs, value])

  return debounced
}

function useUserOptions(enabled: boolean) {
  const [users, setUsers] = useState<UserDto[]>([])

  useEffect(() => {
    if (!enabled || users.length > 0) return
    getUsers({ pageIndex: 1, pageSize: 1000 }).then((result) => setUsers(result.users ?? [])).catch(() => setUsers([]))
  }, [enabled, users.length])

  return useMemo(() => users.map((user) => ({ value: user.id, label: user.displayName || user.userName })), [users])
}

/** Configuration → API Keys: every user's keys (and the tentacle bootstrap keys), searchable and paged on the server. */
export function ApiKeysSettings({ spaceId, canEdit }: ApiKeysSettingsProps) {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [userId, setUserId] = useState<number | undefined>(undefined)
  const [state, setState] = useState<ApiKeyState | undefined>(undefined)
  const purpose = useDebounced(search, PURPOSE_SEARCH_DEBOUNCE_MS)
  const userOptions = useUserOptions(showAdvanced)

  const filter = useMemo<ApiKeyFilter>(() => ({
    purpose: purpose.trim() || undefined,
    userId,
    state,
    expiringWithinDays: state === 'expiring' ? EXPIRING_WITHIN_DAYS : undefined,
  }), [purpose, state, userId])

  const { items, totalCount, skip, setSkip, loading, error, reload } = useApiKeyPage(ALL_API_KEYS, ALL_KEYS_PAGE_SIZE, filter)
  const flow = useApiKeyFlow(ALL_API_KEYS, reload)

  const columns: ColumnsType<ApiKeyItem> = [
    {
      title: 'User',
      key: 'user',
      width: COLUMN_WIDTHS.user,
      render: (_, key) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          {key.kind === API_KEY_KIND_BOOTSTRAP ? (
            // A bootstrap key belongs to an internal account that the Users list does not show, so there is no page to link to.
            <span>{key.ownerDisplayName || `Users-${key.ownerUserId}`}</span>
          ) : (
            <Link to={`/${spaceId}/settings/users/Users-${key.ownerUserId}`} className="text-squid-blue hover:underline">{key.ownerDisplayName || `Users-${key.ownerUserId}`}</Link>
          )}
          {key.ownerIsServiceAccount ? <Tag className="m-0">Service account</Tag> : null}
        </span>
      ),
    },
    {
      title: 'Purpose',
      key: 'purpose',
      ellipsis: { showTitle: false },
      render: (_, key) => (
        <span className="flex min-w-0 items-center gap-2">
          <Tooltip title={keyTitle(key)} placement="topLeft">
            <span className="min-w-0 truncate" data-testid={`purpose-${key.id}`}>{keyTitle(key)}</span>
          </Tooltip>
          {key.kind === API_KEY_KIND_BOOTSTRAP ? <Tag className="m-0 shrink-0" color="blue">Bootstrap</Tag> : null}
        </span>
      ),
    },
    { title: 'Hint', key: 'hint', width: COLUMN_WIDTHS.hint, render: (_, key) => <span className="whitespace-nowrap font-mono text-slate-600">{maskedHint(key.hint) ?? '-'}</span> },
    { title: 'Created', key: 'created', width: COLUMN_WIDTHS.created, render: (_, key) => <abbr title={absoluteTime(key.createdDate)} className="cursor-help whitespace-nowrap no-underline">{relativeTime(key.createdDate)}</abbr> },
    { title: 'Last used', key: 'lastUsed', width: COLUMN_WIDTHS.lastUsed, render: (_, key) => <span title={key.lastUsedAt ? absoluteTime(key.lastUsedAt) : undefined} className={key.lastUsedAt ? 'whitespace-nowrap' : 'whitespace-nowrap text-slate-400'}>{lastUsedText(key)}</span> },
    { title: 'Expires', key: 'expires', width: COLUMN_WIDTHS.expires, render: (_, key) => <ApiKeyExpiryPill apiKey={key} /> },
    {
      title: '',
      key: 'actions',
      width: COLUMN_WIDTHS.actions,
      render: (_, key) => {
        if (!canEdit) return null
        if (key.kind === API_KEY_KIND_BOOTSTRAP) {
          return (
            <Tooltip title={BOOTSTRAP_DELETE_TOOLTIP}>
              <Button type="text" icon={<DeleteOutlined />} aria-label={`Delete ${keyTitle(key)}`} disabled />
            </Tooltip>
          )
        }
        return <Button type="text" danger icon={<DeleteOutlined />} aria-label={`Delete ${keyTitle(key)}`} onClick={() => flow.startDelete(key)} />
      },
    },
  ]

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-semibold text-slate-900">API Keys</h1>
        <Button onClick={() => navigate('/users/me?tab=api-keys')}>My API Keys</Button>
      </div>

      <div className="px-6 py-3 border-b border-slate-100 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Input
              aria-label="Search by purpose"
              placeholder="Search by purpose"
              prefix={<SearchOutlined className="text-slate-400" />}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              allowClear
              className="max-w-[320px]"
            />
            <Button type="link" className="px-0" onClick={() => setShowAdvanced((previous) => !previous)}>
              {showAdvanced ? 'Hide advanced filters' : 'Show advanced filters'}
            </Button>
          </div>
          <ApiKeyPager skip={skip} take={ALL_KEYS_PAGE_SIZE} shown={items.length} totalCount={totalCount} onChange={setSkip} />
        </div>

        {showAdvanced ? (
          <div className="flex flex-wrap items-center gap-3">
            <Select
              aria-label="User"
              placeholder="All users"
              allowClear
              showSearch
              optionFilterProp="label"
              className="min-w-[220px]"
              value={userId}
              onChange={(value) => setUserId(value ?? undefined)}
              options={userOptions}
            />
            <Select
              aria-label="State"
              placeholder="Any state"
              allowClear
              className="min-w-[220px]"
              value={state}
              onChange={(value) => setState(value ?? undefined)}
              options={STATE_OPTIONS}
            />
          </div>
        ) : null}
      </div>

      <div className="px-6 py-5">
        {error ? (
          <Alert type="warning" showIcon message={error} />
        ) : (
          <Table<ApiKeyItem> rowKey="id" size="middle" tableLayout="fixed" scroll={{ x: TABLE_MIN_WIDTH }} columns={columns} dataSource={items} loading={loading} pagination={false} locale={{ emptyText: 'No API keys match.' }} />
        )}
      </div>

      {flow.dialogs}
    </div>
  )
}
