import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createProjectGroup, deleteProjectGroups, getAllProjectGroups, getProjectGroups, updateProjectGroup, type ProjectGroupDto } from './projectGroup'

const GROUP = { id: 4, name: 'Default', description: '', spaceId: 1, slug: 'default' } as ProjectGroupDto

describe('projectGroup api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists the first 1000 groups as two 500-row pages and answers the legacy { count, projectGroups } shape', async () => {
    const full = Array.from({ length: 500 }, (_, i) => ({ ...GROUP, id: i }))
    server = fakeApiServer({ status: 200, body: envelope({ items: full, totalCount: 501 }) }, { status: 200, body: envelope({ items: [GROUP], totalCount: 501 }) })

    const result = await getProjectGroups({ spaceId: 1 })

    expect(server.sent.map((request) => [request.method, request.url, request.params])).toEqual([
      ['GET', '/v2/project-groups', { spaceId: 1, skip: 0, take: 500 }],
      ['GET', '/v2/project-groups', { spaceId: 1, skip: 500, take: 500 }],
    ])
    expect(result.count).toBe(501)
    expect(result.projectGroups).toHaveLength(501)
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getProjectGroups()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('reads every group across pages and deduplicates an id a concurrent insert repeated', async () => {
    const first = Array.from({ length: 500 }, (_, i) => ({ ...GROUP, id: i }))
    server = fakeApiServer(
      { status: 200, body: envelope({ items: first, totalCount: 501 }) },
      { status: 200, body: envelope({ items: [{ ...GROUP, id: 499 }, { ...GROUP, id: 500 }], totalCount: 502 }) },
    )

    const groups = await getAllProjectGroups(1, { noCache: true })

    expect(server.sent.map((request) => request.params)).toEqual([
      { spaceId: 1, skip: 0, take: 500 },
      { spaceId: 1, skip: 500, take: 500 },
    ])
    expect(groups).toHaveLength(501)
    expect(new Set(groups.map((group) => group.id)).size).toBe(501)
  })

  it('creates with POST and answers the created group of a 201', async () => {
    server = fakeApiServer({ status: 201, body: envelope(GROUP, 201) })

    await expect(createProjectGroup({ projectGroup: GROUP })).resolves.toEqual(GROUP)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/project-groups', params: undefined, data: { projectGroup: GROUP } })
  })

  it.each([
    [{ id: 4, projectGroup: GROUP }],
    [{ projectGroup: GROUP }],
  ])('updates with PUT on the group route, the id falling back to the group: %#', async (command) => {
    server = fakeApiServer({ status: 200, body: envelope(GROUP) })

    await expect(updateProjectGroup(command)).resolves.toEqual(GROUP)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/project-groups/4', params: undefined, data: command })
  })

  it('rejects a failed update with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Name in use') })

    await expect(updateProjectGroup({ id: 4, projectGroup: GROUP })).rejects.toMatchObject({ code: 409, message: 'Name in use' })
  })

  it('deletes each id with DELETE and reports a missing one in failIds', async () => {
    server = fakeApiServer({ status: 404, body: envelope({ failIds: [4] }, 404, 'Not found: 4') })

    await expect(deleteProjectGroups({ ids: [4], spaceId: 1 })).resolves.toEqual({ failIds: [4] })
    expect(server.sent[0]).toMatchObject({ method: 'DELETE', url: '/v2/project-groups/4' })
  })

  it('rejects a delete refused for another reason', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Group has projects') })

    await expect(deleteProjectGroups({ ids: [4] })).rejects.toMatchObject({ code: 409, message: 'Group has projects' })
  })
})
