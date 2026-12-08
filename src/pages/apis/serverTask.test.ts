import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { cancelServerTask, getServerTask, getServerTaskDetails, getServerTaskInterruptions, getServerTaskList, getServerTaskLogs, getServerTaskNodeLogs, submitInterruption, takeInterruptionResponsibility, InterruptionType } from './serverTask'

describe('serverTask api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists a page by skip/take with the filters and answers the legacy { totalCount, items } shape', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [{ id: 1 }], totalCount: 31 }) })

    await expect(getServerTaskList({ projectId: 7, state: 'Success', pageIndex: 2, pageSize: 30 })).resolves.toEqual({ items: [{ id: 1 }], totalCount: 31 })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/tasks', params: { projectId: 7, state: 'Success', skip: 30, take: 30 }, data: undefined }])
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getServerTaskList({ projectId: 7 })).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('reads one task, and a missing one as null as the legacy route did', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ id: 3 }) }, { status: 404, body: envelope(null, 404, 'Not found') })

    await expect(getServerTask(3)).resolves.toEqual({ id: 3 })
    await expect(getServerTask(4)).resolves.toBeNull()
    expect(server.sent.map((request) => request.url)).toEqual(['/v2/tasks/3', '/v2/tasks/4'])
  })

  it('reads details and logs with their query and config', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [] }) })

    await getServerTaskDetails(3, { verbose: false, tail: 5 }, { silentLoading: true })
    await getServerTaskLogs(3, { afterSequenceNumber: 10, take: 200 })
    await getServerTaskNodeLogs(3, 44, { afterSequenceNumber: 1 })

    expect(server.sent.map((request) => [request.method, request.url, request.params])).toEqual([
      ['GET', '/v2/tasks/3/details', { verbose: false, tail: 5 }],
      ['GET', '/v2/tasks/3/logs', { afterSequenceNumber: 10, take: 200 }],
      ['GET', '/v2/tasks/3/nodes/44/logs', { afterSequenceNumber: 1 }],
    ])
  })

  it('cancels with POST on the cancellation route', async () => {
    server = fakeApiServer({ status: 200, body: envelope(null) })

    await expect(cancelServerTask(3)).resolves.toBeNull()
    expect(server.sent[0]).toMatchObject({ method: 'POST', url: '/v2/tasks/3/cancellation' })
  })

  it('rejects a refused cancel with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Task already finished') })

    await expect(cancelServerTask(3)).rejects.toMatchObject({ code: 409, message: 'Task already finished' })
  })

  it('reads every pending interruption across pages and normalises them', async () => {
    const page = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, serverTaskId: 3, interruptionType: 'ManualIntervention', stepName: 'Approve', form: { elements: [], values: {} } }))
    server = fakeApiServer({ status: 200, body: envelope({ items: page, totalCount: 501 }) }, { status: 200, body: envelope({ items: [{ id: 501, interruptionType: 1 }], totalCount: 501 }) })

    const result = await getServerTaskInterruptions(3, { silentLoading: true })

    expect(server.sent.map((request) => [request.url, request.params])).toEqual([['/v2/tasks/3/interruptions', { skip: 0, take: 500 }], ['/v2/tasks/3/interruptions', { skip: 500, take: 500 }]])
    expect(result.interruptions).toHaveLength(501)
    expect(result.interruptions[0]).toMatchObject({ id: 1, serverTaskId: 3, interruptionType: InterruptionType.ManualIntervention, stepName: 'Approve' })
  })

  it('rejects refused interruptions with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getServerTaskInterruptions(3)).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('takes responsibility and submits with POST and the same bodies', async () => {
    server = fakeApiServer({ status: 200, body: envelope(null) })

    await takeInterruptionResponsibility(5, { userId: '1' })
    await submitInterruption(5, { values: { Result: 'Proceed' } })

    expect(server.sent.map((request) => [request.method, request.url, request.data])).toEqual([
      ['POST', '/v2/interruptions/5/responsibility', { userId: '1' }],
      ['POST', '/v2/interruptions/5/submission', { values: { Result: 'Proceed' } }],
    ])
  })

  it('rejects a refused submission with the envelope error', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Interruption 5 not found') })

    await expect(submitInterruption(5, { values: {} })).rejects.toMatchObject({ code: 404, message: 'Interruption 5 not found' })
  })
})
