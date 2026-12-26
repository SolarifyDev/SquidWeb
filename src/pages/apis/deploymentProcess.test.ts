import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createDeploymentStep, deleteDeploymentSteps, getDeploymentStep, getDeploymentSteps, getPackageReferences, reorderDeploymentSteps, updateDeploymentStep, type DeploymentStepDto } from './deploymentProcess'

const STEP = { id: 4, processId: 11, stepOrder: 1, name: 'Deploy', properties: [], actions: [] } as unknown as DeploymentStepDto

describe('deploymentProcess api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it("lists a process's steps under the process and answers the legacy { count, steps } shape", async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [STEP], totalCount: 1 }) })

    await expect(getDeploymentSteps({ processId: 11, pageIndex: 1, pageSize: 500 })).resolves.toEqual({ count: 1, steps: [STEP] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/deployment-processes/11/steps', params: { skip: 0, take: 500 }, data: undefined }])
  })

  it('asks for 20 steps when no page size is given, as the legacy list defaulted', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [], totalCount: 0 }) })

    await getDeploymentSteps({ processId: 11 })

    expect(server.sent[0].params).toEqual({ skip: 0, take: 20 })
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getDeploymentSteps({ processId: 11 })).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('uses the Runbook list endpoint when the request is scoped to a Runbook', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ count: 1, steps: [STEP] }) })
    const params = { processId: 11, projectId: 7, runbookId: 5, spaceId: 2, pageIndex: 2, pageSize: 100 }

    await expect(getDeploymentSteps(params)).resolves.toEqual({ count: 1, steps: [STEP] })
    expect(server.sent[0]).toEqual({ method: 'GET', url: '/deployment-steps/list', params, data: undefined })
  })

  it('reads one step under its process', async () => {
    server = fakeApiServer({ status: 200, body: envelope(STEP) })

    await expect(getDeploymentStep(11, 4)).resolves.toEqual(STEP)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/deployment-processes/11/steps/4' })
  })

  it('creates with POST under the process and answers the created step of a 201', async () => {
    server = fakeApiServer({ status: 201, body: envelope(STEP, 201) })

    await expect(createDeploymentStep({ processId: 11, step: STEP })).resolves.toEqual(STEP)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/deployment-processes/11/steps', params: undefined, data: { processId: 11, step: STEP } })
  })

  it('creates a Runbook step via /deployment-steps/create when runbookId is provided', async () => {
    const command = { processId: 11, projectId: 7, runbookId: 5, spaceId: 2, step: STEP }
    server = fakeApiServer({ status: 200, body: envelope(STEP) })

    await expect(createDeploymentStep(command)).resolves.toEqual(STEP)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/deployment-steps/create', params: undefined, data: command })
  })

  it("updates with PUT under the step's process", async () => {
    server = fakeApiServer({ status: 200, body: envelope(STEP) })

    await expect(updateDeploymentStep({ id: 4, step: STEP })).resolves.toEqual(STEP)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/deployment-processes/11/steps/4', params: undefined, data: { id: 4, step: STEP } })
  })

  it('updates a Runbook step via /deployment-steps/update when runbookId is provided', async () => {
    const command = { id: 4, projectId: 7, runbookId: 5, spaceId: 2, step: STEP }
    server = fakeApiServer({ status: 200, body: envelope(STEP) })

    await expect(updateDeploymentStep(command)).resolves.toEqual(STEP)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/deployment-steps/update', params: undefined, data: command })
  })

  it('rejects a failed update with the envelope error', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Step 4 not found') })

    await expect(updateDeploymentStep({ id: 4, step: STEP })).rejects.toMatchObject({ code: 404, message: 'Step 4 not found' })
  })

  it('reorders with PUT on the step order and answers the steps as the legacy array', async () => {
    const command = { processId: 11, stepOrders: [{ stepId: 4, stepOrder: 1 }] }
    server = fakeApiServer({ status: 200, body: envelope({ steps: [STEP] }) })

    await expect(reorderDeploymentSteps(command)).resolves.toEqual([STEP])
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/deployment-processes/11/step-order', params: undefined, data: command })
  })

  it('reorders Runbook steps via /deployment-steps/reorder when runbookId is provided', async () => {
    const command = { processId: 11, projectId: 7, runbookId: 5, spaceId: 2, stepOrders: [{ stepId: 4, stepOrder: 1 }] }
    server = fakeApiServer({ status: 200, body: envelope([STEP]) })

    await expect(reorderDeploymentSteps(command)).resolves.toEqual([STEP])
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/deployment-steps/reorder', params: undefined, data: command })
  })

  it('rejects a refused reorder with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Every step must be named once') })

    await expect(reorderDeploymentSteps({ processId: 11, stepOrders: [] })).rejects.toMatchObject({ code: 400, message: 'Every step must be named once' })
  })

  it('deletes each step with DELETE under the process and reports a missing one in failIds', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ failIds: [] }) }, { status: 404, body: envelope({ failIds: [5] }, 404, 'Not found: 5') })

    await expect(deleteDeploymentSteps(11, [4, 5])).resolves.toEqual({ failIds: [5] })
    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['DELETE /v2/deployment-processes/11/steps/4', 'DELETE /v2/deployment-processes/11/steps/5'])
  })

  it('deletes Runbook steps via /deployment-steps/delete when runbookId is provided', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ failIds: [] }) })

    await expect(deleteDeploymentSteps(11, [4, 5], { projectId: 7, runbookId: 5, spaceId: 2 })).resolves.toEqual({ failIds: [] })
    expect(server.sent[0]).toEqual({
      method: 'POST',
      url: '/deployment-steps/delete',
      params: undefined,
      data: { ids: [4, 5], projectId: 7, runbookId: 5, spaceId: 2 },
    })
  })

  it("reads a project's package references with the channel", async () => {
    const references = { packageReferences: [] }
    server = fakeApiServer({ status: 200, body: envelope(references) })

    await expect(getPackageReferences(7, { channelId: 3 })).resolves.toEqual(references)
    expect(server.sent[0]).toEqual({ method: 'GET', url: '/v2/projects/7/package-references', params: { channelId: 3 }, data: undefined })
  })

  it('rejects refused package references with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getPackageReferences(7)).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })
})
