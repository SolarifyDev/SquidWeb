import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createDeploymentAccount, deleteDeploymentAccount, getDeploymentAccounts, updateDeploymentAccount, type DeploymentAccountDto } from './deploymentAccount'

const ACCOUNT = { id: 6, name: 'Cluster token' } as unknown as DeploymentAccountDto

describe('deploymentAccount api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists a page by skip/take and answers the legacy { count, deploymentAccounts } shape', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [ACCOUNT], totalCount: 1 }) })

    await expect(getDeploymentAccounts({ pageIndex: 2, pageSize: 20, spaceId: 1 })).resolves.toEqual({ count: 1, deploymentAccounts: [ACCOUNT] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/deployment-accounts', params: { spaceId: 1, skip: 20, take: 20 }, data: undefined }])
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getDeploymentAccounts()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('creates with POST and answers the created account of a 201', async () => {
    const command = { spaceId: 1, name: 'Cluster token', accountType: 3, credentials: { token: 't' }, environmentIds: [] } as unknown as Parameters<typeof createDeploymentAccount>[0]
    server = fakeApiServer({ status: 201, body: envelope({ deploymentAccount: ACCOUNT }, 201) })

    await expect(createDeploymentAccount(command)).resolves.toEqual(ACCOUNT)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/deployment-accounts', params: undefined, data: command })
  })

  it('updates with PUT on the account route', async () => {
    const command = { id: 6, spaceId: 1, name: 'Cluster token' } as unknown as Parameters<typeof updateDeploymentAccount>[0]
    server = fakeApiServer({ status: 200, body: envelope({ deploymentAccount: ACCOUNT }) })

    await expect(updateDeploymentAccount(command)).resolves.toEqual(ACCOUNT)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/deployment-accounts/6', params: undefined, data: command })
  })

  it('rejects a failed update with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Name in use') })

    await expect(updateDeploymentAccount({ id: 6, spaceId: 1 } as unknown as Parameters<typeof updateDeploymentAccount>[0])).rejects.toMatchObject({ code: 409, message: 'Name in use' })
  })

  it.each([
    [{ id: 6, spaceId: 1 }, ['DELETE /v2/deployment-accounts/6']],
    [{ ids: [6, 7], spaceId: 1 }, ['DELETE /v2/deployment-accounts/6', 'DELETE /v2/deployment-accounts/7']],
  ])('deletes each id with DELETE: %j', async (command, expected) => {
    server = fakeApiServer({ status: 200, body: envelope({ failIds: [] }) })

    await expect(deleteDeploymentAccount(command)).resolves.toEqual({ failIds: [] })
    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(expected)
  })

  it('rejects a delete refused for another reason', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Account in use') })

    await expect(deleteDeploymentAccount({ id: 6, spaceId: 1 })).rejects.toMatchObject({ code: 409, message: 'Account in use' })
  })
})
