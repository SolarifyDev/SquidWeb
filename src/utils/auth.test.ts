import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAuthToken, handleUnauthorizedSession, setAuthSession } from './auth'
import { fakeLocalStorage } from './fakeLocalStorage'

describe('a 401 answer', () => {
  const assign = vi.fn()

  beforeEach(() => {
    fakeLocalStorage()
    vi.spyOn(window.location, 'assign').mockImplementation(assign)
    setAuthSession('current')
  })

  afterEach(() => {
    assign.mockClear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it.each([
    ['the sign-in this browser holds', 'Bearer current'],
    ['a request that carried none', undefined],
  ])('ends the session when it refused %s', (_, refused) => {
    handleUnauthorizedSession(refused)

    expect(getAuthToken()).toBeNull()
    expect(assign).toHaveBeenCalledTimes(1)
    expect(assign.mock.calls[0][0]).toMatch(/^\/users\/sign-in\?redirect=/)
  })

  it('ends nothing when it refused a sign-in that a password change has replaced since', () => {
    handleUnauthorizedSession('Bearer before-the-change')

    expect(getAuthToken()).toBe('current')
    expect(assign).not.toHaveBeenCalled()
  })
})
