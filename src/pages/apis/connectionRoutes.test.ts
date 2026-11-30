import { beforeEach, describe, expect, it, vi } from 'vitest'
import { testEditedMachineConnection, testKubernetesApiConnection, testMachineConnection } from './machine'
import { testDeploymentAccount, testDeploymentAccountTargets, testDraftDeploymentAccount } from './deploymentAccount'

const post = vi.fn()

vi.mock('utils/request', async (importActual) => ({ ...(await importActual<typeof import('utils/request')>()), post: (...args: unknown[]) => post(...args) }))

describe('connection test routes', () => {
  beforeEach(() => {
    post.mockReset().mockResolvedValue({})
  })

  it('anEditedTarget_IsTestedOnItsOwnDraftRoute_NotTheNewTargetRoute', async () => {
    await testEditedMachineConnection(12, { clusterUrl: 'https://k' })

    expect(post).toHaveBeenCalledWith('/machines/12/test-connection/draft', { clusterUrl: 'https://k' }, expect.anything())
  })

  it('aNewTarget_AndASavedTarget_UseTheirOwnRoutes', async () => {
    await testKubernetesApiConnection({ machineName: 'k', spaceId: 1, roles: [], environmentIds: [], namespace: 'default', skipTlsVerification: false, resourceReferences: [] })
    await testMachineConnection(12)

    expect(post.mock.calls[0][0]).toBe('/machines/test-connection/kubernetes-api')
    expect(post.mock.calls[1][0]).toBe('/machines/12/test-connection')
  })

  it('accounts_AreTestedAsDraft_Saved_OrThroughTheirTargets', async () => {
    await testDraftDeploymentAccount({ spaceId: 1, accountType: 3, credentials: { token: 't' } })
    await testDeploymentAccount(6, {})
    await testDeploymentAccountTargets(6)

    expect(post.mock.calls.map((call) => call[0])).toEqual(['/deployment-accounts/test', '/deployment-accounts/6/test', '/deployment-accounts/6/test-targets'])
  })
})
