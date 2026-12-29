import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Dropdown, Modal, Select, Spin, Switch, Tag, message, type MenuProps } from 'antd'
import {
  CheckCircleFilled,
  CloseCircleFilled,
  ExclamationCircleFilled,
  TeamOutlined,
} from '@ant-design/icons'
import {
  getAuthenticationSettings,
  updateAuthenticationSettings,
  type AuthenticationSettingsDto,
} from 'pages/apis/mfa'
import { getSpaces, type SpaceDto } from 'pages/apis/space'
import { getTeamMembers, getTeams, type TeamDto } from 'pages/apis/team'
import { getUsers, type UserDto } from 'pages/apis/user'
import { mfaErrorMessage, normalizeTotpCode, useRateLimitCountdown } from 'components/mfa/mfaHelpers'
import { SelfEnrollMfaModal } from 'components/mfa/SelfEnrollMfaModal'
import { readErrorKind, readFieldErrors } from 'utils/apiErrors'
import {
  computePolicyChangeImpact,
  isInteractivePolicyUser,
  isPolicyDraftDirty,
  normalizePolicyUserIds,
  planTeamImport,
  policyDraftRequiresMasterKey,
  policyStatusSummary,
  type PolicyDraft,
  type PolicyOverrideList,
  type TeamImportPlan,
} from './mfaPolicyModel'

interface PendingTeamConflict {
  target: PolicyOverrideList
  team: TeamDto
  plan: TeamImportPlan
}

function formatUserDisplay(userId: number, usersById: ReadonlyMap<number, UserDto>): string {
  const user = usersById.get(userId)
  if (!user) return `User #${userId}`
  if (user.displayName && user.displayName.toLowerCase() !== user.userName.toLowerCase()) {
    return `${user.displayName} (@${user.userName})`
  }
  return user.displayName || user.userName || `User #${userId}`
}

function listDisplayName(list: PolicyOverrideList): string {
  return list === 'include' ? 'Always require 2FA (Include)' : 'Always exempt from 2FA (Exclude)'
}

