import { giveTeamRole, limitsOf, removeTeamRole, sameLimits, updateTeamRoleScope } from 'pages/apis/team'
import type { ScopedUserRoleDto } from 'pages/apis/team'

/** One change of a team's roles that is not saved yet. */
export interface TeamRoleChange {
  kind: 'remove' | 'give' | 'limit'
  role: ScopedUserRoleDto
}

/** What turns the roles the team holds into the drafted ones, in the order it is saved. A draft the server does not know yet has an id below zero. */
export function changesBetween(held: ScopedUserRoleDto[], drafts: ScopedUserRoleDto[]): TeamRoleChange[] {
  const heldById = new Map(held.map((role) => [role.id, role]))
  const keptIds = new Set(drafts.map((role) => role.id))

  return [
    ...held.filter((role) => !keptIds.has(role.id)).map((role) => ({ kind: 'remove' as const, role })),
    ...drafts.filter((role) => role.id <= 0).map((role) => ({ kind: 'give' as const, role })),
    ...drafts.filter((role) => heldById.has(role.id) && !sameLimits(role, heldById.get(role.id)!)).map((role) => ({ kind: 'limit' as const, role })),
  ]
}

export async function saveChange(teamId: number, { kind, role }: TeamRoleChange) {
  if (kind === 'remove') await removeTeamRole(teamId, { scopedUserRoleId: role.id })
  if (kind === 'give') await giveTeamRole(teamId, role.userRoleId, role.spaceId, role)
  if (kind === 'limit') await updateTeamRoleScope(teamId, role.id, limitsOf(role))
}

/**
 * The drafts after a save that stopped halfway: what the server holds now, with the changes it did not make. A role that was given although
 * the request failed is on the server under an id the page did not know: only its limits are left to set, so it is not given twice.
 * It is found by role and space alone, because the dialog refuses the same role twice in one space.
 */
export function withUnsaved(held: ScopedUserRoleDto[], knownIds: Set<number>, unsaved: TeamRoleChange[]): ScopedUserRoleDto[] {
  return unsaved.reduce((drafts, { kind, role }) => {
    if (kind === 'remove') return drafts.filter((draft) => draft.id !== role.id)

    const target = drafts.find((draft) => (kind === 'limit' ? draft.id === role.id : draft.id > 0 && !knownIds.has(draft.id) && draft.userRoleId === role.userRoleId && draft.spaceId === role.spaceId))

    if (target) return drafts.map((draft) => (draft === target ? { ...role, id: target.id } : draft))

    return kind === 'give' ? [...drafts, role] : drafts
  }, held)
}
