import { describe, expect, it } from 'vitest'
import type { ScopedUserRoleDto } from 'pages/apis/team'
import { changesBetween, withUnsaved, type TeamRoleChange } from './teamRoleChanges'

const role = (id: number, userRoleId: number, projectIds: number[] = [], spaceId: number | null = 1): ScopedUserRoleDto => ({ id, teamId: 5, userRoleId, userRoleName: `role ${userRoleId}`, spaceId, projectIds, environmentIds: [], projectGroupIds: [] })
const names = (changes: TeamRoleChange[]) => changes.map(({ kind, role: { id } }) => `${kind} ${id}`)

describe('the unsaved changes of the roles of a team', () => {
  it('are removals, then new roles, then limits', () => {
    expect(names(changesBetween([role(1, 2), role(2, 3), role(3, 4)], [role(2, 3), role(3, 4, [7]), role(-1, 5)]))).toEqual(['remove 1', 'give -1', 'limit 3'])
    expect(changesBetween([role(1, 2, [4, 7])], [role(1, 2, [7, 4])])).toEqual([])
  })

  it.each<[string, ScopedUserRoleDto[], TeamRoleChange[], string[]]>([
    ['a refused removal', [role(1, 2)], [{ kind: 'remove', role: role(1, 2) }], ['remove 1']],
    ['a removal somebody else made meanwhile', [], [{ kind: 'remove', role: role(1, 2) }], []],
    ['limits that were refused', [role(1, 2)], [{ kind: 'limit', role: role(1, 2, [7]) }], ['limit 1']],
    ['limits of a role that is gone', [], [{ kind: 'limit', role: role(1, 2, [7]) }], []],
    ['a refused role', [role(1, 2)], [{ kind: 'give', role: role(-1, 3) }], ['give -1']],
    ['a refused role the team already held with other limits', [role(1, 2, [4])], [{ kind: 'give', role: role(-1, 2, [7]) }], ['give -1']],
    ['a role given although the request failed', [role(9, 3)], [{ kind: 'give', role: role(-1, 3) }], []],
    ['a role given without its limits', [role(9, 3)], [{ kind: 'give', role: role(-1, 3, [7]) }], ['limit 9']],
    ['the same role in another space', [role(9, 3, [], 2)], [{ kind: 'give', role: role(-1, 3) }], ['give -1']],
  ])('after a save that stopped at %s', (_, held, unsaved, left) => {
    expect(names(changesBetween(held, withUnsaved(held, new Set([1]), unsaved)))).toEqual(left)
  })
})
