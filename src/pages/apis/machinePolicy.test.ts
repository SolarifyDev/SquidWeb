import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { deleteMachinePolicy, getMachinePolicies, getMachinePolicy, saveMachinePolicy, type MachinePolicyDto } from './machinePolicy'

const POLICY = { id: 3, spaceId: 1, name: 'Default' } as MachinePolicyDto

describe('machinePolicy api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists every policy, reading 500-row pages until one comes back short, as { machinePolicies }', async () => {
    const full = Array.from({ length: 500 }, (_, i) => ({ ...POLICY, id: i }))
    server = fakeApiServer({ status: 200, body: envelope({ items: full, totalCount: 501 }) }, { status: 200, body: envelope({ items: [POLICY], totalCount: 501 }) })

    const result = await getMachinePolicies()

    expect(server.sent.map((request) => [request.method, request.url, request.params])).toEqual([
      ['GET', '/v2/machine-policies', { skip: 0, take: 500 }],
      ['GET', '/v2/machine-policies', { skip: 500, take: 500 }],
    ])
    expect(result.machinePolicies).toHaveLength(501)
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getMachinePolicies()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('reads one policy', async () => {
    server = fakeApiServer({ status: 200, body: envelope(POLICY) })

    await expect(getMachinePolicy(3)).resolves.toEqual(POLICY)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/machine-policies/3' })
  })

  it('saves a new policy with POST and answers the created policy of a 201', async () => {
    const draft = { ...POLICY, id: undefined }
    server = fakeApiServer({ status: 201, body: envelope(POLICY, 201) })

    await expect(saveMachinePolicy({ machinePolicy: draft })).resolves.toEqual(POLICY)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/machine-policies', params: undefined, data: { machinePolicy: { spaceId: 1, name: 'Default' } } })
  })

  it('saves an existing policy with PUT on its route', async () => {
    server = fakeApiServer({ status: 200, body: envelope(POLICY) })

    await expect(saveMachinePolicy({ machinePolicy: POLICY })).resolves.toEqual(POLICY)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/machine-policies/3', params: undefined, data: { id: 3, machinePolicy: POLICY } })
  })

  it('rejects a failed save with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Name is required') })

    await expect(saveMachinePolicy({ machinePolicy: POLICY })).rejects.toMatchObject({ code: 400, message: 'Name is required' })
  })

  it('deletes with DELETE on the policy route', async () => {
    server = fakeApiServer({ status: 200, body: envelope(null) })

    await deleteMachinePolicy({ id: 3, spaceId: 1 })

    expect(server.sent[0]).toEqual({ method: 'DELETE', url: '/v2/machine-policies/3', params: undefined, data: undefined })
  })

  it('rejects a refused delete with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'The default policy cannot be deleted') })

    await expect(deleteMachinePolicy({ id: 3 })).rejects.toMatchObject({ code: 409, message: 'The default policy cannot be deleted' })
  })
})
