import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from 'utils/request'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createProject, deleteProjects, getProject, getProjects, getProjectSummaries, updateProject, type ProjectDto } from './project'

const PROJECT = { id: 7, name: 'Web', slug: 'web' } as ProjectDto

describe('project api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists a page by skip/take with the keyword and answers the legacy { count, projects } shape', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [PROJECT], totalCount: 41 }) })

    await expect(getProjects({ pageIndex: 2, pageSize: 20, keyword: 'web', spaceId: 3 })).resolves.toEqual({ count: 41, projects: [PROJECT] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/projects', params: { keyword: 'web', spaceId: 3, skip: 20, take: 20 }, data: undefined }])
  })

  it('defaults to the first 50 projects', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [], totalCount: 0 }) })

    await getProjects()

    expect(server.sent[0].params).toEqual({ skip: 0, take: 50 })
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getProjects()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('reads one project by id', async () => {
    server = fakeApiServer({ status: 200, body: envelope(PROJECT) })

    await expect(getProject(7)).resolves.toEqual(PROJECT)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/projects/7' })
  })

  it('reads a missing project as null, as the legacy detail route did', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Not found') })

    await expect(getProject(7)).resolves.toBeNull()
  })

  it('reads the dashboard summaries with repeated array keys', async () => {
    const summaries = { groups: [], environments: [], items: [] }
    server = fakeApiServer({ status: 200, body: envelope(summaries) })

    await expect(getProjectSummaries({ projectGroupIds: [1, 2], spaceId: 3 })).resolves.toEqual(summaries)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/project-summaries', params: { projectGroupIds: [1, 2], spaceId: 3 } })
  })

  it('creates with POST and answers the created project of a 201', async () => {
    server = fakeApiServer({ status: 201, body: envelope(PROJECT, 201) })

    await expect(createProject({ project: PROJECT })).resolves.toEqual(PROJECT)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/projects', params: undefined, data: { project: PROJECT } })
  })

  it('rejects a conflicting create with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Name in use') })

    const error = await createProject({ project: PROJECT }).catch((caught) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 409, message: 'Name in use' })
  })

  it('updates with PUT on the project route', async () => {
    server = fakeApiServer({ status: 200, body: envelope(PROJECT) })

    await expect(updateProject({ id: 7, project: PROJECT })).resolves.toEqual(PROJECT)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/projects/7', params: undefined, data: { id: 7, project: PROJECT } })
  })

  it('rejects a failed update with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Name is required') })

    await expect(updateProject({ id: 7, project: PROJECT })).rejects.toMatchObject({ code: 400, message: 'Name is required' })
  })

  it('deletes each id with DELETE and reports a missing one in failIds', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ failIds: [] }) }, { status: 404, body: envelope({ failIds: [8] }, 404, 'Not found: 8') })

    await expect(deleteProjects({ ids: [7, 8], spaceId: 3 })).resolves.toEqual({ failIds: [8] })
    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['DELETE /v2/projects/7', 'DELETE /v2/projects/8'])
  })
})
