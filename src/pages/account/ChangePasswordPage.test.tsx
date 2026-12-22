import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { fakeLocalStorage } from 'utils/fakeLocalStorage'
import { getAuthToken, getMustChangePassword, setAuthSession } from 'utils/auth'
import ChangePasswordPage from './ChangePasswordPage'

const enter = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('the change a person must make after their password was reset', () => {
  let server: ReturnType<typeof fakeApiServer>

  beforeEach(() => {
    fakeLocalStorage()
    setAuthSession('given-by-admin', { id: 7, userName: 'alice', displayName: 'Alice' }, { mustChangePassword: true })
  })

  afterEach(() => {
    server.restore()
    vi.unstubAllGlobals()
  })

  it('carries on to where they were going, signed in with the sign-in the change answers', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ accessToken: 'renewed', expiresAtUtc: '2099-01-01T00:00:00Z' }) })
    render(
      <MemoryRouter initialEntries={['/users/change-password?redirect=/projects']}>
        <Routes>
          <Route path="/users/change-password" element={<ChangePasswordPage />} />
          <Route path="/projects" element={<div>their projects</div>} />
        </Routes>
      </MemoryRouter>,
    )

    enter('Current password', 'temporary')
    enter('New password', 'chosen-1')
    enter('Confirm new password', 'chosen-1')
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))

    expect(await screen.findByText('their projects')).toBeInTheDocument()
    expect(server.sent).toEqual([{ method: 'POST', url: '/v2/users/7/password', params: undefined, data: { userId: 7, currentPassword: 'temporary', newPassword: 'chosen-1' } }])
    expect(getAuthToken()).toBe('renewed')
    expect(getMustChangePassword()).toBe(false)
  })
})
