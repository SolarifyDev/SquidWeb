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

export interface MfaUserOverrideListProps {
  variant: PolicyOverrideList
  title: string
  description: string
  userIds: number[]
  savedUserIds: number[]
  oppositeUserIds: number[]
  interactiveUsers: UserDto[]
  usersById: ReadonlyMap<number, UserDto>
  teamMenu: MenuProps
  loadingDirectory: boolean
  importingTeam: boolean
  disabled: boolean
  onAddUser: (userId: number) => void
  onRemoveUser: (userId: number) => void
  onMoveUser: (userId: number) => void
  onClearAll: () => void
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

export function MfaUserOverrideList({
  variant,
  title,
  description,
  userIds,
  savedUserIds,
  oppositeUserIds,
  interactiveUsers,
  usersById,
  teamMenu,
  loadingDirectory,
  importingTeam,
  disabled,
  onAddUser,
  onRemoveUser,
  onMoveUser,
  onClearAll,
}: MfaUserOverrideListProps) {
  const [filterText, setFilterText] = useState('')
  const [searchValue, setSearchValue] = useState<string>('')

  const isInclude = variant === 'include'
  const oppositeLabel = isInclude ? 'Exclude' : 'Include'
  const selectedSet = useMemo(() => new Set(userIds), [userIds])
  const savedSet = useMemo(() => new Set(savedUserIds), [savedUserIds])
  const oppositeSet = useMemo(() => new Set(oppositeUserIds), [oppositeUserIds])

  const addedCount = useMemo(() => userIds.filter((id) => !savedSet.has(id)).length, [savedSet, userIds])
  const removedCount = useMemo(() => savedUserIds.filter((id) => !selectedSet.has(id)).length, [savedUserIds, selectedSet])

  // Options for the "Add user" picker: omit users already in THIS list, badge users in the opposite list.
  const pickerOptions = useMemo(
    () =>
      interactiveUsers
        .filter((user) => !selectedSet.has(user.id))
        .map((user) => {
          const inOpposite = oppositeSet.has(user.id)
          const showHandle =
            Boolean(user.userName) &&
            user.displayName.toLowerCase() !== user.userName.toLowerCase()
          return {
            value: user.id,
            searchText: `${user.displayName} ${user.userName} ${user.emailAddress ?? ''} ${user.id}`.toLowerCase(),
            label: (
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">
                  <span className="font-medium text-[var(--sq-text-primary)]">{userPrimaryName(user, user.id)}</span>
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

  // Sort displayed rows alphabetically by display name (with unknown IDs at the end)
  const displayedUserIds = useMemo(() => {
    const query = filterText.trim().toLowerCase()
    const sorted = userIds.slice().sort((a, b) => {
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
  }, [filterText, userIds, usersById])

  const showInlineFilter = userIds.length >= 6

  return (
    <div
      data-testid={`mfa-${variant}-card`}
      className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-4 space-y-3"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div
            className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg"
            style={{
              background: isInclude ? 'var(--sq-accent-soft)' : 'var(--sq-warning-soft)',
              color: isInclude ? 'var(--sq-accent-text)' : 'var(--sq-warning)',
            }}
          >
            {isInclude ? <SafetyCertificateOutlined className="text-base" /> : <MinusCircleOutlined className="text-base" />}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-[var(--sq-text-primary)]">{title}</span>
              <Tag color={userIds.length > 0 ? (isInclude ? 'blue' : 'orange') : 'default'} className="!m-0 tabular-nums">
                {userIds.length}
              </Tag>
              {addedCount > 0 ? (
                <Tag color="green" className="!m-0 !text-[11px] tabular-nums">+{addedCount} unsaved</Tag>
              ) : null}
              {removedCount > 0 ? (
                <Tag color="red" className="!m-0 !text-[11px] tabular-nums">-{removedCount} unsaved</Tag>
              ) : null}
            </div>
            <p className="mt-0.5 mb-0 text-xs text-[var(--sq-text-secondary)]">{description}</p>
          </div>
        </div>

        {userIds.length > 0 ? (
          <Button
            type="text"
            size="small"
            danger
            disabled={disabled}
            onClick={onClearAll}
            aria-label={`Clear ${title}`}
          >
            Clear all
          </Button>
        ) : null}
      </div>

      {/* Add User + Add from Team Toolbar */}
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
              ? 'Search users by name, username, or email to require 2FA…'
              : 'Search users by name, username, or email to exempt from 2FA…'
          }
          aria-label={isInclude ? 'Add user to Include list' : 'Add user to Exclude list'}
          data-testid={`mfa-${variant}-select`}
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
            onAddUser(selectedId)
            setSearchValue('')
          }}
        />

        <Dropdown
          menu={teamMenu}
          trigger={['click']}
          disabled={disabled || importingTeam}
        >
          <Button
            icon={<TeamOutlined />}
            loading={importingTeam}
            disabled={disabled}
            className="flex-shrink-0"
            aria-label={isInclude ? 'Add from Team to Include list' : 'Add from Team to Exclude list'}
          >
            Add from Team
          </Button>
        </Dropdown>
      </div>

      {/* Member List */}
      {userIds.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--sq-border-subtle)] bg-[var(--sq-bg-surface)] px-4 py-4 text-center">
          <div className="text-xs font-medium text-[var(--sq-text-secondary)]">
            {isInclude ? 'No users pinned to mandatory 2FA' : 'No users exempted from 2FA'}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--sq-text-tertiary)]">
            Search for an interactive user above or use “Add from Team” to expand a team’s members.
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)]">
          {showInlineFilter ? (
            <div className="border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-3 py-2">
              <Input
                size="small"
                allowClear
                prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
                placeholder={`Filter ${userIds.length} listed users…`}
                value={filterText}
                onChange={(event) => setFilterText(event.target.value)}
              />
            </div>
          ) : null}

          {displayedUserIds.length === 0 ? (
            <div className="px-4 py-4 text-center text-xs text-[var(--sq-text-tertiary)]">
              No listed users match “{filterText.trim()}”.
            </div>
          ) : (
            <ul
              className="m-0 max-h-60 list-none divide-y divide-[var(--sq-border-hairline)] overflow-y-auto p-0"
              data-testid={`mfa-${variant}-list`}
            >
              {displayedUserIds.map((id) => {
                const user = usersById.get(id)
                const primary = userPrimaryName(user, id)
                const showHandle =
                  Boolean(user?.userName) &&
                  primary.toLowerCase() !== user!.userName.toLowerCase()
                const isUnsavedNew = !savedSet.has(id)

                return (
                  <li
                    key={id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-[var(--sq-bg-hover)]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-[var(--sq-text-primary)]">
                            {primary}
                          </span>
                          {showHandle ? (
                            <span className="truncate text-xs text-[var(--sq-text-tertiary)]">@{user!.userName}</span>
                          ) : null}
                          {user?.isDisabled ? (
                            <Tag color="default" className="!m-0 !text-[11px] !leading-4">Disabled</Tag>
                          ) : null}
                          {isUnsavedNew ? (
                            <Tag color="green" className="!m-0 !text-[11px] !leading-4">New</Tag>
                          ) : null}
                        </div>
                        {user?.emailAddress ? (
                          <div className="truncate text-[11px] text-[var(--sq-text-tertiary)]">
                            {user.emailAddress}
                          </div>
                        ) : !user ? (
                          <div className="text-[11px] text-[var(--sq-text-tertiary)]">
                            ID #{id} (not found in current user list)
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-shrink-0 items-center gap-1">
                      <Tooltip title={`Move to ${oppositeLabel}`}>
                        <Button
                          type="text"
                          size="small"
                          icon={<SwapOutlined />}
                          disabled={disabled}
                          onClick={() => onMoveUser(id)}
                          aria-label={`Move ${primary} to ${oppositeLabel}`}
                        >
                          <span className="hidden sm:inline text-xs">To {oppositeLabel}</span>
                        </Button>
                      </Tooltip>

                      <Tooltip title={`Remove from ${isInclude ? 'Include' : 'Exclude'}`}>
                        <Button
                          type="text"
                          size="small"
                          danger
                          icon={<CloseOutlined />}
                          disabled={disabled}
                          onClick={() => onRemoveUser(id)}
                          aria-label={`Remove ${primary} from ${isInclude ? 'Include' : 'Exclude'}`}
                        />
                      </Tooltip>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
