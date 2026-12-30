import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, Modal, Spin, Switch, Tag, message, type MenuProps } from 'antd'
import {
  CheckCircleFilled,
  CloseCircleFilled,
  ExclamationCircleFilled,
} from '@ant-design/icons'
import {
  getAuthenticationSettings,
  updateAuthenticationSettings,
  type AuthenticationSettingsDto,
} from 'pages/apis/mfa'
import { getSpaces, type SpaceDto } from 'pages/apis/space'
import { getTeamMembers, getTeams, type TeamDto } from 'pages/apis/team'
import { getUsers, type UserDto } from 'pages/apis/user'
import { formatRetryAfterShort, mfaErrorMessage, normalizeTotpCode, useRateLimitCountdown } from 'components/mfa/mfaHelpers'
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
  sameUserIdList,
  type PolicyDraft,
  type PolicyOverrideList,
  type TeamImportPlan,
} from './mfaPolicyModel'
import { MfaUserOverridePanel } from './MfaUserOverridePanel'

interface PendingTeamConflict {
  target: PolicyOverrideList
  team: TeamDto
  plan: TeamImportPlan
}

type PendingDiscardAction = 'discard' | 'refresh'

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

  // Secondary confirmation modals
  const [pendingTeamConflict, setPendingTeamConflict] = useState<PendingTeamConflict | null>(null)
  const [pendingDiscardAction, setPendingDiscardAction] = useState<PendingDiscardAction | null>(null)

  // Confirmation modal state for atomic policy save with operator TOTP
  const [confirmModalOpen, setConfirmModalOpen] = useState(false)
  const [operatorCode, setOperatorCode] = useState('')
  const [saving, setSaving] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [modalFieldErrors, setModalFieldErrors] = useState<string[]>([])

  // Inline self-enrollment modal when the admin has not enrolled yet
  const [enrollModalOpen, setEnrollModalOpen] = useState(false)
  const [justEnrolledHint, setJustEnrolledHint] = useState(false)
  const [concurrentNotice, setConcurrentNotice] = useState<string | null>(null)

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

  const handleAddUser = (target: PolicyOverrideList, userId: number) => {
    const oppositeIds = target === 'include' ? draftExcludedUserIds : draftIncludedUserIds
    const wasInOpposite = oppositeIds.includes(userId)

    if (target === 'include') {
      setDraftIncludedUserIds((prev) => normalizePolicyUserIds([...prev, userId]))
      if (wasInOpposite) {
        setDraftExcludedUserIds((prev) => prev.filter((id) => id !== userId))
      }
    } else {
      setDraftExcludedUserIds((prev) => normalizePolicyUserIds([...prev, userId]))
      if (wasInOpposite) {
        setDraftIncludedUserIds((prev) => prev.filter((id) => id !== userId))
      }
    }

    if (wasInOpposite) {
      const fromName = target === 'include' ? 'Exclude' : 'Include'
      const toName = target === 'include' ? 'Include' : 'Exclude'
      message.info(`Moved ${formatUserDisplay(userId, usersById)} from ${fromName} to ${toName}.`)
    }
  }

  const handleRemoveUser = (target: PolicyOverrideList, userId: number) => {
    if (target === 'include') {
      setDraftIncludedUserIds((prev) => prev.filter((id) => id !== userId))
    } else {
      setDraftExcludedUserIds((prev) => prev.filter((id) => id !== userId))
    }
  }

  const handleMoveUser = (from: PolicyOverrideList, userId: number) => {
    const to: PolicyOverrideList = from === 'include' ? 'exclude' : 'include'
    handleAddUser(to, userId)
  }

  const handleClearList = (target: PolicyOverrideList) => {
    if (target === 'include') {
      setDraftIncludedUserIds([])
    } else {
      setDraftExcludedUserIds([])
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
    setConcurrentNotice(null)
  }

  const closeConfirmModal = () => {
    if (saving) return
    setConfirmModalOpen(false)
    setOperatorCode('')
    setModalError(null)
    setModalFieldErrors([])
  }

  const isDirty = settings ? isPolicyDraftDirty(settings, draft) : false

  const canConfirmSave =
    confirmModalOpen &&
    isDirty &&
    operatorCode.length === 6 &&
    !saving &&
    !rateLimit.isRateLimited

  const handleConfirmSave = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!canConfirmSave || !settings) return

    setSaving(true)
    setModalError(null)
    setModalFieldErrors([])
    try {
      const includedChanged = !sameUserIdList(settings.includedUserIds, draft.includedUserIds)
      const excludedChanged = !sameUserIdList(settings.excludedUserIds, draft.excludedUserIds)
      const updated = await updateAuthenticationSettings({
        requireTwoFactor: draft.requireTwoFactor,
        includedUserIds: includedChanged ? draft.includedUserIds : null,
        excludedUserIds: excludedChanged ? draft.excludedUserIds : null,
        expectedPolicyVersion: settings.twoFactorPolicyVersion,
        operatorVerificationCode: operatorCode,
      })
      setSettings(updated)
      syncDraftFromSettings(updated)
      setConfirmModalOpen(false)
      setOperatorCode('')
      setJustEnrolledHint(false)
      setConcurrentNotice(null)
      message.success('Two-factor authentication policy updated.')
    } catch (error) {
      const kind = readErrorKind(error)
      const fields = readFieldErrors(error).map((item) => item.message)
      const errorMsg = mfaErrorMessage(error, 'Failed to update authentication settings.')
      rateLimit.applyRateLimitFromError(error)
      if (kind === 'AuthenticationSettingsConcurrentChange') {
        setConfirmModalOpen(false)
        setOperatorCode('')
        setModalError(null)
        setModalFieldErrors([])
        setConcurrentNotice(errorMsg)
        void loadSettings()
        return
      }
      setModalError(errorMsg)
      setModalFieldErrors(fields)
      if (kind === 'MfaMasterKeyRequired' || kind === 'MfaNotEnrolled') {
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

  const handleRefreshClick = () => {
    if (isDirty) {
      setPendingDiscardAction('refresh')
      return
    }
    setConcurrentNotice(null)
    void loadSettings()
    void loadDirectory()
  }

  const handleConfirmDiscard = () => {
    const action = pendingDiscardAction
    setPendingDiscardAction(null)
    if (action === 'refresh') {
      setConcurrentNotice(null)
      void loadSettings()
      void loadDirectory()
      return
    }
    syncDraftFromSettings(settings)
  }

  return (
    <div className="mx-auto max-w-[960px] space-y-5">
      {/* Clean Page Header on Canvas — actions always visible at top */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="m-0 text-[22px] font-semibold tracking-[-0.02em] text-[var(--sq-text-primary)]">
              Authentication
            </h2>
            <Tag color={statusSummary.tagColor} className="!m-0">
              {statusSummary.tagLabel}
            </Tag>
            {isDirty ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                Unsaved changes
              </span>
            ) : null}
          </div>
          <p className="mt-1 mb-0 text-[13px] text-[var(--sq-text-secondary)]">
            Manage two-factor authentication (TOTP) for interactive users. Service accounts and API keys are unaffected.
          </p>

          {/* Compact inline metrics strip (replaces stacked stat boxes) */}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--sq-text-tertiary)]">
            <span className="inline-flex items-center gap-2">
              <span>
                Enrolled:{' '}
                <strong className="font-medium tabular-nums text-[var(--sq-text-primary)]">
                  {settings.enrolledUserCount}/{settings.totalInteractiveUserCount}
                </strong>{' '}
                <span className="tabular-nums">({coveragePct}%)</span>
              </span>
              <span className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-[var(--sq-border-subtle)]">
                <span
                  className="block h-full rounded-full bg-[var(--sq-accent)] transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, coveragePct))}%` }}
                />
              </span>
            </span>

            <span aria-hidden="true" className="text-[var(--sq-border-control)]">·</span>
            <span>{statusSummary.headline}</span>

            {settings.masterKeyReady && settings.callerMfaEnabled ? (
              <>
                <span aria-hidden="true" className="text-[var(--sq-border-control)]">·</span>
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                  <CheckCircleFilled aria-label="Ready" />
                  <span>Master key &amp; your 2FA ready</span>
                </span>
              </>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-shrink-0">
          <Button onClick={handleRefreshClick}>Refresh</Button>
          {isDirty ? (
            <Button onClick={() => setPendingDiscardAction('discard')}>Discard</Button>
          ) : null}
          <Button type="primary" disabled={!canSave} onClick={openConfirmModal}>
            Save changes
          </Button>
        </div>
      </div>

      {concurrentNotice ? (
        <Alert
          type="warning"
          showIcon
          closable
          onClose={() => setConcurrentNotice(null)}
          message="Policy updated by another administrator"
          description={concurrentNotice}
        />
      ) : null}

      {/* Prerequisite Alerts — only expanded when action is needed */}
      {!settings.masterKeyReady || !settings.callerMfaEnabled ? (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-2xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] shadow-card divide-y divide-[var(--sq-border-hairline)]">
            <div className="flex items-start gap-3 px-5 py-4">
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

            <div className="flex items-start justify-between gap-3 px-5 py-4">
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
                      ? 'Your account has two-factor authentication enabled.'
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
        </div>
      ) : null}

      {justEnrolledHint ? (
        <Alert
          type="info"
          showIcon
          message="Your authenticator is now enabled"
          description="Wait for the next 30-second verification code in your authenticator app before saving policy changes, because a code cannot be reused in the same 30-second window."
        />
      ) : null}

      {blockedByMasterKey && isDirty ? (
        <Alert
          type="warning"
          showIcon
          message="Configure an active encryption master key on the server before saving a policy that enforces 2FA."
        />
      ) : null}

      {/* Single Pure-White Policy Surface with Clean Hairline Dividers */}
      <div className="overflow-hidden rounded-2xl border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] shadow-card divide-y divide-[var(--sq-border-hairline)]">
        {/* Section 1: Global Switch */}
        <div className="flex items-center justify-between gap-6 px-6 py-5">
          <div className="min-w-0">
            <label htmlFor="require-two-factor-switch" className="block text-[15px] font-medium text-[var(--sq-text-primary)]">
              Require two-factor authentication for all interactive users
            </label>
            <div className="mt-1 text-[13px] text-[var(--sq-text-secondary)]">
              {switchDisabled
                ? 'Complete the prerequisites above before enabling mandatory two-factor authentication.'
                : draftRequireTwoFactor
                  ? 'All interactive sign-ins require an authenticator app unless exempted below.'
                  : 'Optional globally. Only users in the Include list below are required to use 2FA.'}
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

        {/* Section 2: User Policy Overrides */}
        <div className="px-6 py-5">
          <MfaUserOverridePanel
            includedUserIds={draftIncludedUserIds}
            excludedUserIds={draftExcludedUserIds}
            savedIncludedUserIds={settings.includedUserIds}
            savedExcludedUserIds={settings.excludedUserIds}
            interactiveUsers={interactiveUsers}
            usersById={usersById}
            includeTeamMenu={buildTeamMenu('include')}
            excludeTeamMenu={buildTeamMenu('exclude')}
            loadingDirectory={directoryLoading}
            importingTarget={importingTarget}
            disabled={blockedByCallerMfa}
            onAddUser={handleAddUser}
            onRemoveUser={handleRemoveUser}
            onMoveUser={handleMoveUser}
            onClearList={handleClearList}
          />
        </div>
      </div>

      {/* Discard / Refresh unsaved changes confirmation modal */}
      <Modal
        open={pendingDiscardAction !== null}
        title={
          pendingDiscardAction === 'refresh'
            ? 'Discard Unsaved Changes and Refresh?'
            : 'Discard Unsaved Changes?'
        }
        onCancel={() => setPendingDiscardAction(null)}
        footer={[
          <Button key="keep" onClick={() => setPendingDiscardAction(null)}>
            Keep editing
          </Button>,
          <Button
            key="discard"
            type="primary"
            danger
            onClick={handleConfirmDiscard}
          >
            {pendingDiscardAction === 'refresh' ? 'Discard & refresh' : 'Discard changes'}
          </Button>,
        ]}
        destroyOnHidden
      >
        <div className="space-y-3 pt-2" data-testid="discard-policy-modal">
          <Alert
            type="warning"
            showIcon
            message="Your unsaved policy edits will be lost"
            description="All modifications to the global 2FA switch and user Include/Exclude lists will be reverted to the currently saved settings."
          />

          {impact.summaryLines.length > 0 ? (
            <div className="rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--sq-text-secondary)]">
              <div className="mb-1 font-medium text-[var(--sq-text-primary)]">Changes that will be discarded</div>
              <ul className="m-0 list-disc space-y-1 pl-4">
                {impact.summaryLines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </Modal>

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
              ? `Try again in ${formatRetryAfterShort(rateLimit.remainingSeconds)}`
              : impact.enforcesNewUsers
                ? 'Confirm & Apply Policy'
                : 'Confirm & Save Changes'}
          </Button>,
        ]}
        destroyOnHidden
      >
        <form onSubmit={(event) => void handleConfirmSave(event)} className="space-y-4 pt-2">
          {impact.enforcesNewUsers ? (
            <>
              <Alert
                type="warning"
                showIcon
                message="Active password-only sessions will be signed out immediately"
                description="Affected browser sessions without two-factor authentication will be prompted to sign in again and bind 2FA on their next request. Already-running background tasks and deployments, exempt users, service accounts, and API keys are unaffected."
              />
              <div className="rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--sq-text-secondary)]">
                <div className="mb-1 font-medium text-[var(--sq-text-primary)]">Before enforcing, confirm recovery readiness</div>
                <ul className="m-0 list-disc space-y-1 pl-4">
                  <li>A second administrator also has 2FA enabled — a sole administrator who loses both their authenticator and recovery codes cannot recover via the UI.</li>
                  <li>Your recovery codes and the server encryption master key are securely backed up.</li>
                </ul>
              </div>
            </>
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
