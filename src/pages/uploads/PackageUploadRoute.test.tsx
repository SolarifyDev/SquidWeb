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
vi.mock('pages/uploads', () => ({ default: () => <div>Package upload page</div> }))

let currentPath = ''

function LocationProbe() {
  const location = useLocation()
  currentPath = `${location.pathname}${location.search}`
  return null
}

const TICKET = 'squ1.eyJ2IjoxfQ.c2lnbmF0dXJl'

function renderAt(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><App /><LocationProbe /></MemoryRouter>)
}

describe('the /uploads/:ticket route', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => {
    server?.restore()
    document.body.innerHTML = ''
  })

  it('shows the page to a signed-out person, without sending them to sign in (the ticket is the credential)', async () => {
    vi.mocked(auth.isAuthenticated).mockReturnValue(false)
    renderAt(`/uploads/${TICKET}`)

    expect(await screen.findByText('Package upload page')).toBeInTheDocument()
    expect(screen.queryByText('Sign-in page')).toBeNull()
    await waitFor(() => expect(currentPath).toBe(`/uploads/${TICKET}`))
  })

  it('shows the page on its own, without the space shell, to a signed-in person', async () => {
    vi.mocked(auth.isAuthenticated).mockReturnValue(true)
    server = fakeApiServer({ status: 200, body: envelope([]) })
    renderAt(`/uploads/${TICKET}`)

    expect(await screen.findByText('Package upload page')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Space switcher' })).toBeNull()
  })
})
