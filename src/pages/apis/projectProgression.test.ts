import { afterEach, describe, it, expect } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { deploymentDisplayDate, getProjectProgression } from './projectProgression'

// The Squid API serialises ReleaseProgressionDeploymentDto.CreatedDate / ReleaseLifecycleProgressionDto.CreatedDate as "createdDate".
describe('deploymentDisplayDate', () => {
  it('uses the completion time of a finished deployment', () => {
    expect(deploymentDisplayDate({ completedTime: '2026-11-16T15:38:00Z', createdDate: '2026-11-16T15:30:00Z' })).toBe('2026-11-16T15:38:00Z')
  })

  it('falls back to the created date of a deployment still running', () => {
    expect(deploymentDisplayDate({ completedTime: null, createdDate: '2026-11-16T15:30:00Z' })).toBe('2026-11-16T15:30:00Z')
  })

  it('reads the field name the API actually sends for a running deployment', () => {
    const fromApi = JSON.parse('{"deploymentId":1,"state":"Executing","createdDate":"2026-11-16T15:30:00Z","completedTime":null}')

    expect(deploymentDisplayDate(fromApi)).toBe('2026-11-16T15:30:00Z')
  })
})

describe('getProjectProgression (canonical route)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it("reads a project's progression", async () => {
    const progression = { environments: [], releases: [] }
    server = fakeApiServer({ status: 200, body: envelope(progression) })

    await expect(getProjectProgression(7)).resolves.toEqual(progression)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/projects/7/progression' })
  })

  it('rejects a missing project with the envelope error', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Project 7 not found') })

    await expect(getProjectProgression(7)).rejects.toMatchObject({ code: 404, message: 'Project 7 not found' })
  })
})
