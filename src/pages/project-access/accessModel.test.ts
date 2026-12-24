import { describe, expect, it } from 'vitest'
import type { AccessSource, MyProjectPermissions, ProjectAccessChange } from 'pages/apis/projectAccess'
import { abilitiesOf, decidesOf, describeChange, effectOf, sourceOf, summaryOf, whereIn } from './accessModel'

const names = new Map([[5, 'Test'], [6, 'Production']])
const role = (over: Partial<AccessSource> = {}): AccessSource => ({ id: 1, userRoleId: 9, userRoleName: 'Project Viewer', teamId: null, teamName: null, namesTheProject: true, allEnvironments: true, environmentIds: [], permissions: ['ProjectView'], ...over })
const change = (over: Partial<ProjectAccessChange> = {}): ProjectAccessChange => ({ userId: 1, name: 'Amy', isService: false, seesItNow: true, wouldSeeIt: true, lostRoles: [], gainedRoles: [], lostAsMember: [], gainedAsMember: [], ...over })
const mine = (permission: string, allEnvironments: boolean): MyProjectPermissions => ({ projectId: 7, permissions: [{ permission, allEnvironments, environmentIds: allEnvironments ? [] : [5] }], asMember: ['ProjectAccessEdit'] })

describe('who gets into a project', () => {
  it.each([
    [undefined, 'no'],
    [null, 'no'],
    [mine('ProjectEdit', true), 'no'],
    [mine('ProjectAccessEdit', false), 'somewhere'],
    [mine('ProjectAccessEdit', true), 'everywhere'],
  ] as const)('isDecidedOnlyByARoleForIt_%#', (held, expected) => {
    expect(decidesOf(held)).toBe(expected)
  })

  it('namesTheEnvironments_AlsoOnesItCannotRead', () => {
    expect(whereIn({ allEnvironments: true, environmentIds: [] }, names)).toBe('all environments')
    expect(whereIn({ allEnvironments: false, environmentIds: [6, 8] }, names)).toBe('Production and environment 8 only')
  })

  it.each([
    [{}, 'given to them'],
    [{ teamName: 'Ops' }, 'through Ops'],
    [{ teamName: 'Ops', namesTheProject: false }, 'through Ops, on the space or a group'],
  ])('saysWhereARoleComesFrom_%#', (over, expected) => {
    expect(sourceOf(role(over))).toBe(expected)
  })

  it('addsUpWhatSeveralRolesAllow', () => {
    const person = { roles: [role(), role({ id: 2, allEnvironments: false, environmentIds: [5], permissions: ['ProjectView', 'DeploymentCreate'] }), role({ id: 3, allEnvironments: false, environmentIds: [6, 5], permissions: ['DeploymentCreate'] })], asMember: [] }

    expect(abilitiesOf(person)).toEqual([{ label: 'See it', limits: { allEnvironments: true, environmentIds: [] } }, { label: 'Deploy', limits: { allEnvironments: false, environmentIds: [5, 6] } }])
    expect(summaryOf(person, names)).toBe('See it in all environments · Deploy in Test and Production only')
  })

  it('membershipAddsTheOtherEnvironments', () => {
    const person = { roles: [role({ allEnvironments: false, environmentIds: [5] })], asMember: ['ProjectView'] }

    expect(abilitiesOf(person)).toEqual([{ label: 'See it', limits: { allEnvironments: true, environmentIds: [] } }])
    expect(summaryOf(person, names)).toBe('See it, in all environments')
    expect(summaryOf({ roles: [], asMember: ['ProjectView'] }, names)).toBe('See it, as a member of the space')
  })

  it('aSystemAdministrator_MayDoEverything', () => {
    expect(abilitiesOf({ roles: [role({ permissions: ['AdministerSystem'] })], asMember: [] })).toHaveLength(7)
  })

  it.each([
    [false, true, 'gains'],
    [true, false, 'loses'],
    [true, true, 'changes'],
  ] as const)('saysWhetherSomebodyGainsOrLoses_%s_%s', (seesItNow, wouldSeeIt, expected) => {
    expect(effectOf(change({ seesItNow, wouldSeeIt }))).toBe(expected)
  })

  it('saysWhatAChangeTakesAndGives', () => {
    expect(describeChange(change({ lostRoles: [role({ teamName: 'Ops', namesTheProject: false })], lostAsMember: ['ProjectView'] }))).toBe('Loses Project Viewer through Ops, on the space or a group. No longer sees it as a member of the space')
    expect(describeChange(change({ gainedRoles: [role()], gainedAsMember: ['ProjectView'] }))).toBe('Gains Project Viewer given to them. Sees it as a member of the space')
  })
})
