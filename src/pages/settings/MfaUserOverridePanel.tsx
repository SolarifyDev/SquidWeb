import { useMemo, useState } from 'react'
import { Button, Dropdown, Input, Select, Tag, Tooltip, type MenuProps } from 'antd'
import {
  CloseOutlined,
  MinusCircleOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SwapOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import type { UserDto } from 'pages/apis/user'
import type { PolicyOverrideList } from './mfaPolicyModel'

export interface MfaUserOverridePanelProps {
  includedUserIds: number[]
  excludedUserIds: number[]
  savedIncludedUserIds: number[]
  savedExcludedUserIds: number[]
  interactiveUsers: UserDto[]
  usersById: ReadonlyMap<number, UserDto>
  includeTeamMenu: MenuProps
  excludeTeamMenu: MenuProps
  loadingDirectory: boolean
  importingTarget: PolicyOverrideList | null
  disabled: boolean
  onAddUser: (target: PolicyOverrideList, userId: number) => void
  onRemoveUser: (target: PolicyOverrideList, userId: number) => void
  onMoveUser: (from: PolicyOverrideList, userId: number) => void
  onClearList: (target: PolicyOverrideList) => void
}

function userInitial(user: UserDto | undefined, userId: number): string {
  const source = (user?.displayName || user?.userName || '').trim()
  if (source) return source.charAt(0).toUpperCase()
  return String(userId).charAt(0) || '#'
}

function userPrimaryName(user: UserDto | undefined, userId: number): string {
  if (!user) return `User #${userId}`
  return user.displayName || user.userName || `User #${userId}`
}

function countDelta(current: readonly number[], saved: readonly number[]) {
  const currentSet = new Set(current)
  const savedSet = new Set(saved)
  let added = 0
  let removed = 0
  for (const id of current) if (!savedSet.has(id)) added += 1
  for (const id of saved) if (!currentSet.has(id)) removed += 1
  return { added, removed }
}

export function MfaUserOverridePanel({
  includedUserIds,
  excludedUserIds,
  savedIncludedUserIds,
  savedExcludedUserIds,
  interactiveUsers,
  usersById,
  includeTeamMenu,
  excludeTeamMenu,
  loadingDirectory,
  importingTarget,
  disabled,
  onAddUser,
  onRemoveUser,
  onMoveUser,
  onClearList,
}: MfaUserOverridePanelProps) {
  const [activeTab, setActiveTab] = useState<PolicyOverrideList>(() =>
    includedUserIds.length === 0 && excludedUserIds.length > 0 ? 'exclude' : 'include',
  )
  const [filterText, setFilterText] = useState('')
  const [searchValue, setSearchValue] = useState('')

  const isInclude = activeTab === 'include'
  const activeIds = isInclude ? includedUserIds : excludedUserIds
  const savedActiveIds = isInclude ? savedIncludedUserIds : savedExcludedUserIds
  const oppositeIds = isInclude ? excludedUserIds : includedUserIds
  const oppositeLabel = isInclude ? 'Exclude' : 'Include'
  const activeTeamMenu = isInclude ? includeTeamMenu : excludeTeamMenu

  const includeDelta = useMemo(
    () => countDelta(includedUserIds, savedIncludedUserIds),
    [includedUserIds, savedIncludedUserIds],
  )
  const excludeDelta = useMemo(
    () => countDelta(excludedUserIds, savedExcludedUserIds),
    [excludedUserIds, savedExcludedUserIds],
  )

  const selectedSet = useMemo(() => new Set(activeIds), [activeIds])
  const savedSet = useMemo(() => new Set(savedActiveIds), [savedActiveIds])
  const oppositeSet = useMemo(() => new Set(oppositeIds), [oppositeIds])

  const pickerOptions = useMemo(
    () =>
      interactiveUsers
        .filter((user) => !selectedSet.has(user.id))
        .map((user) => {
          const inOpposite = oppositeSet.has(user.id)
          const primary = userPrimaryName(user, user.id)
          const showHandle = Boolean(user.userName) && primary.toLowerCase() !== user.userName.toLowerCase()
          return {
            value: user.id,
            searchText: `${user.displayName} ${user.userName} ${user.emailAddress ?? ''} ${user.id}`.toLowerCase(),
            label: (
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">
                  <span className="font-medium text-[var(--sq-text-primary)]">{primary}</span>
                  {showHandle ? (
                    <span className="ml-1.5 text-xs text-[var(--sq-text-tertiary)]">@{user.userName}</span>
                  ) : null}
                </span>
                <span className="flex items-center gap-1 flex-shrink-0">
                  {user.isDisabled ? (
                    <Tag color="default" className="!m-0 !text-[11px] !leading-4">Disabled</Tag>
                  ) : null}
                  {inOpposite ? (
                    <Tag color={isInclude ? 'orange' : 'blue'} className="!m-0 !text-[11px] !leading-4">
                      In {oppositeLabel}
                    </Tag>
                  ) : null}
                </span>
              </div>
            ),
          }
        }),
    [interactiveUsers, isInclude, oppositeLabel, oppositeSet, selectedSet],
  )

  const displayedIds = useMemo(() => {
    const query = filterText.trim().toLowerCase()
    const sorted = activeIds.slice().sort((a, b) => {
      const ua = usersById.get(a)
      const ub = usersById.get(b)
      if (!ua && !ub) return a - b
      if (!ua) return 1
      if (!ub) return -1
      return userPrimaryName(ua, a).localeCompare(userPrimaryName(ub, b))
    })
    if (!query) return sorted
    return sorted.filter((id) => {
      const user = usersById.get(id)
      const hay = user
        ? `${user.displayName} ${user.userName} ${user.emailAddress ?? ''} ${id}`.toLowerCase()
        : `user #${id}`
      return hay.includes(query)
    })
  }, [activeIds, filterText, usersById])

  const handleTabSwitch = (next: PolicyOverrideList) => {
    setActiveTab(next)
    setFilterText('')
    setSearchValue('')
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)]">
      {/* Unified Header with Segmented Tabs + Priority Pill */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-4 py-2.5">
        <div
          role="tablist"
          aria-label="User 2FA policy override lists"
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isInclude}
            onClick={() => handleTabSwitch('include')}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer border-0 ${
              isInclude
                ? 'bg-[var(--sq-accent-soft)] text-[var(--sq-accent-text)] shadow-xs'
                : 'bg-transparent text-[var(--sq-text-secondary)] hover:text-[var(--sq-text-primary)] hover:bg-[var(--sq-bg-hover)]'
            }`}
          >
            <SafetyCertificateOutlined />
            <span>Always require (Include)</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] leading-none tabular-nums ${
                isInclude
                  ? 'bg-[var(--sq-accent)] text-white'
                  : 'bg-[var(--sq-bg-subtle)] text-[var(--sq-text-secondary)]'
              }`}
            >
              {includedUserIds.length}
            </span>
            {includeDelta.added > 0 || includeDelta.removed > 0 ? (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="Has unsaved changes" />
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={!isInclude}
            onClick={() => handleTabSwitch('exclude')}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer border-0 ${
              !isInclude
                ? 'bg-[var(--sq-warning-soft)] text-[var(--sq-warning)] shadow-xs'
                : 'bg-transparent text-[var(--sq-text-secondary)] hover:text-[var(--sq-text-primary)] hover:bg-[var(--sq-bg-hover)]'
            }`}
          >
            <MinusCircleOutlined />
            <span>Always exempt (Exclude)</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] leading-none tabular-nums ${
                !isInclude
                  ? 'bg-[var(--sq-warning)] text-white'
                  : 'bg-[var(--sq-bg-subtle)] text-[var(--sq-text-secondary)]'
              }`}
            >
              {excludedUserIds.length}
            </span>
            {excludeDelta.added > 0 || excludeDelta.removed > 0 ? (
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" title="Has unsaved changes" />
            ) : null}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[var(--sq-text-tertiary)]">
          <span>Priority:</span>
          <span
            className="rounded px-1.5 py-0.5"
            style={{ background: 'var(--sq-warning-soft)', color: 'var(--sq-warning)' }}
          >
            Exclude
          </span>
          <span>&gt;</span>
          <span
            className="rounded px-1.5 py-0.5"
            style={{ background: 'var(--sq-accent-soft)', color: 'var(--sq-accent-text)' }}
          >
            Include
          </span>
          <span>&gt;</span>
          <span className="rounded bg-[var(--sq-bg-surface)] px-1.5 py-0.5 text-[var(--sq-text-secondary)]">
            Global
          </span>
        </div>
      </div>

      {/* Active Tab Helper + Action Toolbar */}
      <div className="border-b border-[var(--sq-border-hairline)] px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-xs text-[var(--sq-text-secondary)]">
            {isInclude
              ? 'Users here must use 2FA even when the global switch is off and cannot disable it themselves.'
              : 'Users here are never forced to use 2FA even when the global switch is on. They can still opt in voluntarily.'}
          </p>

          {activeIds.length > 0 ? (
            <Button
              type="text"
              size="small"
              danger
              disabled={disabled}
              onClick={() => onClearList(activeTab)}
              aria-label={isInclude ? 'Clear Include list' : 'Clear Exclude list'}
            >
              Clear all
            </Button>
          ) : null}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select<number>
            showSearch
            value={null as unknown as number}
            searchValue={searchValue}
            onSearch={setSearchValue}
            optionFilterProp="searchText"
            className="w-full sm:flex-1"
            placeholder={
              isInclude
                ? 'Search users by name, username, or email to add…'
                : 'Search users by name, username, or email to exempt…'
            }
            aria-label={isInclude ? 'Add user to Include list' : 'Add user to Exclude list'}
            data-testid={`mfa-${activeTab}-select`}
            loading={loadingDirectory && interactiveUsers.length === 0}
            disabled={disabled}
            options={pickerOptions}
            notFoundContent={
              loadingDirectory
                ? 'Loading users…'
                : interactiveUsers.length === 0
                  ? 'No interactive users available'
                  : 'No matching users to add'
            }
            onSelect={(selectedId) => {
              onAddUser(activeTab, selectedId)
              setSearchValue('')
            }}
          />

          <Dropdown
            menu={activeTeamMenu}
            trigger={['click']}
            disabled={disabled || importingTarget !== null}
          >
            <Button
              icon={<TeamOutlined />}
              loading={importingTarget === activeTab}
              disabled={disabled}
              className="flex-shrink-0"
              aria-label={isInclude ? 'Add from Team to Include list' : 'Add from Team to Exclude list'}
            >
              Add from Team
            </Button>
          </Dropdown>

          {activeIds.length >= 6 ? (
            <Input
              allowClear
              prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
              placeholder={`Filter ${activeIds.length} users…`}
              value={filterText}
              onChange={(event) => setFilterText(event.target.value)}
              className="w-full sm:w-48"
              aria-label="Filter listed users"
            />
          ) : null}
        </div>
      </div>

      {/* Bounded Multi-Column User Grid (Fixed max height prevents page bloat with many users) */}
      {activeIds.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <div className="text-xs font-medium text-[var(--sq-text-secondary)]">
            {isInclude ? 'No users pinned to mandatory 2FA' : 'No users exempted from 2FA'}
          </div>
          <div className="mt-1 text-[11px] text-[var(--sq-text-tertiary)]">
            Search for an interactive user above or click “Add from Team” to expand team members into this list.
          </div>
        </div>
      ) : displayedIds.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-[var(--sq-text-tertiary)]">
          No listed users match “{filterText.trim()}”.
        </div>
      ) : (
        <div className="max-h-[212px] overflow-y-auto p-3" data-testid={`mfa-${activeTab}-list`}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {displayedIds.map((id) => {
              const user = usersById.get(id)
              const primary = userPrimaryName(user, id)
              const handle = user?.userName ? `@${user.userName}` : `ID #${id}`
              const isUnsavedNew = !savedSet.has(id)

              return (
                <div
                  key={id}
                  className="group flex items-center justify-between gap-2 rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-2.5 py-2 transition-colors hover:border-[var(--sq-border-subtle)] hover:bg-[var(--sq-bg-hover)]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <div
                      className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                      style={{
                        background: isInclude ? 'var(--sq-accent-soft)' : 'var(--sq-warning-soft)',
                        color: isInclude ? 'var(--sq-accent-text)' : 'var(--sq-warning)',
                      }}
                    >
                      {userInitial(user, id)}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-medium text-[var(--sq-text-primary)]">
                          {primary}
                        </span>
                        {user?.isDisabled ? (
                          <Tag color="default" className="!m-0 !px-1 !text-[10px] !leading-4 flex-shrink-0">Disabled</Tag>
                        ) : null}
                        {isUnsavedNew ? (
                          <Tag color="green" className="!m-0 !px-1 !text-[10px] !leading-4 flex-shrink-0">New</Tag>
                        ) : null}
                      </div>
                      <div className="truncate text-[11px] text-[var(--sq-text-tertiary)]">
                        {handle}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-shrink-0 items-center gap-0.5 opacity-65 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                    <Tooltip title={`Move to ${oppositeLabel}`}>
                      <Button
                        type="text"
                        size="small"
                        icon={<SwapOutlined />}
                        disabled={disabled}
                        onClick={() => onMoveUser(activeTab, id)}
                        className="!text-[var(--sq-text-secondary)] hover:!text-[var(--sq-accent-text)]"
                        aria-label={`Move ${primary} to ${oppositeLabel}`}
                      />
                    </Tooltip>
                    <Tooltip title={`Remove from ${isInclude ? 'Include' : 'Exclude'}`}>
                      <Button
                        type="text"
                        size="small"
                        icon={<CloseOutlined />}
                        disabled={disabled}
                        onClick={() => onRemoveUser(activeTab, id)}
                        className="!text-[var(--sq-text-tertiary)] hover:!text-rose-600"
                        aria-label={`Remove ${primary} from ${isInclude ? 'Include' : 'Exclude'}`}
                      />
                    </Tooltip>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Compact Footer Summary */}
      {activeIds.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-4 py-2 text-[11px] text-[var(--sq-text-tertiary)]">
          <span className="tabular-nums">
            {filterText.trim()
              ? `Showing ${displayedIds.length} of ${activeIds.length} users`
              : `${activeIds.length} ${activeIds.length === 1 ? 'user' : 'users'} in ${isInclude ? 'Include' : 'Exclude'}`}
          </span>
          <span>
            {oppositeIds.length} in {oppositeLabel}
          </span>
        </div>
      ) : null}
    </div>
  )
}