export function AuthenticationSettings() {
  const [settings, setSettings] = useState<AuthenticationSettingsDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Directory metadata for user selectors & Team quick import (non-blocking)
  const [users, setUsers] = useState<UserDto[]>([])
  const [teams, setTeams] = useState<TeamDto[]>([])
  const [spaces, setSpaces] = useState<SpaceDto[]>([])
  const [directoryLoading, setDirectoryLoading] = useState(false)
  const [importingTarget, setImportingTarget] = useState<PolicyOverrideList | null>(null)

  // Local editable draft state
  const [draftRequireTwoFactor, setDraftRequireTwoFactor] = useState(false)
  const [draftIncludedUserIds, setDraftIncludedUserIds] = useState<number[]>([])
  const [draftExcludedUserIds, setDraftExcludedUserIds] = useState<number[]>([])

  // Team import conflict modal state (skip vs move & overwrite)
  const [pendingTeamConflict, setPendingTeamConflict] = useState<PendingTeamConflict | null>(null)

  // Confirmation modal state for atomic policy save with operator TOTP
  const [confirmModalOpen, setConfirmModalOpen] = useState(false)
  const [operatorCode, setOperatorCode] = useState('')
  const [saving, setSaving] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [modalFieldErrors, setModalFieldErrors] = useState<string[]>([])

  // Inline self-enrollment modal when the admin has not enrolled yet
  const [enrollModalOpen, setEnrollModalOpen] = useState(false)
  const [justEnrolledHint, setJustEnrolledHint] = useState(false)

  const rateLimit = useRateLimitCountdown()

  const syncDraftFromSettings = useCallback((next: AuthenticationSettingsDto) => {
    setDraftRequireTwoFactor(next.requireTwoFactor)
    setDraftIncludedUserIds(normalizePolicyUserIds(next.includedUserIds))
    setDraftExcludedUserIds(normalizePolicyUserIds(next.excludedUserIds))
  }, [])

  const loadDirectory = useCallback(async () => {
    setDirectoryLoading(true)
    try {
      const [usersResult, teamsResult, spacesResult] = await Promise.allSettled([
        getUsers(),
        getTeams(),
        getSpaces(),
      ])
      if (usersResult.status === 'fulfilled') setUsers(usersResult.value.users)
      if (teamsResult.status === 'fulfilled') setTeams(teamsResult.value.teams)
      if (spacesResult.status === 'fulfilled') setSpaces(spacesResult.value)
    } finally {
      setDirectoryLoading(false)
    }
  }, [])

  const loadSettings = useCallback(async () => {
    try {
      setLoadError(null)
      const data = await getAuthenticationSettings()
      setSettings(data)
      syncDraftFromSettings(data)
    } catch (error) {
      setLoadError(mfaErrorMessage(error, 'Failed to load authentication settings.'))
    } finally {
      setLoading(false)
    }
  }, [syncDraftFromSettings])

  useEffect(() => {
    void loadSettings()
    void loadDirectory()
  }, [loadDirectory, loadSettings])

  const usersById = useMemo(() => {
    const map = new Map<number, UserDto>()
    for (const user of users) map.set(user.id, user)
    return map
  }, [users])

  const spacesById = useMemo(() => {
    const map = new Map<number, SpaceDto>()
    for (const space of spaces) map.set(space.id, space)
    return map
  }, [spaces])

  const interactiveUsers = useMemo(
    () =>
      users
        .filter(isInteractivePolicyUser)
        .slice()
        .sort((a, b) => (a.displayName || a.userName).localeCompare(b.displayName || b.userName)),
    [users],
  )

  const buildSelectOptions = useCallback(
    (selectedIds: readonly number[]) => {
      const options = interactiveUsers.map((user) => {
        const display = formatUserDisplay(user.id, usersById)
        return {
          value: user.id,
          searchText: `${user.displayName} ${user.userName} ${user.emailAddress ?? ''} ${user.id}`.toLowerCase(),
          label: (
            <span className="inline-flex items-center gap-1.5">
              <span>{display}</span>
              {user.isDisabled ? <Tag color="default" className="!m-0 !text-[11px] !leading-4">Disabled</Tag> : null}
            </span>
          ),
        }
      })

      const optionIds = new Set(options.map((opt) => opt.value))
      for (const id of selectedIds) {
        if (optionIds.has(id)) continue
        const fallbackUser = usersById.get(id)
        const display = formatUserDisplay(id, usersById)
        options.push({
          value: id,
          searchText: `${display} ${id}`.toLowerCase(),
          label: (
            <span className="inline-flex items-center gap-1.5">
              <span>{display}</span>
              {fallbackUser?.isDisabled ? <Tag color="default" className="!m-0 !text-[11px] !leading-4">Disabled</Tag> : null}
            </span>
          ),
        })
      }

      return options
    },
    [interactiveUsers, usersById],
  )

  const includeOptions = useMemo(
    () => buildSelectOptions(draftIncludedUserIds),
    [buildSelectOptions, draftIncludedUserIds],
  )
  const excludeOptions = useMemo(
    () => buildSelectOptions(draftExcludedUserIds),
    [buildSelectOptions, draftExcludedUserIds],
  )

  const handleOverrideListChange = (target: PolicyOverrideList, nextRawIds: number[]) => {
    const nextIds = normalizePolicyUserIds(nextRawIds)
    const oppositeIds = target === 'include' ? draftExcludedUserIds : draftIncludedUserIds
    const oppositeSet = new Set(oppositeIds)
    const movedIds = nextIds.filter((id) => oppositeSet.has(id))

    if (target === 'include') {
      setDraftIncludedUserIds(nextIds)
      if (movedIds.length > 0) {
        setDraftExcludedUserIds(oppositeIds.filter((id) => !movedIds.includes(id)))
      }
    } else {
      setDraftExcludedUserIds(nextIds)
      if (movedIds.length > 0) {
        setDraftIncludedUserIds(oppositeIds.filter((id) => !movedIds.includes(id)))
      }
    }

    if (movedIds.length > 0) {
      const names = movedIds.map((id) => formatUserDisplay(id, usersById)).join(', ')
      const fromName = target === 'include' ? 'Exclude' : 'Include'
      const toName = target === 'include' ? 'Include' : 'Exclude'
      message.info(`Moved ${names} from ${fromName} to ${toName}.`)
    }
  }

  const applyTeamImport = (
    target: PolicyOverrideList,
    team: TeamDto,
    plan: TeamImportPlan,
    mode: 'skip-conflicts' | 'overwrite-conflicts',
  ) => {
    const idsToAdd =
      mode === 'overwrite-conflicts'
        ? normalizePolicyUserIds([...plan.eligibleToAdd, ...plan.conflictingIds])
        : plan.eligibleToAdd

    if (target === 'include') {
      if (idsToAdd.length > 0) {
        setDraftIncludedUserIds((prev) => normalizePolicyUserIds([...prev, ...idsToAdd]))
      }
      if (mode === 'overwrite-conflicts' && plan.conflictingIds.length > 0) {
        const conflictSet = new Set(plan.conflictingIds)
        setDraftExcludedUserIds((prev) => prev.filter((id) => !conflictSet.has(id)))
      }
    } else {
      if (idsToAdd.length > 0) {
        setDraftExcludedUserIds((prev) => normalizePolicyUserIds([...prev, ...idsToAdd]))
      }
      if (mode === 'overwrite-conflicts' && plan.conflictingIds.length > 0) {
        const conflictSet = new Set(plan.conflictingIds)
        setDraftIncludedUserIds((prev) => prev.filter((id) => !conflictSet.has(id)))
      }
    }

    const notes: string[] = []
    if (mode === 'overwrite-conflicts' && plan.conflictingIds.length > 0) {
      const fromList = target === 'include' ? 'Exclude' : 'Include'
      notes.push(`moved ${plan.conflictingIds.length} from ${fromList}`)
    } else if (mode === 'skip-conflicts' && plan.conflictingIds.length > 0) {
      notes.push(`skipped ${plan.conflictingIds.length} in opposite list`)
    }
    if (plan.skippedNonInteractiveCount > 0) {
      notes.push(`ignored ${plan.skippedNonInteractiveCount} system/service account${plan.skippedNonInteractiveCount === 1 ? '' : 's'}`)
    }

    const suffix = notes.length > 0 ? ` (${notes.join('; ')})` : ''
    if (idsToAdd.length > 0) {
      message.success(
        `Added ${idsToAdd.length} user${idsToAdd.length === 1 ? '' : 's'} from ${team.name}${suffix}.`,
      )
    } else {
      message.info(`No new users added from ${team.name}${suffix}.`)
    }
  }

  const handleSelectTeamForImport = async (target: PolicyOverrideList, team: TeamDto) => {
    setImportingTarget(target)
    try {
      let currentUsersById = usersById
      if (currentUsersById.size === 0) {
        const fetched = await getUsers()
        setUsers(fetched.users)
        currentUsersById = new Map(fetched.users.map((user) => [user.id, user]))
      }

      const { members } = await getTeamMembers(team.id)
      if (members.length === 0) {
        message.info(`Team "${team.name}" has no members.`)
        return
      }

      const plan = planTeamImport({
        target,
        members,
        usersById: currentUsersById,
        includedUserIds: draftIncludedUserIds,
        excludedUserIds: draftExcludedUserIds,
      })

      if (plan.conflictingIds.length > 0) {
        setPendingTeamConflict({ target, team, plan })
        return
      }

      applyTeamImport(target, team, plan, 'skip-conflicts')
    } catch (error) {
      message.error(mfaErrorMessage(error, `Failed to load members for team "${team.name}".`))
    } finally {
      setImportingTarget(null)
    }
  }

  const buildTeamMenu = useCallback(
    (target: PolicyOverrideList): MenuProps => ({
      items:
        teams.length > 0
          ? teams.map((team) => {
              const scopeLabel =
                team.spaceId === 0
                  ? 'System'
                  : spacesById.get(team.spaceId)?.name ?? `Space ${team.spaceId}`
              return {
                key: String(team.id),
                label: (
                  <div className="flex items-center justify-between gap-3 min-w-[200px]">
                    <span className="truncate font-medium text-[var(--sq-text-primary)]">{team.name}</span>
                    <span className="text-[11px] text-[var(--sq-text-tertiary)] flex-shrink-0">{scopeLabel}</span>
                  </div>
                ),
                onClick: () => {
                  void handleSelectTeamForImport(target, team)
                },
              }
            })
          : [
              {
                key: 'empty',
                disabled: true,
                label: directoryLoading ? 'Loading teams…' : 'No teams available',
              },
            ],
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [directoryLoading, draftExcludedUserIds, draftIncludedUserIds, spacesById, teams, usersById],
  )

  const draft: PolicyDraft = useMemo(
    () => ({
      requireTwoFactor: draftRequireTwoFactor,
      includedUserIds: draftIncludedUserIds,
      excludedUserIds: draftExcludedUserIds,
    }),
    [draftExcludedUserIds, draftIncludedUserIds, draftRequireTwoFactor],
  )

  const openConfirmModal = () => {
    setConfirmModalOpen(true)
    setOperatorCode('')
    setModalError(null)
    setModalFieldErrors([])
  }

  const closeConfirmModal = () => {
    if (saving) return
    setConfirmModalOpen(false)
    setOperatorCode('')
    setModalError(null)
    setModalFieldErrors([])
  }

  const canConfirmSave =
    confirmModalOpen &&
    operatorCode.length === 6 &&
    !saving &&
    !rateLimit.isRateLimited

  const handleConfirmSave = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!canConfirmSave) return

    setSaving(true)
    setModalError(null)
    setModalFieldErrors([])
    try {
      const updated = await updateAuthenticationSettings({
        requireTwoFactor: draft.requireTwoFactor,
        includedUserIds: draft.includedUserIds,
        excludedUserIds: draft.excludedUserIds,
        operatorVerificationCode: operatorCode,
      })
      setSettings(updated)
      syncDraftFromSettings(updated)
      setConfirmModalOpen(false)
      setOperatorCode('')
      setJustEnrolledHint(false)
      message.success('Two-factor authentication policy updated.')
    } catch (error) {
      const kind = readErrorKind(error)
      const fields = readFieldErrors(error).map((item) => item.message)
      rateLimit.applyRateLimitFromError(error)
      setModalError(mfaErrorMessage(error, 'Failed to update authentication settings.'))
      setModalFieldErrors(fields)
      if (
        kind === 'AuthenticationSettingsConcurrentChange' ||
        kind === 'MfaMasterKeyRequired' ||
        kind === 'MfaNotEnrolled'
      ) {
        void loadSettings()
      }
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] p-10 shadow-card flex items-center justify-center">
        <Spin />
      </div>
    )
  }

  if (loadError && !settings) {
    return (
      <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] p-6 shadow-card space-y-4">
        <Alert type="error" showIcon message={loadError} />
        <Button onClick={() => { setLoading(true); void loadSettings() }}>Retry</Button>
      </div>
    )
  }

  if (!settings) return null

  const statusSummary = policyStatusSummary(settings)
  const isDirty = isPolicyDraftDirty(settings, draft)
  const draftNeedsMasterKey = policyDraftRequiresMasterKey(draft)
  const blockedByCallerMfa = !settings.callerMfaEnabled
  const blockedByMasterKey = draftNeedsMasterKey && !settings.masterKeyReady
  const switchDisabled = blockedByCallerMfa || (!draftRequireTwoFactor && !settings.masterKeyReady)
  const canSave = isDirty && !blockedByCallerMfa && !blockedByMasterKey
  const impact = computePolicyChangeImpact(settings, draft)

  const coveragePct =
    settings.totalInteractiveUserCount > 0
      ? Math.round((settings.enrolledUserCount / settings.totalInteractiveUserCount) * 100)
      : 0

  return (
    <div className="space-y-5">
      <div className="rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] p-6 shadow-card">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="m-0 text-xl font-semibold text-[var(--sq-text-primary)]">Authentication</h2>
              <Tag color={statusSummary.tagColor}>{statusSummary.tagLabel}</Tag>
            </div>
            <p className="mt-1 mb-0 text-sm text-[var(--sq-text-secondary)]">
              Require time-based one-time password (TOTP) two-factor authentication globally or for specific interactive user accounts.
              Service accounts and API keys are unaffected.
            </p>
          </div>

          <Button
            className="flex-shrink-0"
            onClick={() => {
              void loadSettings()
              void loadDirectory()
            }}
          >
            Refresh
          </Button>
        </div>

        {/* Enrollment coverage & status */}
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-[var(--sq-text-tertiary)]">Policy Status</div>
            <div className="mt-1 text-base font-semibold text-[var(--sq-text-primary)]">
              {statusSummary.headline}
            </div>
            <div className="mt-1 text-xs text-[var(--sq-text-tertiary)]">
              {statusSummary.detail}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-4">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wide text-[var(--sq-text-tertiary)]">
              <span>Enrollment Coverage</span>
              <span className="tabular-nums text-[var(--sq-text-secondary)]">
                {settings.enrolledUserCount} / {settings.totalInteractiveUserCount} ({coveragePct}%)
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--sq-border-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--sq-accent)] transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, coveragePct))}%` }}
              />
            </div>
            <div className="mt-2 text-xs text-[var(--sq-text-tertiary)]">
              {settings.enrolledUserCount} of {settings.totalInteractiveUserCount} interactive users have enrolled an authenticator.
            </div>
          </div>
        </div>

        {/* Prerequisite checks */}
        <div className="mt-5 space-y-3">
          <div className="text-sm font-semibold text-[var(--sq-text-primary)]">Prerequisites</div>

          <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] divide-y divide-[var(--sq-border-hairline)]">
            <div className="flex items-start gap-3 p-4">
              {settings.masterKeyReady ? (
                <CheckCircleFilled className="mt-0.5 text-base text-emerald-600 flex-shrink-0" aria-label="Ready" />
              ) : (
                <CloseCircleFilled className="mt-0.5 text-base text-rose-500 flex-shrink-0" aria-label="Not ready" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-[var(--sq-text-primary)]">Server encryption master key</div>
                <div className="mt-0.5 text-xs text-[var(--sq-text-secondary)]">
                  {settings.masterKeyReady
                    ? 'A strong active encryption key is configured for protecting TOTP secrets at rest.'
                    : 'No strong active encryption key is configured. Check Security:VariableEncryption:MasterKey or Security:VariableEncryption:Keys with Security:VariableEncryption:ActiveKeyId on the server before enforcing 2FA globally or for included users.'}
                </div>
              </div>
            </div>

            <div className="flex items-start justify-between gap-3 p-4">
              <div className="flex items-start gap-3 min-w-0">
                {settings.callerMfaEnabled ? (
                  <CheckCircleFilled className="mt-0.5 text-base text-emerald-600 flex-shrink-0" aria-label="Enrolled" />
                ) : (
                  <CloseCircleFilled className="mt-0.5 text-base text-rose-500 flex-shrink-0" aria-label="Not enrolled" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[var(--sq-text-primary)]">Your administrator 2FA enrollment</div>
                  <div className="mt-0.5 text-xs text-[var(--sq-text-secondary)]">
                    {settings.callerMfaEnabled
                      ? 'Your account has two-factor authentication enabled. Saving policy changes requires a 6-digit code from your authenticator.'
                      : 'Enroll your own authenticator before modifying two-factor authentication policies so you are not locked out.'}
                  </div>
                </div>
              </div>

              {!settings.callerMfaEnabled ? (
                <div className="flex items-center gap-2 flex-shrink-0">
                  <Button type="primary" size="small" onClick={() => setEnrollModalOpen(true)}>
                    Set up 2FA now
                  </Button>
                  <Link to="/users/me?tab=logins" className="text-xs text-[var(--sq-accent-text)] hover:underline">
                    Personal Settings
                  </Link>
                </div>
              ) : null}
            </div>
          </div>

          {!settings.masterKeyReady ? (
            <Alert
              type="warning"
              showIcon
              message="Active encryption key required"
              description="Configure a strong active encryption key via Security:VariableEncryption:MasterKey or Security:VariableEncryption:Keys with Security:VariableEncryption:ActiveKeyId on all Squid API instances before enforcing two-factor authentication globally or adding users to the Include list."
            />
          ) : null}

          {justEnrolledHint ? (
            <Alert
              type="info"
              showIcon
              message="Your authenticator is now enabled"
              description="Wait for the next 30-second verification code in your authenticator app before saving policy changes, because a code cannot be reused in the same 30-second window."
            />
          ) : null}
        </div>

        {/* Global policy switch */}
        <div className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-4 py-4">
          <div className="min-w-0">
            <label htmlFor="require-two-factor-switch" className="block text-sm font-semibold text-[var(--sq-text-primary)]">
              Require two-factor authentication for all interactive users
            </label>
            <div className="mt-0.5 text-xs text-[var(--sq-text-secondary)]">
              {switchDisabled
                ? 'Complete the prerequisites above before enabling mandatory two-factor authentication.'
                : draftRequireTwoFactor
                  ? 'All interactive sign-ins require a verified TOTP authenticator unless listed in Exclude below.'
                  : 'Optional globally. Users in the Include list below are still required to use 2FA.'}
            </div>
          </div>

          <Switch
            id="require-two-factor-switch"
            aria-label="Require two-factor authentication for all interactive users"
            checked={draftRequireTwoFactor}
            disabled={switchDisabled}
            onChange={(checked) => setDraftRequireTwoFactor(checked)}
          />
        </div>

        {/* Per-user Include / Exclude overrides */}
        <div className="mt-6 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-sm font-semibold text-[var(--sq-text-primary)]">User Policy Overrides</div>
            <div className="text-xs text-[var(--sq-text-tertiary)]">
              Priority: Exclude (always exempt) &gt; Include (always required) &gt; Global switch
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Include list */}
            <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--sq-text-primary)]">
                      Always require 2FA (Include)
                    </span>
                    <Tag color={draftIncludedUserIds.length > 0 ? 'blue' : 'default'} className="!m-0">
                      {draftIncludedUserIds.length}
                    </Tag>
                  </div>
                  <p className="mt-1 mb-0 text-xs text-[var(--sq-text-secondary)]">
                    Even when the global switch is off, users in this list must use 2FA and cannot disable it themselves.
                  </p>
                </div>

                <Dropdown
                  menu={buildTeamMenu('include')}
                  trigger={['click']}
                  disabled={blockedByCallerMfa || importingTarget !== null}
                >
                  <Button
                    size="small"
                    icon={<TeamOutlined />}
                    loading={importingTarget === 'include'}
                    disabled={blockedByCallerMfa}
                    aria-label="Add from Team to Include list"
                  >
                    Add from Team
                  </Button>
                </Dropdown>
              </div>

              <Select<number[]>
                mode="multiple"
                allowClear
                showSearch
                optionFilterProp="searchText"
                className="w-full"
                placeholder="Select interactive users to always require 2FA…"
                aria-label="Always require 2FA users"
                data-testid="mfa-include-select"
                loading={directoryLoading && users.length === 0}
                disabled={blockedByCallerMfa}
                value={draftIncludedUserIds}
                options={includeOptions}
                onChange={(values) => handleOverrideListChange('include', values)}
                maxTagCount="responsive"
              />
            </div>

            {/* Exclude list */}
            <div className="rounded-xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--sq-text-primary)]">
                      Always exempt from 2FA (Exclude)
                    </span>
                    <Tag color={draftExcludedUserIds.length > 0 ? 'orange' : 'default'} className="!m-0">
                      {draftExcludedUserIds.length}
                    </Tag>
                  </div>
                  <p className="mt-1 mb-0 text-xs text-[var(--sq-text-secondary)]">
                    Never forced to use 2FA regardless of the global switch. These users can still enable or disable 2FA voluntarily.
                  </p>
                </div>

                <Dropdown
                  menu={buildTeamMenu('exclude')}
                  trigger={['click']}
                  disabled={blockedByCallerMfa || importingTarget !== null}
                >
                  <Button
                    size="small"
                    icon={<TeamOutlined />}
                    loading={importingTarget === 'exclude'}
                    disabled={blockedByCallerMfa}
                    aria-label="Add from Team to Exclude list"
                  >
                    Add from Team
                  </Button>
                </Dropdown>
              </div>

              <Select<number[]>
                mode="multiple"
                allowClear
                showSearch
                optionFilterProp="searchText"
                className="w-full"
                placeholder="Select interactive users to always exempt from 2FA…"
                aria-label="Always exempt from 2FA users"
                data-testid="mfa-exclude-select"
                loading={directoryLoading && users.length === 0}
                disabled={blockedByCallerMfa}
                value={draftExcludedUserIds}
                options={excludeOptions}
                onChange={(values) => handleOverrideListChange('exclude', values)}
                maxTagCount="responsive"
              />
            </div>
          </div>
        </div>

        {/* Save / Discard bar */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--sq-border-hairline)] pt-4">
          <div className="text-xs text-[var(--sq-text-secondary)]">
            {blockedByMasterKey && isDirty ? (
              <span className="text-amber-600 dark:text-amber-400 font-medium">
                Configure an active encryption master key on the server before saving a policy that enforces 2FA.
              </span>
            ) : isDirty ? (
              <span>You have unsaved changes. Saving requires a 6-digit code from your authenticator app.</span>
            ) : (
              <span>Policy changes are saved atomically with your 6-digit authenticator code.</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isDirty ? (
              <Button onClick={() => syncDraftFromSettings(settings)}>
                Discard
              </Button>
            ) : null}
            <Button
              type="primary"
              disabled={!canSave}
              onClick={openConfirmModal}
            >
              Save changes
            </Button>
          </div>
        </div>
      </div>

      {/* Team import conflict modal (Skip vs Overwrite) */}
      <Modal
        open={pendingTeamConflict !== null}
        title={
          pendingTeamConflict
            ? `Resolve conflicts when importing "${pendingTeamConflict.team.name}"`
            : 'Resolve Team Import Conflicts'
        }
        onCancel={() => setPendingTeamConflict(null)}
        footer={
          pendingTeamConflict
            ? [
                <Button key="cancel" onClick={() => setPendingTeamConflict(null)}>
                  Cancel
                </Button>,
                <Button
                  key="skip"
                  onClick={() => {
                    const current = pendingTeamConflict
                    setPendingTeamConflict(null)
                    applyTeamImport(current.target, current.team, current.plan, 'skip-conflicts')
                  }}
                >
                  {`Skip conflicts (add ${pendingTeamConflict.plan.eligibleToAdd.length})`}
                </Button>,
                <Button
                  key="overwrite"
                  type="primary"
                  onClick={() => {
                    const current = pendingTeamConflict
                    setPendingTeamConflict(null)
                    applyTeamImport(current.target, current.team, current.plan, 'overwrite-conflicts')
                  }}
                >
                  {`Move & overwrite (add ${pendingTeamConflict.plan.eligibleToAdd.length + pendingTeamConflict.plan.conflictingIds.length})`}
                </Button>,
              ]
            : null
        }
        destroyOnHidden
      >
        {pendingTeamConflict ? (
          <div className="space-y-3 pt-2" data-testid="team-import-conflict-modal">
            <Alert
              type="warning"
              showIcon
              message={`${pendingTeamConflict.plan.conflictingIds.length} member${pendingTeamConflict.plan.conflictingIds.length === 1 ? '' : 's'} already in ${listDisplayName(pendingTeamConflict.target === 'include' ? 'exclude' : 'include')}`}
              description={`A user cannot be in both lists at the same time. Choose whether to skip those members or move them into ${listDisplayName(pendingTeamConflict.target)}.`}
            />

            <div className="max-h-44 overflow-y-auto rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-3 py-2">
              <ul className="m-0 list-disc space-y-1 pl-4 text-xs text-[var(--sq-text-primary)]">
                {pendingTeamConflict.plan.conflictingIds.map((id) => (
                  <li key={id}>{formatUserDisplay(id, usersById)}</li>
                ))}
              </ul>
            </div>

            <div className="text-xs text-[var(--sq-text-secondary)]">
              {pendingTeamConflict.plan.eligibleToAdd.length > 0
                ? `${pendingTeamConflict.plan.eligibleToAdd.length} other eligible member${pendingTeamConflict.plan.eligibleToAdd.length === 1 ? '' : 's'} from this team will also be added.`
                : 'No other new members from this team are eligible to add.'}
              {pendingTeamConflict.plan.skippedNonInteractiveCount > 0
                ? ` (${pendingTeamConflict.plan.skippedNonInteractiveCount} system/service account${pendingTeamConflict.plan.skippedNonInteractiveCount === 1 ? '' : 's'} ignored.)`
                : ''}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Confirmation modal with operator TOTP */}
      <Modal
        open={confirmModalOpen}
        title={impact.enforcesNewUsers ? 'Confirm Two-Factor Policy Enforcement?' : 'Save Two-Factor Policy Changes?'}
        onCancel={closeConfirmModal}
        footer={[
          <Button key="cancel" onClick={closeConfirmModal} disabled={saving}>
            Cancel
          </Button>,
          <Button
            key="confirm"
            type="primary"
            danger={impact.enforcesNewUsers}
            loading={saving}
            disabled={!canConfirmSave}
            onClick={() => void handleConfirmSave()}
          >
            {rateLimit.isRateLimited
              ? `Try again in ${rateLimit.remainingSeconds}s`
              : impact.enforcesNewUsers
                ? 'Confirm & Apply Policy'
                : 'Confirm & Save Changes'}
          </Button>,
        ]}
        destroyOnHidden
      >
        <form onSubmit={(event) => void handleConfirmSave(event)} className="space-y-4 pt-2">
          {impact.enforcesNewUsers ? (
            <Alert
              type="warning"
              showIcon
              message="Active password-only sessions will be signed out immediately"
              description="Affected users currently signed in without two-factor authentication will be signed out on their next request and must enroll an authenticator to sign back in. Exempt users, service accounts, and API keys are unaffected."
            />
          ) : (
            <Alert
              type="info"
              showIcon
              message="Existing user authenticators will be preserved"
              description="No active sessions will be signed out by this change. Users who have already enrolled will keep their authenticators and recovery codes."
            />
          )}

          {impact.summaryLines.length > 0 ? (
            <div className="rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--sq-text-secondary)]">
              <div className="font-medium text-[var(--sq-text-primary)] mb-1">Changes to apply</div>
              <ul className="m-0 list-disc space-y-1 pl-4">
                {impact.summaryLines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div>
            <label htmlFor="admin-policy-totp" className="mb-1.5 block text-sm font-medium text-[var(--sq-text-primary)]">
              Your 6-digit authenticator code
            </label>
            <input
              id="admin-policy-totp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              autoFocus
              disabled={saving}
              value={operatorCode}
              onChange={(event) => setOperatorCode(normalizeTotpCode(event.target.value))}
              placeholder="000000"
              className="w-full h-11 rounded-[10px] border border-[var(--sq-border-control)] bg-[var(--sq-bg-surface)] px-3.5 font-mono text-[18px] tracking-[0.25em] text-center text-[var(--sq-text-primary)] placeholder:text-[var(--sq-text-quaternary)] outline-none transition-colors hover:border-[var(--sq-border-control-hover)] focus:border-[var(--sq-accent)] focus:ring-[3px] focus:ring-[var(--sq-accent-ring)]"
            />
          </div>

          {modalError ? (
            <div role="alert" className="space-y-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <div className="flex items-start gap-2">
                <ExclamationCircleFilled className="mt-0.5 flex-shrink-0 text-rose-500" />
                <span>{modalError}</span>
              </div>
              {modalFieldErrors.length > 0 ? (
                <ul className="m-0 list-disc pl-6 space-y-0.5">
                  {modalFieldErrors.map((detail) => (
                    <li key={detail}>{detail}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>

      {/* Inline self-enrollment modal for administrators who haven't enrolled yet */}
      <SelfEnrollMfaModal
        open={enrollModalOpen}
        onCancel={() => setEnrollModalOpen(false)}
        confirmLabel="Done & return to Authentication Settings"
        onCompleted={() => {
          setEnrollModalOpen(false)
          setJustEnrolledHint(true)
          void loadSettings()
        }}
      />
    </div>
  )
}
