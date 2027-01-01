import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createRelease, deleteRelease, getRelease, getReleaseLifecycleProgression, getReleases, getReleaseVariableSnapshot, updateReleaseVariables, type CreateReleaseCommand } from './release'

const RELEASE = { id: 9, version: '1.0.0', channelId: 2, projectId: 7, spaceId: 1, createdDate: '2026-12-01T00:00:00Z', lastModifiedDate: '2026-12-02T00:00:00Z' }

describe('release api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists a page by skip/take and answers the legacy { count, releases, currentDeployedReleaseIds } shape', async () => {
    const deployed = { ...RELEASE, id: 10, isCurrentlyDeployed: true }
    server = fakeApiServer({ status: 200, body: envelope({ items: [{ ...RELEASE, isCurrentlyDeployed: false }, deployed], totalCount: 32 }) })

    const result = await getReleases({ projectId: 7, channelId: 2, pageIndex: 2, pageSize: 30 })

    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/releases', params: { projectId: 7, channelId: 2, skip: 30, take: 30 }, data: undefined }])
    expect(result).toEqual({ count: 32, releases: [{ ...RELEASE, isCurrentlyDeployed: false }, deployed], currentDeployedReleaseIds: [10] })
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'SpaceId is required') })

    await expect(getReleases({ projectId: 7 })).rejects.toMatchObject({ code: 400, message: 'SpaceId is required' })
  })

  it('reads one release and fills assembled/lastModified from the server dates', async () => {
    server = fakeApiServer({ status: 200, body: envelope(RELEASE) })

    await expect(getRelease(9)).resolves.toMatchObject({ id: 9, assembled: RELEASE.createdDate, lastModified: RELEASE.lastModifiedDate })
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/releases/9' })
  })

  it('rejects a missing release with the envelope error', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Release 9 not found') })

    await expect(getRelease(9)).rejects.toMatchObject({ code: 404, message: 'Release 9 not found' })
  })

  it('creates with POST and answers the created release of a 201', async () => {
    const command: CreateReleaseCommand = { version: '1.0.0', channelId: 2, projectId: 7, releaseNote: '', selectedPackages: [] }
    server = fakeApiServer({ status: 201, body: envelope(RELEASE, 201) })

    await expect(createRelease(command)).resolves.toEqual(RELEASE)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/releases', params: undefined, data: command })
  })

  it('rejects a create refused by the channel rules with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Version does not match the channel rules') })

    await expect(createRelease({ version: 'x', channelId: 2, projectId: 7, releaseNote: '', selectedPackages: [] })).rejects.toMatchObject({ code: 400, message: 'Version does not match the channel rules' })
  })

  it('refreshes the variable snapshot with PUT on the release route', async () => {
    server = fakeApiServer({ status: 200, body: envelope(null) })

    await expect(updateReleaseVariables({ releaseId: 9 })).resolves.toBeUndefined()
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/releases/9/variable-snapshot', params: undefined, data: undefined })
  })

  it('rejects a refused snapshot refresh with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(updateReleaseVariables({ releaseId: 9 })).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('round trips an explicitly requested deployment summary into the canonical confirmation', async () => {
    server = fakeApiServer(
      { status: 200, body: envelope({ ...RELEASE, deploymentCount: 2, deploymentVersion: 'v42', canDelete: true }) },
      { status: 200, body: envelope(null) },
    )
    const detail = await getRelease(9, { includeDeploymentSummary: true })
    await deleteRelease({ releaseId: detail.id, deleteDeployments: true, expectedDeploymentCount: detail.deploymentCount!, expectedDeploymentVersion: detail.deploymentVersion! })
    expect(server.sent).toEqual([
      { method: 'GET', url: '/v2/releases/9', params: { includeDeploymentSummary: true }, data: undefined },
      { method: 'DELETE', url: '/v2/releases/9', params: { deleteDeployments: true, expectedDeploymentCount: 2, expectedDeploymentVersion: 'v42' }, data: undefined },
    ])
  })

  it('deletes through the canonical release route and resolves a success without data', async () => {
    server = fakeApiServer({ status: 200, body: { code: 200, msg: 'Success' } })

    await expect(deleteRelease({ releaseId: 12 })).resolves.toBeUndefined()
    expect(server.sent).toEqual([{ method: 'DELETE', url: '/v2/releases/12', params: undefined, data: undefined }])
  })

  it.each([
    [403, 'Permission denied'],
    [404, 'Release 12 not found'],
    [409, 'Release 12 has deployments and cannot be deleted'],
    [500, 'Delete failed'],
  ])('rejects a %s delete with the envelope error', async (status, message) => {
    server = fakeApiServer({ status, body: envelope(null, status, message) })

    await expect(deleteRelease({ releaseId: 12 })).rejects.toMatchObject({ code: status, status, message })
  })

  it('reads the variable snapshot and the progression', async () => {
    const snapshot = { variableSnapshot: { id: 1, data: { variables: [] }, createdAt: '', createdBy: '' } }
    const progression = { releaseId: 9, releaseVersion: '1.0.0', lifecycleId: 1, lifecycleName: 'Default', phases: [] }
    server = fakeApiServer({ status: 200, body: envelope(snapshot) }, { status: 200, body: envelope(progression) })

    await expect(getReleaseVariableSnapshot(9)).resolves.toEqual(snapshot)
    await expect(getReleaseLifecycleProgression(9)).resolves.toEqual(progression)
    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['GET /v2/releases/9/variable-snapshot', 'GET /v2/releases/9/progression'])
  })
})
