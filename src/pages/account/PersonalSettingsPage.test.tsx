import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import * as apiKeys from 'pages/apis/apiKey'
import { getAuthToken, setAuthSession } from 'utils/auth'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { fakeLocalStorage } from 'utils/fakeLocalStorage'
import PersonalSettingsPage from './PersonalSettingsPage'

vi.mock('pages/apis/account', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/account')>()
  return { ...actual, getCurrentUser: vi.fn().mockResolvedValue({ id: 1, userName: 'admin', displayName: 'Admin', isSystem: false }) }
})

vi.mock('./TwoFactorSection', () => ({ TwoFactorSection: ({ userName }: { userName: string }) => <div>{`2fa section for ${userName}`}</div> }))

vi.mock('pages/apis/apiKey', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/apiKey')>()
  return { ...actual, listApiKeys: vi.fn(), createApiKey: vi.fn(), deleteApiKey: vi.fn() }
})

vi.mock('./myComputer/MyComputerSection', () => ({ MyComputerSection: () => <div>my computers here</div> }))

describe('AI Agent', () => {
  it('isASectionOfThePersonalSettingsAndNotOfAdministration', async () => {
    render(<MemoryRouter initialEntries={['/users/me?tab=my-computer']}><PersonalSettingsPage /></MemoryRouter>)

    expect(await screen.findByText('my computers here')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'AI Agent' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'AI Agent' })).toBeInTheDocument()
  })
})

describe('My API Keys', () => {
  afterEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('lists the signed-in user\'s keys through the me routes, with create', async () => {
    vi.mocked(apiKeys.listApiKeys).mockResolvedValue({ items: [], totalCount: 0 })
    render(<MemoryRouter initialEntries={['/users/me?tab=api-keys']}><PersonalSettingsPage /></MemoryRouter>)

    expect(await screen.findByText('No API keys created yet.')).toBeInTheDocument()
    expect(screen.getByText(/connect automated tools to Squid, in place of a username and password/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'automated tools' })).toBeNull()
    expect(document.querySelector('a[href*="ExternalToolOctoTools"]')).toBeNull()
    expect(screen.getByRole('button', { name: 'New API Key' })).toBeInTheDocument()
    await waitFor(() => expect(apiKeys.listApiKeys).toHaveBeenCalledWith(apiKeys.MY_API_KEYS, { skip: 0, take: 30 }, {}))
  })
})

describe('My Logins', () => {
  afterEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('replaces the LDAP placeholder with the real two-factor authentication section', async () => {
    render(<MemoryRouter initialEntries={['/users/me?tab=logins']}><PersonalSettingsPage /></MemoryRouter>)

    expect(await screen.findByText('2fa section for admin')).toBeInTheDocument()
    expect(screen.queryByText('LDAP')).toBeNull()
  })
})

describe('changing the password', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => {
    server.restore()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('says when the current password is wrong, and leaves the dialog open and the person signed in', async () => {
    fakeLocalStorage()
    setAuthSession('signed-in')
    server = fakeApiServer({ status: 401, body: envelope(null, 401, 'Current password is incorrect') })
    render(<MemoryRouter initialEntries={['/users/me']}><PersonalSettingsPage /></MemoryRouter>)

    fireEvent.click(await screen.findByRole('button', { name: 'Change password' }))
    fireEvent.change(await screen.findByPlaceholderText('Enter current password'), { target: { value: 'mistyped' } })
    fireEvent.change(screen.getByPlaceholderText('At least 6 characters'), { target: { value: 'chosen-1' } })
    fireEvent.change(screen.getByPlaceholderText('Re-enter new password'), { target: { value: 'chosen-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Enter current password')).toHaveValue('mistyped')
    expect(server.sent).toMatchObject([{ method: 'POST', url: '/v2/users/1/password' }])
    expect(getAuthToken()).toBe('signed-in')
  })
})
