import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { checkMachineHealth, deleteMachines, getMachineConnectionLog, getMachines, getMachineUpgradeEvents, getMachineUpgradeInfo, getMachineUpgradeLog, updateMachine, upgradeMachine, type MachineDto } from './machine'

const MACHINE = { id: 5, name: 'web-01' } as MachineDto

describe('machine api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists the first 1000 machines as 500-row pages and answers the legacy { count, machines } shape', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [MACHINE], totalCount: 1 }) })

    await expect(getMachines({ spaceId: 1 })).resolves.toEqual({ count: 1, machines: [MACHINE] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/machines', params: { spaceId: 1, skip: 0, take: 500 }, data: undefined }])
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getMachines()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('updates with PUT on the machine route and the same body', async () => {
    server = fakeApiServer({ status: 200, body: envelope(MACHINE) })

    await expect(updateMachine({ machineId: 5, name: 'web-01' })).resolves.toEqual(MACHINE)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/machines/5', params: undefined, data: { machineId: 5, name: 'web-01' } })
  })

  it('rejects a failed update with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Name is required') })

    await expect(updateMachine({ machineId: 5, name: '' })).rejects.toMatchObject({ code: 400, message: 'Name is required' })
  })

  it('deletes each id with DELETE and reports a missing one in failIds', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ failIds: [] }) }, { status: 404, body: envelope({ failIds: [6] }, 404, 'Not found: 6') })

    await expect(deleteMachines({ ids: [5, 6] })).resolves.toEqual({ failIds: [6] })
    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['DELETE /v2/machines/5', 'DELETE /v2/machines/6'])
  })

  it.each([
    ['upgrade info', () => getMachineUpgradeInfo(5), '/v2/machines/5/upgrade-info'],
    ['upgrade events', () => getMachineUpgradeEvents(5), '/v2/machines/5/upgrade-events'],
    ['upgrade log', () => getMachineUpgradeLog(5), '/v2/machines/5/upgrade-log'],
  ])('reads the %s', async (_, read, url) => {
    server = fakeApiServer({ status: 200, body: envelope({ machineId: 5 }) })

    await expect(read()).resolves.toEqual({ machineId: 5 })
    expect(server.sent[0]).toMatchObject({ method: 'GET', url })
  })

  it('reads the connection log with its entry cap', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ machineId: 5, endpoint: 'e', entries: [] }) })

    await getMachineConnectionLog(5, 50)

    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/machines/5/connection-log', params: { maxEntries: 50 } })
  })

  it('upgrades with POST and the same body', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ machineId: 5, status: 4 }) })

    await expect(upgradeMachine(5, { targetVersion: '1.9.13' })).resolves.toEqual({ machineId: 5, status: 4 })
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/machines/5/upgrades', params: undefined, data: { targetVersion: '1.9.13' } })
  })

  it('runs a health check on the canonical route', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ HealthStatus: 'Healthy' }) })

    await expect(checkMachineHealth(5)).resolves.toEqual({ HealthStatus: 'Healthy' })
    expect(server.sent).toHaveLength(1)
    expect(server.sent[0]).toMatchObject({ method: 'POST', url: '/v2/machines/5/health-checks' })
  })

  it('rejects a health check of a missing machine without trying the fallback routes', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Machine 5 not found') })

    await expect(checkMachineHealth(5)).rejects.toMatchObject({ code: 404, message: 'Machine 5 not found' })
    expect(server.sent).toHaveLength(1)
  })
})
