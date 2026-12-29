import { describe, expect, it } from 'vitest'
import {
  computePolicyChangeImpact,
  isInteractivePolicyUser,
  isPolicyDraftDirty,
  isUserRequiredByPolicy,
  planTeamImport,
  policyDraftRequiresMasterKey,
  policyStatusSummary,
} from './mfaPolicyModel'
import type { UserDto } from 'pages/apis/user'

const USERS: UserDto[] = [
  { id: 1, userName: 'admin', displayName: 'Admin', isSystem: false, isService: false, isDisabled: false },
  { id: 2, userName: 'alice', displayName: 'Alice', isSystem: false, isService: false, isDisabled: false },
  { id: 3, userName: 'bob', displayName: 'Bob', isSystem: false, isService: false, isDisabled: true },
  { id: 4, userName: 'deploy-bot', displayName: 'Deploy Bot', isSystem: false, isService: true, isDisabled: false },
  { id: 5, userName: 'system', displayName: 'System', isSystem: true, isService: false, isDisabled: false },
]
const USERS_BY_ID = new Map(USERS.map((u) => [u.id, u]))

describe('mfaPolicyModel', () => {
  it('enforces precedence Exclude > Include > Global across all 6 combinations', () => {
    expect(isUserRequiredByPolicy({ requireTwoFactor: false, includedUserIds: [], excludedUserIds: [] }, 2)).toBe(false)
    expect(isUserRequiredByPolicy({ requireTwoFactor: false, includedUserIds: [2], excludedUserIds: [] }, 2)).toBe(true)
    expect(isUserRequiredByPolicy({ requireTwoFactor: false, includedUserIds: [], excludedUserIds: [2] }, 2)).toBe(false)
    expect(isUserRequiredByPolicy({ requireTwoFactor: true, includedUserIds: [], excludedUserIds: [] }, 2)).toBe(true)
    expect(isUserRequiredByPolicy({ requireTwoFactor: true, includedUserIds: [2], excludedUserIds: [] }, 2)).toBe(true)
    expect(isUserRequiredByPolicy({ requireTwoFactor: true, includedUserIds: [2], excludedUserIds: [2] }, 2)).toBe(false)
  })

  it('filters out system and service accounts while keeping disabled interactive users', () => {
    expect(isInteractivePolicyUser(USERS[1])).toBe(true)
    expect(isInteractivePolicyUser(USERS[2])).toBe(true) // disabled interactive user is allowed
    expect(isInteractivePolicyUser(USERS[3])).toBe(false) // service account
    expect(isInteractivePolicyUser(USERS[4])).toBe(false) // system account
  })

  it('detects master key requirement when global is ON or includedUserIds is non-empty', () => {
    expect(policyDraftRequiresMasterKey({ requireTwoFactor: false, includedUserIds: [], excludedUserIds: [] })).toBe(false)
    expect(policyDraftRequiresMasterKey({ requireTwoFactor: false, includedUserIds: [], excludedUserIds: [2] })).toBe(false)
    expect(policyDraftRequiresMasterKey({ requireTwoFactor: false, includedUserIds: [2], excludedUserIds: [] })).toBe(true)
    expect(policyDraftRequiresMasterKey({ requireTwoFactor: true, includedUserIds: [], excludedUserIds: [2] })).toBe(true)
  })

  it('compares draft dirtiness ignoring ID order and duplicates', () => {
    const saved = { requireTwoFactor: false, includedUserIds: [2, 5], excludedUserIds: [9] }
    expect(isPolicyDraftDirty(saved, { requireTwoFactor: false, includedUserIds: [5, 2, 2], excludedUserIds: [9] })).toBe(false)
    expect(isPolicyDraftDirty(saved, { requireTwoFactor: true, includedUserIds: [2, 5], excludedUserIds: [9] })).toBe(true)
    expect(isPolicyDraftDirty(saved, { requireTwoFactor: false, includedUserIds: [2], excludedUserIds: [9] })).toBe(true)
    expect(isPolicyDraftDirty(saved, { requireTwoFactor: false, includedUserIds: [2, 5], excludedUserIds: [] })).toBe(true)
  })

  it('plans team import with conflict detection and non-interactive filtering', () => {
    const plan = planTeamImport({
      target: 'include',
      members: [
        { teamId: 10, userId: 1 }, // already in include
        { teamId: 10, userId: 2 }, // currently in exclude -> conflict
        { teamId: 10, userId: 3 }, // disabled interactive -> eligible
        { teamId: 10, userId: 4 }, // service -> skipped
        { teamId: 10, userId: 5 }, // system -> skipped
        { teamId: 10, userId: 3 }, // duplicate member entry -> deduped
      ],
      usersById: USERS_BY_ID,
      includedUserIds: [1],
      excludedUserIds: [2],
    })

    expect(plan).toEqual({
      eligibleToAdd: [3],
      conflictingIds: [2],
      alreadyInTargetCount: 1,
      skippedNonInteractiveCount: 2,
      unknownCount: 0,
    })
  })

  it('accurately detects whether a policy diff will sign out password-only sessions', () => {
    // Adding an included user when global is OFF enforces new users
    expect(
      computePolicyChangeImpact(
        { requireTwoFactor: false, includedUserIds: [], excludedUserIds: [] },
        { requireTwoFactor: false, includedUserIds: [2], excludedUserIds: [] },
      ).enforcesNewUsers,
    ).toBe(true)

    // Removing a user from Exclude while global is ON enforces that user
    expect(
      computePolicyChangeImpact(
        { requireTwoFactor: true, includedUserIds: [], excludedUserIds: [2] },
        { requireTwoFactor: true, includedUserIds: [], excludedUserIds: [] },
      ).enforcesNewUsers,
    ).toBe(true)

    // Adding a user to Exclude while global is ON relaxes enforcement (no sign-out)
    expect(
      computePolicyChangeImpact(
        { requireTwoFactor: true, includedUserIds: [], excludedUserIds: [] },
        { requireTwoFactor: true, includedUserIds: [], excludedUserIds: [2] },
      ).enforcesNewUsers,
    ).toBe(false)

    // Turning global OFF does not sign anyone out
    expect(
      computePolicyChangeImpact(
        { requireTwoFactor: true, includedUserIds: [], excludedUserIds: [] },
        { requireTwoFactor: false, includedUserIds: [], excludedUserIds: [] },
      ).enforcesNewUsers,
    ).toBe(false)
  })

  it('returns distinct status summaries for all 4 policy modes', () => {
    expect(policyStatusSummary({ requireTwoFactor: false, twoFactorEnforcedAt: null, includedUserIds: [], excludedUserIds: [] }).tagLabel).toBe('2FA Optional')
    expect(policyStatusSummary({ requireTwoFactor: false, twoFactorEnforcedAt: null, includedUserIds: [2, 3], excludedUserIds: [] }).tagLabel).toBe('2FA Required (Selected Users)')
    expect(policyStatusSummary({ requireTwoFactor: true, twoFactorEnforcedAt: null, includedUserIds: [], excludedUserIds: [] }).tagLabel).toBe('2FA Required')
    expect(policyStatusSummary({ requireTwoFactor: true, twoFactorEnforcedAt: null, includedUserIds: [], excludedUserIds: [9] }).tagLabel).toBe('2FA Required (With Exceptions)')
  })
})
