import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from 'utils/request'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { addTeamMember, assignTeamRole, createTeam, deleteTeam, getTeam, getTeamMembers, getTeamRoles, getTeams, removeTeamMember, removeTeamRole, updateTeam, updateTeamRoleScope } from './team'

const TEAM = { id: 5, name: 'Ops', description: '', slug: 'ops', spaceId: 1, isBuiltIn: false }
const ROLE = { id: 8, teamId: 5, userRoleId: 2, userRoleName: 'Deployer', spaceId: 1, projectIds: [], environmentIds: [], projectGroupIds: [] }
const ok = (data: unknown, code = 200) => ({ status: code, body: envelope(data, code) })

describe('team api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => {
    server?.restore()
    window.location.hash = ''
  })

  it("lists a space's teams sorted by name, from every page", async () => {
    server = fakeApiServer(ok({ items: [TEAM, { ...TEAM, id: 6, name: 'Admins' }], totalCount: 2 }))

    await expect(getTeams({ spaceId: 1 })).resolves.toEqual({ teams: [{ ...TEAM, id: 6, name: 'Admins' }, TEAM] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/teams', params: { spaceId: 1, skip: 0, take: 500 }, data: undefined }])
  })

  it('reads one team', async () => {
    server = fakeApiServer(ok(TEAM))

    await expect(getTeam(5)).resolves.toEqual(TEAM)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/teams/5' })
  })

  it('rejects a missing team as the legacy envelope did: code 404 and the server message, no HTTP 404 status, so the page still shows it', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Team 5 not found') })

    const error = await getTeam(5, { spaceId: 1 }).catch((caught) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 404, message: 'Team 5 not found' })
    expect(error.status).toBeUndefined()
    expect(server.sent).toHaveLength(1)
  })

  it('rejects any other failure of a team read unchanged', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getTeam(5)).rejects.toMatchObject({ code: 403, status: 403, message: 'Permission denied' })
  })

  it('creates with POST, answering the created team of a 201, without a space id in the server-wide body', async () => {
    window.location.hash = '#/Spaces-1/settings/teams'
    server = fakeApiServer(ok(TEAM, 201))

    await expect(createTeam({ name: 'Ops', description: '', spaceId: 0 })).resolves.toEqual(TEAM)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/teams', params: undefined, data: { name: 'Ops', description: '', spaceId: 0 } })
  })

  it('updates with PUT and deletes with DELETE on the team route', async () => {
    server = fakeApiServer(ok(TEAM))

    await updateTeam({ id: 5, name: 'Ops', description: 'x', spaceId: 1 })
    await deleteTeam({ id: 5 })

    expect(server.sent.map((request) => [request.method, request.url, request.data])).toEqual([
      ['PUT', '/v2/teams/5', { id: 5, name: 'Ops', description: 'x', spaceId: 1 }],
      ['DELETE', '/v2/teams/5', undefined],
    ])
  })

  it('reads every member page and keeps the legacy member shape', async () => {
    server = fakeApiServer(ok({ items: [{ teamId: 5, userId: 3, userName: 'ann', displayName: 'Ann' }, { userId: 0 }], totalCount: 2 }))

    await expect(getTeamMembers(5)).resolves.toEqual({ members: [{ teamId: 5, userId: 3, userName: 'ann', displayName: 'Ann' }] })
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/teams/5/members', params: { skip: 0, take: 500 } })
  })

  it('adds a member with POST and removes one with DELETE on its route', async () => {
    server = fakeApiServer(ok(null))

    await addTeamMember(5, { userId: 3 })
    await removeTeamMember(5, { userId: 3 })

    expect(server.sent.map((request) => [request.method, request.url, request.data])).toEqual([
      ['POST', '/v2/teams/5/members', { userId: 3 }],
      ['DELETE', '/v2/teams/5/members/3', undefined],
    ])
  })

  it('reads every role assignment page', async () => {
    server = fakeApiServer(ok({ items: [ROLE], totalCount: 1 }))

    await expect(getTeamRoles(5)).resolves.toEqual({ roles: [ROLE] })
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/teams/5/role-assignments', params: { skip: 0, take: 500 } })
  })

  it('assigns, rescopes and removes a role assignment on its canonical routes', async () => {
    server = fakeApiServer(ok(ROLE))

    await expect(assignTeamRole(5, { userRoleId: 2, spaceId: 1 })).resolves.toEqual(ROLE)
    await expect(updateTeamRoleScope(5, 8, { projectIds: [1], environmentIds: [], projectGroupIds: [] })).resolves.toEqual(ROLE)
    await removeTeamRole(5, { scopedUserRoleId: 8 })

    expect(server.sent.map((request) => [request.method, request.url, request.data])).toEqual([
      ['POST', '/v2/teams/5/role-assignments', { userRoleId: 2, spaceId: 1 }],
      ['PUT', '/v2/teams/5/role-assignments/8/scope', { projectIds: [1], environmentIds: [], projectGroupIds: [] }],
      ['DELETE', '/v2/teams/5/role-assignments/8', undefined],
    ])
  })

  it('rejects a refused change with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied: TeamEdit') })

    await expect(addTeamMember(5, { userId: 3 })).rejects.toMatchObject({ code: 403, message: 'Permission denied: TeamEdit' })
  })
})
