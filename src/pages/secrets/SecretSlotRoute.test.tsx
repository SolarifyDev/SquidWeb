import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, useLocation } from 'react-router-dom'
import * as auth from 'utils/auth'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import App from 'components/App'

vi.mock('utils/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/auth')>()
  return { ...actual, isAuthenticated: vi.fn(() => false), getMustChangePassword: vi.fn(() => false) }
})

vi.mock('pages/signin', () => ({ default: () => <div>Sign-in page</div> }))
vi.mock('pages/secrets', () => ({ default: () => <div>Secret slot page</div> }))

let currentPath = ''

function LocationProbe() {
  const location = useLocation()
  currentPath = `${location.pathname}${location.search}`
  return null
}

function renderAt(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><App /><LocationProbe /></MemoryRouter>)
}

describe('the /secrets/:slotId route', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => {
    server?.restore()
    document.body.innerHTML = ''
  })

  it('sends a signed-out person to sign in and back to the same link', async () => {
    vi.mocked(auth.isAuthenticated).mockReturnValue(false)
    renderAt('/secrets/s1')

    expect(await screen.findByText('Sign-in page')).toBeInTheDocument()
    expect(currentPath).toBe(`/users/sign-in?redirect=${encodeURIComponent('/secrets/s1')}`)
  })

  it('shows the page on its own, without the space shell, to a signed-in person', async () => {
    vi.mocked(auth.isAuthenticated).mockReturnValue(true)
    server = fakeApiServer({ status: 200, body: envelope([]) })
    renderAt('/secrets/s1')

    expect(await screen.findByText('Secret slot page')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Space switcher' })).toBeNull()
    await waitFor(() => expect(currentPath).toBe('/secrets/s1'))
  })
})
