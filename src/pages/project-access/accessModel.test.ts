import { describe, expect, it } from 'vitest'
import type { AccessSource, MyProjectPermissions, ProjectAccessChange } from 'pages/apis/projectAccess'
import { abilitiesOf, decidesOf, describeChange, effectOf, labelsOf, readsSecrets, sourceOf, summaryOf, whereIn } from './accessModel'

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
    expect(summaryOf({ roles: [], asMember: ['ProjectView', 'ReleaseView', 'DeploymentView'] }, names)).toBe('See it · See its releases · See what runs where, as a member of this space')
  })

  it('namesWhatMembershipAdds_BesideARoleThatOnlyShowsTheProject', () => {
    const person = { roles: [role()], asMember: ['ReleaseView', 'DeploymentView', 'SomethingNewer'] }

    expect(summaryOf(person, names)).toBe('See it · See its releases · See what runs where, in all environments')
    expect(labelsOf(person.asMember)).toBe('See its releases · See what runs where · SomethingNewer')
  })

  it('hasWordsForRunbooks', () => {
    expect(labelsOf(['RunbookView', 'RunbookRun', 'RunbookEdit', 'RunbookPublish'])).toBe('See its runbooks · Run its runbooks · Change its runbooks · Publish its runbooks')
  })

  it.each([
    [['ProcessEdit', 'DeploymentCreate'], true],
    [['RunbookEdit', 'RunbookPublish', 'RunbookRun'], true],
    [['ProcessEdit', 'RunbookPublish', 'RunbookRun'], false],
    [['RunbookEdit', 'RunbookRun', 'DeploymentCreate'], false],
    [['RunbookEdit', 'RunbookPublish'], false],
  ])('whoever holds %o, reads the secrets: %s', (permissions, expected) => {
    expect(readsSecrets(permissions)).toBe(expected)
  })

  it('aSystemAdministrator_MayDoEverything', () => {
    expect(abilitiesOf({ roles: [role({ permissions: ['AdministerSystem'] })], asMember: [] })).toHaveLength(13)
    expect(summaryOf({ roles: [role({ permissions: ['AdministerSystem'] })], asMember: [] }, names)).toBe('Everything, in all environments')
  })

  it.each([
    [false, true, 'gains'],
    [true, false, 'loses'],
    [true, true, 'changes'],
  ] as const)('saysWhetherSomebodyGainsOrLoses_%s_%s', (seesItNow, wouldSeeIt, expected) => {
    expect(effectOf(change({ seesItNow, wouldSeeIt }))).toBe(expected)
  })

  it('saysWhatAChangeTakesAndGives', () => {
    expect(describeChange(change({ lostRoles: [role({ teamName: 'Ops', namesTheProject: false })], lostAsMember: ['ProjectView'] }))).toBe('Loses Project Viewer through Ops, on the space or a group. Loses as a member of this space: See it, in all environments')
    expect(describeChange(change({ gainedRoles: [role()], gainedAsMember: ['ProjectView'] }))).toBe('Gains Project Viewer given to them. Gains as a member of this space: See it, in all environments')
  })

  // Somebody who sees the project already, through a role that shows it alone or in one environment.
  it.each([
    [['ReleaseView', 'DeploymentView'], 'See its releases · See what runs where'],
    [['ProjectView', 'ReleaseView', 'DeploymentView'], 'See it · See its releases · See what runs where'],
  ])('saysWhatMembershipGivesAndTakes_FromWhoStillSeesIt_%#', (permissions, labels) => {
    expect(describeChange(change({ gainedAsMember: permissions }))).toBe(`Gains as a member of this space: ${labels}, in all environments`)
    expect(describeChange(change({ lostAsMember: permissions }))).toBe(`Loses as a member of this space: ${labels}, in all environments`)
  })
})
