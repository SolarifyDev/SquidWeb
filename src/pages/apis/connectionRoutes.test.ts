import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { testEditedMachineConnection, testKubernetesApiConnection, testMachineConnection } from './machine'
import { testDeploymentAccount, testDeploymentAccountTargets, testDraftDeploymentAccount } from './deploymentAccount'

const RESULT = { success: true, cause: null, detail: 'ok' }

describe('connection test routes', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('anEditedTarget_IsTestedOnItsOwnDraftRoute_NotTheNewTargetRoute', async () => {
    server = fakeApiServer({ status: 200, body: envelope(RESULT) })

    await expect(testEditedMachineConnection(12, { clusterUrl: 'https://k' })).resolves.toEqual(RESULT)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/machines/12/connection-tests/draft', params: undefined, data: { clusterUrl: 'https://k' } })
  })

  it('aNewTarget_AndASavedTarget_UseTheirOwnRoutes', async () => {
    server = fakeApiServer({ status: 200, body: envelope(RESULT) })

    await testKubernetesApiConnection({ machineName: 'k', spaceId: 1, roles: [], environmentIds: [], namespace: 'default', skipTlsVerification: false, resourceReferences: [] })
    await testMachineConnection(12)

    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['POST /v2/machines/connection-tests/kubernetes-api', 'POST /v2/machines/12/connection-tests'])
  })

  it('accounts_AreTestedAsDraft_Saved_OrThroughTheirTargets', async () => {
    server = fakeApiServer({ status: 200, body: envelope(RESULT) })

    await testDraftDeploymentAccount({ spaceId: 1, accountType: 3, credentials: { token: 't' } })
    await testDeploymentAccount(6, {})
    await testDeploymentAccountTargets(6)

    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['POST /v2/deployment-accounts/connection-tests', 'POST /v2/deployment-accounts/6/connection-tests', 'POST /deployment-accounts/6/test-targets'])
  })

  it('aRefusedTest_RejectsWithTheEnvelopeError', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(testMachineConnection(12)).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })
})
