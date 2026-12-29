import type { AuthenticationSettingsDto } from 'pages/apis/mfa'
import type { TeamMemberDto } from 'pages/apis/team'
import type { UserDto } from 'pages/apis/user'

export type PolicyOverrideList = 'include' | 'exclude'

export interface PolicyDraft {
  requireTwoFactor: boolean
  includedUserIds: number[]
  excludedUserIds: number[]
}

export interface TeamImportPlan {
  eligibleToAdd: number[]
  conflictingIds: number[]
  alreadyInTargetCount: number
  skippedNonInteractiveCount: number
  unknownCount: number
}

export interface PolicyChangeImpact {
  enforcesNewUsers: boolean
  globalChanged: boolean
  addedIncludeIds: number[]
  removedIncludeIds: number[]
  addedExcludeIds: number[]
  removedExcludeIds: number[]
  summaryLines: string[]
}

export interface PolicyStatusSummary {
  tagLabel: string
  tagColor: 'blue' | 'geekblue' | 'default'
  headline: string
  detail: string
}

export function normalizePolicyUserIds(ids: readonly number[] | null | undefined): number[] {
  if (!Array.isArray(ids)) return []
  return Array.from(
    new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0)),
  ).sort((a, b) => a - b)
}

export function sameUserIdList(left: readonly number[], right: readonly number[]): boolean {
  const a = normalizePolicyUserIds(left)
  const b = normalizePolicyUserIds(right)
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

export function isPolicyDraftDirty(
  saved: Pick<AuthenticationSettingsDto, 'requireTwoFactor' | 'includedUserIds' | 'excludedUserIds'>,
  draft: PolicyDraft,
): boolean {
  return (
    saved.requireTwoFactor !== draft.requireTwoFactor ||
    !sameUserIdList(saved.includedUserIds, draft.includedUserIds) ||
    !sameUserIdList(saved.excludedUserIds, draft.excludedUserIds)
  )
}

export function policyDraftRequiresMasterKey(draft: PolicyDraft): boolean {
  return draft.requireTwoFactor || draft.includedUserIds.length > 0
}

/** System and service accounts cannot be added to 2FA Include/Exclude lists. Disabled interactive users are allowed. */
export function isInteractivePolicyUser(user: Pick<UserDto, 'isSystem' | 'isService'>): boolean {
  return user.isSystem !== true && user.isService !== true
}

/** Evaluates effective enforcement under the canonical precedence: Exclude > Include > Global. */
export function isUserRequiredByPolicy(policy: PolicyDraft, userId: number): boolean {
  if (policy.excludedUserIds.includes(userId)) return false
  if (policy.includedUserIds.includes(userId)) return true
  return policy.requireTwoFactor
}

export function planTeamImport(params: {
  target: PolicyOverrideList
  members: readonly TeamMemberDto[]
  usersById: ReadonlyMap<number, UserDto>
  includedUserIds: readonly number[]
  excludedUserIds: readonly number[]
}): TeamImportPlan {
  const { target, members, usersById, includedUserIds, excludedUserIds } = params
  const targetSet = new Set(target === 'include' ? includedUserIds : excludedUserIds)
  const oppositeSet = new Set(target === 'include' ? excludedUserIds : includedUserIds)

  const eligibleSet = new Set<number>()
  const conflictSet = new Set<number>()
  const seenMemberIds = new Set<number>()
  let alreadyInTargetCount = 0
  let skippedNonInteractiveCount = 0
  let unknownCount = 0

  for (const member of members) {
    const id = member.userId
    if (!Number.isSafeInteger(id) || id <= 0 || seenMemberIds.has(id)) continue
    seenMemberIds.add(id)

    const user = usersById.get(id)
    if (!user) {
      unknownCount += 1
      continue
    }
    if (!isInteractivePolicyUser(user)) {
      skippedNonInteractiveCount += 1
      continue
    }
    if (targetSet.has(id)) {
      alreadyInTargetCount += 1
      continue
    }
    if (oppositeSet.has(id)) {
      conflictSet.add(id)
      continue
    }
    eligibleSet.add(id)
  }

  return {
    eligibleToAdd: Array.from(eligibleSet).sort((a, b) => a - b),
    conflictingIds: Array.from(conflictSet).sort((a, b) => a - b),
    alreadyInTargetCount,
    skippedNonInteractiveCount,
    unknownCount,
  }
}

export function computePolicyChangeImpact(
  saved: Pick<AuthenticationSettingsDto, 'requireTwoFactor' | 'includedUserIds' | 'excludedUserIds'>,
  draft: PolicyDraft,
): PolicyChangeImpact {
  const savedPolicy: PolicyDraft = {
    requireTwoFactor: saved.requireTwoFactor,
    includedUserIds: normalizePolicyUserIds(saved.includedUserIds),
    excludedUserIds: normalizePolicyUserIds(saved.excludedUserIds),
  }
  const nextPolicy: PolicyDraft = {
    requireTwoFactor: draft.requireTwoFactor,
    includedUserIds: normalizePolicyUserIds(draft.includedUserIds),
    excludedUserIds: normalizePolicyUserIds(draft.excludedUserIds),
  }

  const savedIncludeSet = new Set(savedPolicy.includedUserIds)
  const nextIncludeSet = new Set(nextPolicy.includedUserIds)
  const savedExcludeSet = new Set(savedPolicy.excludedUserIds)
  const nextExcludeSet = new Set(nextPolicy.excludedUserIds)

  const addedIncludeIds = nextPolicy.includedUserIds.filter((id) => !savedIncludeSet.has(id))
  const removedIncludeIds = savedPolicy.includedUserIds.filter((id) => !nextIncludeSet.has(id))
  const addedExcludeIds = nextPolicy.excludedUserIds.filter((id) => !savedExcludeSet.has(id))
  const removedExcludeIds = savedPolicy.excludedUserIds.filter((id) => !nextExcludeSet.has(id))
  const globalChanged = savedPolicy.requireTwoFactor !== nextPolicy.requireTwoFactor

  const newlyRequiredByInclude = addedIncludeIds.some((id) => !isUserRequiredByPolicy(savedPolicy, id))
  const newlyRequiredByUnexclude =
    nextPolicy.requireTwoFactor &&
    removedExcludeIds.some((id) => !isUserRequiredByPolicy(savedPolicy, id) && isUserRequiredByPolicy(nextPolicy, id))
  const globalTurnedOn = !savedPolicy.requireTwoFactor && nextPolicy.requireTwoFactor

  const enforcesNewUsers = globalTurnedOn || newlyRequiredByInclude || newlyRequiredByUnexclude

  const summaryLines: string[] = []
  if (globalChanged) {
    summaryLines.push(
      nextPolicy.requireTwoFactor
        ? 'Global enforcement: Off → On (all non-exempt interactive users).'
        : 'Global enforcement: On → Off (optional except for included users).',
    )
  }
  if (addedIncludeIds.length > 0 || removedIncludeIds.length > 0) {
    const parts: string[] = []
    if (addedIncludeIds.length > 0) parts.push(`+${addedIncludeIds.length} added`)
    if (removedIncludeIds.length > 0) parts.push(`-${removedIncludeIds.length} removed`)
    summaryLines.push(`Always require 2FA (Include): ${parts.join(', ')} (total ${nextPolicy.includedUserIds.length}).`)
  }
  if (addedExcludeIds.length > 0 || removedExcludeIds.length > 0) {
    const parts: string[] = []
    if (addedExcludeIds.length > 0) parts.push(`+${addedExcludeIds.length} added`)
    if (removedExcludeIds.length > 0) parts.push(`-${removedExcludeIds.length} removed`)
    summaryLines.push(`Always exempt from 2FA (Exclude): ${parts.join(', ')} (total ${nextPolicy.excludedUserIds.length}).`)
  }

  return {
    enforcesNewUsers,
    globalChanged,
    addedIncludeIds,
    removedIncludeIds,
    addedExcludeIds,
    removedExcludeIds,
    summaryLines,
  }
}

function pluralUsers(count: number): string {
  return `${count} ${count === 1 ? 'user' : 'users'}`
}

export function policyStatusSummary(
  settings: Pick<AuthenticationSettingsDto, 'requireTwoFactor' | 'twoFactorEnforcedAt' | 'includedUserIds' | 'excludedUserIds'>,
): PolicyStatusSummary {
  const includedCount = settings.includedUserIds.length
  const excludedCount = settings.excludedUserIds.length

  if (settings.requireTwoFactor) {
    if (excludedCount > 0) {
      return {
        tagLabel: '2FA Required (With Exceptions)',
        tagColor: 'blue',
        headline: `Enforced globally (${pluralUsers(excludedCount)} exempt)`,
        detail: settings.twoFactorEnforcedAt
          ? `Enforced since ${new Date(settings.twoFactorEnforcedAt).toLocaleString()}. Exempt users can still enable 2FA voluntarily.`
          : 'All interactive users must use 2FA except those in the Exclude list.',
      }
    }
    return {
      tagLabel: '2FA Required',
      tagColor: 'blue',
      headline: 'Enforced for all interactive users',
      detail: settings.twoFactorEnforcedAt
        ? `Enforced since ${new Date(settings.twoFactorEnforcedAt).toLocaleString()}`
        : 'All interactive sign-ins require a verified TOTP authenticator.',
    }
  }

  if (includedCount > 0) {
    return {
      tagLabel: '2FA Required (Selected Users)',
      tagColor: 'geekblue',
      headline: `Enforced for ${pluralUsers(includedCount)}`,
      detail:
        excludedCount > 0
          ? `${pluralUsers(includedCount)} must use 2FA; ${pluralUsers(excludedCount)} explicitly exempt. Other users can enable 2FA in Personal Settings.`
          : 'Users in the Include list must use 2FA. Other users can still enable 2FA individually in Personal Settings.',
    }
  }

  return {
    tagLabel: '2FA Optional',
    tagColor: 'default',
    headline: 'Not enforced globally',
    detail:
      excludedCount > 0
        ? `${pluralUsers(excludedCount)} explicitly exempt. Users can still enable 2FA individually in Personal Settings.`
        : 'Users can still enable 2FA individually in Personal Settings.',
  }
}
