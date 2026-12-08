import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { getDeploymentSettings, saveDeploymentSettings, type DeploymentSettingsDto } from './deploymentSettings'

const SETTINGS: DeploymentSettingsDto = { transientDeploymentTargets: { unavailableDeploymentTargets: 'SkipAndContinue', unhealthyDeploymentTargets: 'Exclude' } }

describe('deploymentSettings api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it("reads a project's settings", async () => {
    server = fakeApiServer({ status: 200, body: envelope(SETTINGS) })

    await expect(getDeploymentSettings(7)).resolves.toEqual(SETTINGS)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/projects/7/deployment-settings' })
  })

  it('saves with PUT and the same body', async () => {
    server = fakeApiServer({ status: 200, body: envelope(SETTINGS) })

    await expect(saveDeploymentSettings(7, SETTINGS)).resolves.toEqual(SETTINGS)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/projects/7/deployment-settings', params: undefined, data: { projectId: 7, deploymentSettings: SETTINGS } })
  })

  it('rejects a refused save with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(saveDeploymentSettings(7, SETTINGS)).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })
})
