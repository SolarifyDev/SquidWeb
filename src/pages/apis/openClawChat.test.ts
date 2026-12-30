import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeLocalStorage } from 'utils/fakeLocalStorage'
import { handleUnauthorizedSession, setAuthSession } from 'utils/auth'
import { streamOpenClawDirectChat } from './openClawChat'

vi.mock('utils/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/auth')>()
  return { ...actual, handleUnauthorizedSession: vi.fn() }
})

type Request = Parameters<typeof streamOpenClawDirectChat>[0]
type Options = Parameters<typeof streamOpenClawDirectChat>[1]

describe('streamOpenClawDirectChat', () => {
  beforeEach(() => fakeLocalStorage())

  afterEach(() => {
    vi.mocked(handleUnauthorizedSession).mockClear()
    vi.unstubAllGlobals()
  })

  it('names the sign-in it was refused with, whatever the browser holds by then', async () => {
    setAuthSession('sent-with')
    vi.stubGlobal('fetch', async () => {
      setAuthSession('renewed')
      return { status: 401 }
    })

    await streamOpenClawDirectChat({} as Request, {} as Options)

    expect(handleUnauthorizedSession).toHaveBeenCalledWith('Bearer sent-with')
  })
})
