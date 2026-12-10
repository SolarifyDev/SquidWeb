import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { CreateVariableSet, GetVariableSet, GetVariableSets, UpdateVariableSet, VariableSetOwnerType, type VariableSetDto } from './variableSet'

const SET = { id: 9, ownerId: 7, ownerType: VariableSetOwnerType.LibraryVariableSet, spaceId: 1, name: 'Shared', description: '', variables: [] } as unknown as VariableSetDto
const COMMAND = { ownerId: 7, ownerType: VariableSetOwnerType.LibraryVariableSet, spaceId: 1, Name: 'Shared', Description: '', variables: [] }

describe('variableSet api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it('lists by skip/take with the owner filters and answers the legacy { count, variableSets } shape', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [SET], totalCount: 1 }) })

    await expect(GetVariableSets({ pageIndex: 1, pageSize: 1000, ownerType: VariableSetOwnerType.LibraryVariableSet, ownerId: 7, spaceId: 1 })).resolves.toEqual({ count: 1, variableSets: [SET] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/variable-sets', params: { ownerType: VariableSetOwnerType.LibraryVariableSet, ownerId: 7, spaceId: 1, skip: 0, take: 500 }, data: undefined }])
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(GetVariableSets()).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('reads one set and normalizes it', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ variableSet: SET }) })

    await expect(GetVariableSet(9)).resolves.toMatchObject({ id: 9, name: 'Shared', variables: [] })
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/variable-sets/9' })
  })

  it('rejects a missing set with the envelope error', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Variable set 9 not found') })

    await expect(GetVariableSet(9)).rejects.toMatchObject({ code: 404, message: 'Variable set 9 not found' })
  })

  it('creates with POST and answers the created set of a 201', async () => {
    server = fakeApiServer({ status: 201, body: envelope({ variableSet: SET }, 201) })

    await expect(CreateVariableSet(COMMAND)).resolves.toMatchObject({ id: 9, name: 'Shared' })
    expect(server.sent[0]).toEqual({ method: 'POST', url: '/v2/variable-sets', params: undefined, data: COMMAND })
  })

  it('updates with PUT on the set route', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ variableSet: SET }) })

    await expect(UpdateVariableSet({ id: 9, ...COMMAND })).resolves.toMatchObject({ id: 9 })
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/variable-sets/9', params: undefined, data: { id: 9, ...COMMAND } })
  })

  it('rejects a save over a newer version with the 409 envelope error', async () => {
    server = fakeApiServer({ status: 409, body: envelope(null, 409, 'The variable set was changed') })

    await expect(UpdateVariableSet({ id: 9, ...COMMAND })).rejects.toMatchObject({ code: 409, message: 'The variable set was changed' })
  })
})
