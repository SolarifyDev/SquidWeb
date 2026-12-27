import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { addProjectRole, canLookForCandidates, getAccessCandidates, getAvailableProjectRoles, getMyProjectPermissions, getProjectAccess, getProjectAccessChange, getProjectAccessChanges, getProjectPeople, getProjectPerson, getProjectRoles, removeProjectRole, setProjectAccess, shareProject, updateProjectRole } from './projectAccess'

describe('project access API', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server.restore())

  it('reads', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ access: 'Open', items: [{ id: 1 }], totalCount: 1, roles: [{ userRoleId: 9 }] }) })

    await getMyProjectPermissions(7)
    expect(await getProjectAccess(7)).toBe('Open')
    expect(await getProjectAccessChanges(7, 'Private', { skip: 10, take: 10 })).toEqual({ items: [{ id: 1 }], totalCount: 1 })
    expect((await getProjectPeople(7, { skip: 0, take: 25 })).totalCount).toBe(1)
    expect((await getProjectRoles(7, { skip: 0, take: 25 })).items).toHaveLength(1)
    expect(await getAvailableProjectRoles(7)).toEqual([{ userRoleId: 9 }])

    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['my-permissions', 'access', 'access/changes', 'access/people', 'access/roles', 'access/available-roles'].map((path) => `GET /v2/projects/7/${path}`))
    expect(server.sent[2].params).toMatchObject({ access: 'Private', skip: 10, take: 10 })
  })

  it('aServerThatDoesNotKnowTheAvailableRoles_IsToldApart', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404) })

    expect(await getAvailableProjectRoles(7)).toBeNull()
  })

  it('readsOnePerson_AndNeverTakesAnotherForThem', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [{ userId: 5 }], totalCount: 1 }) })

    expect(await getProjectPerson(7, 5)).toEqual({ userId: 5 })
    expect(await getProjectPerson(7, 6)).toBeUndefined()
    expect(await getProjectAccessChange(7, 'Private', 5)).toEqual({ userId: 5 })
    expect(await getProjectAccessChange(7, 'Private', 6)).toBeUndefined()
    expect(server.sent[0].params).toMatchObject({ userId: 5, skip: 0 })
    expect(server.sent[2].params).toMatchObject({ userId: 5, access: 'Private' })
  })

  it.each([[{ userId: 5 }, [5], []], [{ teamId: 4 }, [], [4]]])('givesARole to %o', async (holder, userIds, teamIds) => {
    server = fakeApiServer({ status: 200, body: envelope([]) })

    await addProjectRole(7, holder, { userRoleId: 9, allEnvironments: true, environmentIds: [] })

    expect(server.sent[0]).toMatchObject({ method: 'POST', url: '/v2/projects/7/access/roles', data: { userIds, teamIds, userRoleId: 9, allEnvironments: true, environmentIds: [] } })
  })

  it('looksForPeople', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [{ userId: 5 }], totalCount: 41 }) })

    expect(await getAccessCandidates(7, 'ann', { skip: 0, take: 20 })).toEqual({ items: [{ userId: 5 }], totalCount: 41 })
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/projects/7/access/candidates', params: { keyword: 'ann', skip: 0, take: 20 } })
  })

  it.each([[200, true], [403, true], [404, false]])('aServerThatAnswers%s_CanLookForPeople: %s', async (status, expected) => {
    server = fakeApiServer({ status, body: envelope({ items: [], totalCount: 0 }, status) })

    expect(await canLookForCandidates(7)).toBe(expected)
  })

  it('sharesWithSeveral_InOneRequest', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ roles: [{ id: 31 }] }) })

    expect(await shareProject(7, [{ userId: 5 }, { teamId: 4 }, { userId: 6, teamId: null }], { userRoleId: 9, allEnvironments: true, environmentIds: [] })).toEqual([{ id: 31 }])
    expect(server.sent[0].data).toMatchObject({ userIds: [5, 6], teamIds: [4] })
    expect(server.sent).toHaveLength(1)
  })

  it('changes', async () => {
    server = fakeApiServer({ status: 200, body: envelope({}) })

    await setProjectAccess(7, 'Private')
    await updateProjectRole(7, 31, { userRoleId: 9, allEnvironments: false, environmentIds: [5] })
    await removeProjectRole(7, 31)

    expect(server.sent[0]).toMatchObject({ method: 'PUT', url: '/v2/projects/7/access', data: { access: 'Private' } })
    expect(server.sent[1]).toMatchObject({ method: 'PUT', url: '/v2/projects/7/access/roles/31', data: { userRoleId: 9, allEnvironments: false, environmentIds: [5] } })
    expect(server.sent[2]).toMatchObject({ method: 'DELETE', url: '/v2/projects/7/access/roles/31' })
  })
})
