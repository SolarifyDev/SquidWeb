import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import {
  cancelRunbookRun,
  copyRunbook,
  createRunbook,
  deleteRunbook,
  getRunbook,
  getRunbookApiErrorDetails,
  getRunbookEligibleEnvironments,
  getRunbookRun,
  getRunbookRunLogs,
  getRunbookRuns,
  getRunbooks,
  publishRunbook,
  runRunbook,
  updateRunbook,
  type RunbookDto,
  type RunbookPublishedSnapshotDto,
  type RunbookRunDto,
  type RunbookRunStatusDto,
} from './runbook'

const RUNBOOK: RunbookDto = {
  id: 9,
  projectId: 89,
  spaceId: 1,
  name: 'Backup database',
  description: 'Daily backup',
  tags: ['ops'],
  allowedEnvironmentIds: [2],
  processId: 101,
  variableSetId: 102,
  publishedSnapshotId: 11,
  createdDate: '2026-12-16T00:00:00Z',
  createdBy: 1,
  lastModifiedDate: '2026-12-16T00:00:00Z',
  lastModifiedBy: 1,
}

const SNAPSHOT: RunbookPublishedSnapshotDto = {
  id: 11,
  runbookId: 9,
  version: 1,
  publishedAt: '2026-12-16T00:00:00Z',
  publishedBy: 1,
}

const RUN: RunbookRunDto = {
  id: 21,
  runbookId: 9,
  snapshotId: 11,
  snapshotVersion: 1,
  taskId: 42,
  projectId: 89,
  spaceId: 1,
  environmentId: 2,
  initiatedBy: 1,
  state: 'Pending',
  createdDate: '2026-12-16T00:00:00Z',
}

const RUN_STATUS: RunbookRunStatusDto = {
  ...RUN,
  environmentName: 'Staging',
  startTime: null,
  completedTime: null,
  errorMessage: null,
}

