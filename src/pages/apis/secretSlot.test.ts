import { afterEach, describe, expect, it } from 'vitest'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { SecretSlotUnreachableError, getSecretSlot, revealSecretSlotValue, saveSecretSlotValue } from './secretSlot'

const SLOT = { id: 'a/b', spaceId: 1, label: 'Key', purpose: null, target: 'host', state: 1, createdDate: '2026-12-06T00:00:00Z', expiresAt: '2026-12-06T01:00:00Z', filledDate: null }
const VALUE = 'hunter2-secret'

describe('secretSlot api', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => {
    server?.restore()
    window.history.replaceState(null, '', '/')
  })

  it('reads the slot fresh every time, with the id escaped into the path', async () => {
    server = fakeApiServer({ status: 200, body: envelope(SLOT) })

    await expect(getSecretSlot('a/b')).resolves.toEqual(SLOT)
    await getSecretSlot('a/b')

    expect(server.sent.map((request) => `${request.method} ${request.url}`)).toEqual(['GET /v2/secret-slots/a%2Fb', 'GET /v2/secret-slots/a%2Fb'])
  })

  it('puts only the value in the body, even with a current space', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ ...SLOT, state: 2 }) })
    window.history.replaceState(null, '', '/Spaces-3/projects')

    await expect(saveSecretSlotValue('s1', VALUE)).resolves.toMatchObject({ state: 2 })

    expect(server.sent).toEqual([{ method: 'PUT', url: '/v2/secret-slots/s1/value', params: undefined, data: { value: VALUE } }])
  })

  it('passes the server refusal on as the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: { ...envelope(null, 409, 'This secret slot expired or was already used'), errorKind: 'SecretSlotClosed' } })

    await expect(saveSecretSlotValue('s1', VALUE)).rejects.toMatchObject({ status: 409, raw: { errorKind: 'SecretSlotClosed' } })
  })

  it('drops the request (and the value in it) from a transport failure', async () => {
    server = fakeApiServer({ status: 0, body: undefined })

    const error = await saveSecretSlotValue('s1', VALUE).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(SecretSlotUnreachableError)
    expect(Object.values(error as object).map(String).join(' ')).not.toContain(VALUE)
    expect(JSON.stringify(error)).not.toContain(VALUE)
    expect(String((error as Error).stack)).not.toContain(VALUE)
  })

  it('reveals with an empty body, even with a current space, and answers the slot with its value', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ slot: { ...SLOT, kind: 2, state: 3 }, value: VALUE }) })
    window.history.replaceState(null, '', '/Spaces-3/projects')

    await expect(revealSecretSlotValue('a/b')).resolves.toEqual({ slot: { ...SLOT, kind: 2, state: 3 }, value: VALUE })

    expect(server.sent).toEqual([{ method: 'POST', url: '/v2/secret-slots/a%2Fb/reveal', params: undefined, data: {} }])
  })

  it('passes a closed reveal on as the envelope error', async () => {
    server = fakeApiServer({ status: 409, body: { ...envelope(null, 409, 'This value was already shown once'), errorKind: 'SecretRevealClosed' } })

    await expect(revealSecretSlotValue('s1')).rejects.toMatchObject({ status: 409, raw: { errorKind: 'SecretRevealClosed' } })
  })

  it('drops the request from a reveal that fails in transit', async () => {
    server = fakeApiServer({ status: 0, body: undefined })

    await expect(revealSecretSlotValue('s1')).rejects.toBeInstanceOf(SecretSlotUnreachableError)
  })
})
