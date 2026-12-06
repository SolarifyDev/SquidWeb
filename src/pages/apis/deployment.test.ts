import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from 'utils/request'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createDeployment, getDeployment, previewDeployment, previewQueryString } from './deployment'

const PREVIEW = { canDeploy: true, blockingReasons: [], availableMachineCount: 1, allowedEnvironmentIds: [2], candidateTargets: [], steps: [], message: '' }

describe('deployment api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('creates with POST and answers the created deployment of a 201', async () => {
    const created = { deployment: { id: 5, releaseId: 9, environmentId: 2, name: 'Deploy', created: '' }, taskId: 11 }
    const command = { releaseId: 9, environmentId: 2, name: 'Deploy' }
    server = fakeApiServer({ status: 201, body: envelope(created, 201) })

    await expect(createDeployment(command)).resolves.toEqual(created)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/deployments', params: undefined, data: command })
  })

  it('rejects a refused create with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Already deploying') })

    await expect(createDeployment({ releaseId: 9, environmentId: 2, name: 'Deploy' })).rejects.toMatchObject({ code: 409, message: 'Already deploying' })
  })

  it('reads one deployment with verbose/tail', async () => {
    const deployment = { deployment: { id: 5 }, taskDetails: null }
    server = fakeApiServer({ status: 200, body: envelope(deployment) })

    await expect(getDeployment(5, { verbose: true, tail: 20 })).resolves.toEqual(deployment)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/deployments/5', params: { verbose: true, tail: 20 } })
  })

  it('previews with GET and the payload in the query, answering the bare preview result', async () => {
    const payload = { releaseId: 9, environmentId: 2, name: 'Deploy', specificMachineIds: [3, 4], excludedMachineIds: [], skipActionIds: [8] }
    server = fakeApiServer({ status: 200, body: PREVIEW })

    await expect(previewDeployment({ deploymentRequestPayload: payload })).resolves.toEqual(PREVIEW)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/deployments/preview', params: payload, data: undefined })
  })

  it('serialises arrays as repeated keys and form values by name', () => {
    expect(previewQueryString({ releaseId: 9, specificMachineIds: [3, 4], formValues: { Approver: 'ops' }, comments: undefined })).toBe('releaseId=9&specificMachineIds=3&specificMachineIds=4&formValues%5BApprover%5D=ops')
  })

  it('rejects a refused preview with the envelope error', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Release 9 not found') })

    const error = await previewDeployment({ deploymentRequestPayload: { releaseId: 9, environmentId: 2 } }).catch((caught) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 404, message: 'Release 9 not found' })
  })
})
