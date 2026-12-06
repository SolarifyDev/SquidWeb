import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { createUserRole, deleteUserRole, getUserRole, getUserRoles, updateUserRole, type UserRoleDto } from './userRole'

const ROLE = { id: 3, name: 'Deployer', description: '', isBuiltIn: false, permissions: ['DeploymentCreate'], canApplyAtSpaceLevel: true, canApplyAtSystemLevel: false } as UserRoleDto

describe('userRole api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('reads every role and answers the legacy array', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [ROLE], totalCount: 1 }) })

    await expect(getUserRoles()).resolves.toEqual([ROLE])
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/user-roles', params: { skip: 0, take: 500 }, data: undefined }])
  })

  it('reads one role', async () => {
    server = fakeApiServer({ status: 200, body: envelope(ROLE) })

    await expect(getUserRole(3)).resolves.toEqual(ROLE)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/user-roles/3' })
  })

  it('rejects a missing role with the envelope error', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'User role 3 not found') })

    await expect(getUserRole(3)).rejects.toMatchObject({ code: 404, message: 'User role 3 not found' })
  })

  it('creates with POST and answers the created role of a 201', async () => {
    const command = { name: 'Deployer', description: '', permissions: ['DeploymentCreate'] }
    server = fakeApiServer({ status: 201, body: envelope(ROLE, 201) })

    await expect(createUserRole(command)).resolves.toEqual(ROLE)
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/user-roles', params: undefined, data: command })
  })

  it('updates with PUT on the role route', async () => {
    const command = { id: 3, name: 'Deployer', description: 'x', permissions: [] }
    server = fakeApiServer({ status: 200, body: envelope(ROLE) })

    await expect(updateUserRole(command)).resolves.toEqual(ROLE)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/user-roles/3', params: undefined, data: command })
  })

  it('deletes with DELETE on the role route', async () => {
    server = fakeApiServer({ status: 200, body: envelope(null) })

    await deleteUserRole({ id: 3 })

    expect(server.sent[0]).toEqual({ method: 'DELETE', url: '/v2/user-roles/3', params: undefined, data: undefined })
  })

  it('rejects a refused delete with the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'Built-in roles cannot be deleted') })

    await expect(deleteUserRole({ id: 3 })).rejects.toMatchObject({ code: 409, message: 'Built-in roles cannot be deleted' })
  })
})
