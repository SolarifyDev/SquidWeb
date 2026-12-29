import { useMemo, useState } from 'react'
import { Button, Dropdown, Input, Select, Tag, Tooltip, type MenuProps } from 'antd'
import {
  CloseOutlined,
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

function hasDelta(current: readonly number[], saved: readonly number[]): boolean {
  if (current.length !== saved.length) return true
  const savedSet = new Set(saved)
  return current.some((id) => !savedSet.has(id))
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

  const includeDirty = useMemo(
    () => hasDelta(includedUserIds, savedIncludedUserIds),
    [includedUserIds, savedIncludedUserIds],
  )
  const excludeDirty = useMemo(
    () => hasDelta(excludedUserIds, savedExcludedUserIds),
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
    <div>
      {/* Clean Underline Tabs + Quiet Priority Note */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--sq-border-hairline)]">
        <div
          role="tablist"
          aria-label="User 2FA policy override lists"
          className="flex items-center gap-6 -mb-px"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isInclude}
            onClick={() => handleTabSwitch('include')}
            className={`relative inline-flex items-center gap-2 border-0 border-b-2 bg-transparent px-0.5 pb-3 pt-1 text-[13px] font-medium transition-colors cursor-pointer ${
              isInclude
                ? 'border-[var(--sq-accent)] text-[var(--sq-text-primary)]'
                : 'border-transparent text-[var(--sq-text-tertiary)] hover:text-[var(--sq-text-primary)]'
            }`}
          >
            <span>Always require (Include)</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] leading-none tabular-nums ${
                isInclude
                  ? 'bg-[var(--sq-accent-soft)] text-[var(--sq-accent-text)] font-semibold'
                  : 'bg-[var(--sq-bg-subtle)] text-[var(--sq-text-tertiary)]'
              }`}
            >
              {includedUserIds.length}
            </span>
            {includeDirty ? (
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--sq-accent)]" title="Has unsaved changes" />
            ) : null}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={!isInclude}
            onClick={() => handleTabSwitch('exclude')}
            className={`relative inline-flex items-center gap-2 border-0 border-b-2 bg-transparent px-0.5 pb-3 pt-1 text-[13px] font-medium transition-colors cursor-pointer ${
              !isInclude
                ? 'border-[var(--sq-warning)] text-[var(--sq-text-primary)]'
                : 'border-transparent text-[var(--sq-text-tertiary)] hover:text-[var(--sq-text-primary)]'
            }`}
          >
            <span>Always exempt (Exclude)</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[11px] leading-none tabular-nums ${
                !isInclude
                  ? 'bg-[var(--sq-warning-soft)] text-[var(--sq-warning)] font-semibold'
                  : 'bg-[var(--sq-bg-subtle)] text-[var(--sq-text-tertiary)]'
              }`}
            >
              {excludedUserIds.length}
            </span>
            {excludeDirty ? (
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--sq-warning)]" title="Has unsaved changes" />
            ) : null}
          </button>
        </div>

        <span className="pb-3 text-xs text-[var(--sq-text-tertiary)]">
          Priority: Exclude &gt; Include &gt; Global
        </span>
      </div>

      {/* Single Clean Add Toolbar */}
      <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Select<number>
          showSearch
          value={null as unknown as number}
          searchValue={searchValue}
          onSearch={setSearchValue}
          optionFilterProp="searchText"
          className="w-full sm:flex-1"
          placeholder={
            isInclude
              ? 'Add user to always require 2FA…'
              : 'Add user to always exempt from 2FA…'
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

        {activeIds.length >= 8 ? (
          <Input
            allowClear
            prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
            placeholder={`Filter ${activeIds.length}…`}
            value={filterText}
            onChange={(event) => setFilterText(event.target.value)}
            className="w-full sm:w-44"
            aria-label="Filter listed users"
          />
        ) : null}
      </div>

      {/* Concise 1-line helper + Clear link */}
      <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-[var(--sq-text-tertiary)]">
        <span>
          {isInclude
            ? 'Required even when global 2FA is off. Listed users cannot disable 2FA themselves.'
            : 'Exempt even when global 2FA is on. Listed users can still enable 2FA voluntarily.'}
        </span>
        {activeIds.length > 0 ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onClearList(activeTab)}
            aria-label={isInclude ? 'Clear Include list' : 'Clear Exclude list'}
            className="flex-shrink-0 border-0 bg-transparent p-0 text-xs text-[var(--sq-text-tertiary)] hover:text-rose-600 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Clear all
          </button>
        ) : null}
      </div>

      {/* Airy, Bounded People Chip Cloud (Fixed max height keeps page height constant even with 200+ users) */}
      <div className="mt-4">
        {activeIds.length === 0 ? (
          <div className="py-8 text-center text-[13px] text-[var(--sq-text-tertiary)]">
            {isInclude
              ? 'No users added yet. Search above or import members from a team.'
              : 'No users exempted yet. Search above or import members from a team.'}
          </div>
        ) : displayedIds.length === 0 ? (
          <div className="py-8 text-center text-[13px] text-[var(--sq-text-tertiary)]">
            No listed users match “{filterText.trim()}”.
          </div>
        ) : (
          <div
            className="max-h-[240px] overflow-y-auto pr-1"
            data-testid={`mfa-${activeTab}-list`}
          >
            <div className="flex flex-wrap gap-2">
              {displayedIds.map((id) => {
                const user = usersById.get(id)
                const primary = userPrimaryName(user, id)
                const showHandle =
                  Boolean(user?.userName) &&
                  primary.toLowerCase() !== user!.userName.toLowerCase()
                const isUnsavedNew = !savedSet.has(id)

                return (
                  <div
                    key={id}
                    className="group inline-flex max-w-full items-center gap-2 rounded-full border border-[var(--sq-border-subtle)] bg-[var(--sq-bg-surface)] py-1 pl-1.5 pr-2 text-[13px] transition-colors hover:border-[var(--sq-border-control-hover)] hover:bg-[var(--sq-bg-subtle)]"
                  >
                    <span
                      className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
                      style={{
                        background: isInclude ? 'var(--sq-accent-soft)' : 'var(--sq-warning-soft)',
                        color: isInclude ? 'var(--sq-accent-text)' : 'var(--sq-warning)',
                      }}
                    >
                      {userInitial(user, id)}
                    </span>

                    <span className="truncate font-medium text-[var(--sq-text-primary)] max-w-[160px]">
                      {primary}
                    </span>

                    {showHandle ? (
                      <span className="truncate text-xs text-[var(--sq-text-tertiary)] max-w-[110px]">
                        @{user!.userName}
                      </span>
                    ) : null}

                    {user?.isDisabled ? (
                      <span className="rounded-full bg-[var(--sq-bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium leading-none text-[var(--sq-text-tertiary)]">
                        Disabled
                      </span>
                    ) : null}

                    {isUnsavedNew ? (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-emerald-500 flex-shrink-0"
                        title="Added (unsaved)"
                      />
                    ) : null}

                    <span className="ml-0.5 inline-flex items-center gap-0.5 border-l border-[var(--sq-border-hairline)] pl-1">
                      <Tooltip title={`Move to ${oppositeLabel}`}>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onMoveUser(activeTab, id)}
                          aria-label={`Move ${primary} to ${oppositeLabel}`}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full border-0 bg-transparent p-0 text-[11px] text-[var(--sq-text-quaternary)] hover:bg-[var(--sq-bg-hover)] hover:text-[var(--sq-accent-text)] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <SwapOutlined />
                        </button>
                      </Tooltip>
                      <Tooltip title={`Remove from ${isInclude ? 'Include' : 'Exclude'}`}>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => onRemoveUser(activeTab, id)}
                          aria-label={`Remove ${primary} from ${isInclude ? 'Include' : 'Exclude'}`}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full border-0 bg-transparent p-0 text-[11px] text-[var(--sq-text-quaternary)] hover:bg-[var(--sq-bg-hover)] hover:text-rose-600 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <CloseOutlined />
                        </button>
                      </Tooltip>
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {activeIds.length > 0 && filterText.trim() ? (
          <div className="mt-2 text-xs tabular-nums text-[var(--sq-text-tertiary)]">
            Showing {displayedIds.length} of {activeIds.length} users
          </div>
        ) : null}
      </div>
    </div>
  )
}