describe('runbook api (canonical /v2/runbooks routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists runbooks via GET /v2/runbooks and adapts PagedResult to { count, runbooks }', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ totalCount: 1, items: [RUNBOOK] }) })

    await expect(getRunbooks({ projectId: 89, spaceId: 1, pageIndex: 1, pageSize: 100 })).resolves.toEqual({
      count: 1,
      runbooks: [RUNBOOK],
    })
    expect(server.sent[0]).toEqual({
      method: 'GET',
      url: '/v2/runbooks',
      params: { projectId: 89, spaceId: 1, pageIndex: 1, pageSize: 100 },
      data: undefined,
    })
  })

  it('reads a single runbook via GET /v2/runbooks/{id}', async () => {
    server = fakeApiServer({ status: 200, body: envelope(RUNBOOK) })

    await expect(getRunbook(9, 89, 1)).resolves.toEqual(RUNBOOK)
    expect(server.sent[0]).toEqual({
      method: 'GET',
      url: '/v2/runbooks/9',
      params: { projectId: 89, spaceId: 1 },
      data: undefined,
    })
  })

  it('creates a runbook via POST /v2/runbooks', async () => {
    server = fakeApiServer({ status: 200, body: envelope(RUNBOOK) })

    await expect(createRunbook({ projectId: 89, spaceId: 1, name: ' Backup database ', description: ' Daily backup ', tags: ['ops', 'OPS'] })).resolves.toEqual(RUNBOOK)
    expect(server.sent[0]).toEqual({
      method: 'POST',
      url: '/v2/runbooks',
      params: undefined,
      data: {
        spaceId: 1,
        runbook: {
          projectId: 89,
          spaceId: 1,
          name: 'Backup database',
          description: 'Daily backup',
          tags: ['ops'],
        },
      },
    })
  })

  it('updates a runbook via PUT /v2/runbooks/{id}', async () => {
    server = fakeApiServer({ status: 200, body: envelope(RUNBOOK) })

    await expect(updateRunbook({
      id: 9,
      projectId: 89,
      spaceId: 1,
      name: 'Backup database',
      allowedEnvironmentIds: [2],
      runRetentionPolicy: { mode: 'Runs', quantity: 20 },
    })).resolves.toEqual(RUNBOOK)
    expect(server.sent[0]).toEqual({
      method: 'PUT',
      url: '/v2/runbooks/9',
      params: undefined,
      data: {
        id: 9,
        projectId: 89,
        spaceId: 1,
        runbook: {
          name: 'Backup database',
          description: '',
          tags: [],
          allowedEnvironmentIds: [2],
          runRetentionPolicy: { mode: 'Runs', quantity: 20 },
        },
      },
    })
  })

  it('copies a runbook via POST /v2/runbooks/{sourceRunbookId}/copies', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ ...RUNBOOK, id: 10 }) })

    await expect(copyRunbook({ sourceRunbookId: 9, projectId: 89, spaceId: 1, name: ' Copy ' })).resolves.toEqual({ ...RUNBOOK, id: 10 })
    expect(server.sent[0]).toEqual({
      method: 'POST',
      url: '/v2/runbooks/9/copies',
      params: undefined,
      data: { sourceRunbookId: 9, projectId: 89, spaceId: 1, name: 'Copy' },
    })
  })

  it('deletes a runbook via DELETE /v2/runbooks/{id} with projectId and spaceId query params', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ id: 9 }) })

    await expect(deleteRunbook({ id: 9, projectId: 89, spaceId: 1 })).resolves.toEqual({ id: 9 })
    expect(server.sent[0]).toEqual({
      method: 'DELETE',
      url: '/v2/runbooks/9',
      params: { projectId: 89, spaceId: 1 },
      data: undefined,
    })
  })

  it('publishes a runbook via POST /v2/runbooks/{id}/publications', async () => {
    server = fakeApiServer({ status: 200, body: envelope(SNAPSHOT) })

    await expect(publishRunbook({ id: 9, projectId: 89, spaceId: 1 })).resolves.toEqual(SNAPSHOT)
    expect(server.sent[0]).toEqual({
      method: 'POST',
      url: '/v2/runbooks/9/publications',
      params: undefined,
      data: { id: 9, projectId: 89, spaceId: 1 },
    })
  })

  it('reads eligible environments via GET /v2/runbooks/{id}/eligible-environments', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ environments: [{ id: 2, name: 'Staging' }] }) })

    await expect(getRunbookEligibleEnvironments(9, 89, 1)).resolves.toEqual({ environments: [{ id: 2, name: 'Staging' }] })
    expect(server.sent[0]).toEqual({
      method: 'GET',
      url: '/v2/runbooks/9/eligible-environments',
      params: { projectId: 89, spaceId: 1 },
      data: undefined,
    })
  })

  it('submits a run via POST /v2/runbooks/{id}/runs and accepts 202 Accepted', async () => {
    server = fakeApiServer({ status: 202, body: envelope(RUN, 202) })

    await expect(runRunbook({ id: 9, projectId: 89, spaceId: 1, environmentId: 2, expectedSnapshotId: 11 })).resolves.toEqual(RUN)
    expect(server.sent[0]).toEqual({
      method: 'POST',
      url: '/v2/runbooks/9/runs',
      params: undefined,
      data: { id: 9, projectId: 89, spaceId: 1, environmentId: 2, expectedSnapshotId: 11 },
    })
  })

  it('lists runs via GET /v2/runbooks/{id}/runs and adapts PagedResult to { count, runs }', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ totalCount: 1, items: [RUN_STATUS] }) })

    await expect(getRunbookRuns(9, 89, 1, 1, 50)).resolves.toEqual({ count: 1, runs: [RUN_STATUS] })
    expect(server.sent[0]).toEqual({
      method: 'GET',
      url: '/v2/runbooks/9/runs',
      params: { projectId: 89, spaceId: 1, pageIndex: 1, pageSize: 50 },
      data: undefined,
    })
  })

  it('reads run status, logs, and requests cancellation via canonical run routes', async () => {
    server = fakeApiServer(
      { status: 200, body: envelope(RUN_STATUS) },
      { status: 200, body: envelope({ items: [], nextAfterSequenceNumber: null, hasMore: false }) },
      { status: 200, body: envelope(null) },
    )

    await expect(getRunbookRun(21, 1)).resolves.toEqual(RUN_STATUS)
    await expect(getRunbookRunLogs(21, 1, { afterSequenceNumber: 5, take: 100 })).resolves.toEqual({
      items: [],
      nextAfterSequenceNumber: null,
      hasMore: false,
    })
    await expect(cancelRunbookRun(21, 1)).resolves.toBeNull()

    expect(server.sent).toEqual([
      { method: 'GET', url: '/v2/runbooks/runs/21', params: { spaceId: 1 }, data: undefined },
      { method: 'GET', url: '/v2/runbooks/runs/21/logs', params: { afterSequenceNumber: 5, take: 100, spaceId: 1 }, data: undefined },
      { method: 'POST', url: '/v2/runbooks/runs/21/cancellation', params: { spaceId: 1 }, data: {} },
    ])
  })

  it('reads canonical errorKind and fieldErrors from rejected v2 error envelopes', async () => {
    server = fakeApiServer({
      status: 400,
      body: {
        code: 400,
        msg: 'Publish the Runbook before running it.',
        errorKind: 'runbook.not_published',
        fieldErrors: [{ field: 'Id', message: 'Publish the Runbook before running it.' }],
      },
    })

    const error = await runRunbook({ id: 9, projectId: 89, spaceId: 1, environmentId: 2 }).catch((caught) => caught)
    expect(getRunbookApiErrorDetails(error)).toMatchObject({
      status: 400,
      message: 'Publish the Runbook before running it.',
      validationCode: 'runbook.not_published',
      validationField: 'Id',
      fieldErrors: [{ field: 'Id', message: 'Publish the Runbook before running it.' }],
    })
  })
})
