import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import * as apiKeys from 'pages/apis/apiKey'
import * as mfaApi from 'pages/apis/mfa'
import * as users from 'pages/apis/user'
import { ApiError } from 'utils/request'
import { UsersSettings } from './UsersSettings'

vi.mock('pages/apis/user', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/user')>()
  return { ...actual, getUsers: vi.fn(), createUser: vi.fn() }
})

vi.mock('pages/apis/apiKey', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/apiKey')>()
  return { ...actual, listApiKeys: vi.fn(), createApiKey: vi.fn(), deleteApiKey: vi.fn() }
})

vi.mock('pages/apis/team', () => ({ getTeams: vi.fn().mockResolvedValue({ teams: [] }), getTeamMembers: vi.fn().mockResolvedValue({ members: [] }) }))
vi.mock('pages/apis/account', () => ({ changePassword: vi.fn(), updateUserStatus: vi.fn() }))
vi.mock('pages/apis/mfa', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/mfa')>()
  return { ...actual, resetUserMfa: vi.fn() }
})
vi.mock('utils/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/auth')>()
  return { ...actual, getAuthUser: () => ({ id: 1, userName: 'admin', displayName: 'Admin' }) }
})

const ALICE: users.UserDto = { id: 7, userName: 'alice', displayName: 'Alice', isService: false }
const BOT: users.UserDto = { id: 9, userName: 'deploy-bot', displayName: 'Deploy Bot', isService: true }

const BOT_KEY: apiKeys.ApiKeyItem = {
  id: 5,
  ownerUserId: 9,
  ownerDisplayName: 'Deploy Bot',
  ownerIsServiceAccount: true,
  purpose: 'Nightly deploy',
  hint: 'API-ZZ99',
  kind: apiKeys.API_KEY_KIND_USER,
  createdDate: '2026-11-01T00:00:00Z',
  expiresAt: null,
  lastUsedAt: null,
  isExpired: false,
}

function renderAt(path: string, canEdit = true) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <UsersSettings spaceId="Spaces-1" canView canEdit={canEdit} canResetPassword={canEdit} />
    </MemoryRouter>,
  )
}

async function openApiKeysPanel() {
  fireEvent.click(await screen.findByRole('button', { name: 'Expand API Keys' }))
}

async function openAddUser() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add User' }))
  const heading = await screen.findByText('Add User', { selector: '.ant-modal-title' })
  return within(heading.closest('.ant-modal') as HTMLElement)
}

describe('UsersSettings service accounts and API keys', () => {
  beforeEach(() => {
    vi.mocked(users.getUsers).mockResolvedValue({ users: [ALICE, BOT] })
    vi.mocked(users.createUser).mockResolvedValue(BOT)
    vi.mocked(apiKeys.listApiKeys).mockResolvedValue({ items: [BOT_KEY], totalCount: 1 })
  })

  afterEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('tags service accounts in the list', async () => {
    renderAt('/Spaces-1/settings/users')
    await screen.findByText('Deploy Bot')

    expect(screen.getByText('Deploy Bot').closest('li')).toHaveTextContent('Service account')
    expect(screen.getByText('Alice').closest('li')).not.toHaveTextContent('Service account')
  })

  it('creates a service account without a password', async () => {
    renderAt('/Spaces-1/settings/users')
    const dialog = await openAddUser()

    fireEvent.click(dialog.getByLabelText('Service account'))
    expect(dialog.queryByText('Password')).toBeNull()
    expect(dialog.getByText(/A service account cannot sign in/)).toBeInTheDocument()

    fireEvent.change(dialog.getByPlaceholderText('new.user'), { target: { value: 'deploy-bot' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Create' }))

    await waitFor(() => expect(users.createUser).toHaveBeenCalledWith({ userName: 'deploy-bot', displayName: 'deploy-bot', password: '', isService: true }))
  })

  it('creates a person with a password as before', async () => {
    renderAt('/Spaces-1/settings/users')
    const dialog = await openAddUser()

    fireEvent.change(dialog.getByPlaceholderText('new.user'), { target: { value: 'bob' } })
    fireEvent.change(dialog.getByPlaceholderText('New User'), { target: { value: 'Bob' } })
    fireEvent.change(dialog.getByPlaceholderText('••••••••'), { target: { value: 'secret1' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Create' }))

    await waitFor(() => expect(users.createUser).toHaveBeenCalledWith({ userName: 'bob', displayName: 'Bob', password: 'secret1', isService: false }))
  })

  it("shows a service account's keys and lets a UserEdit holder create one for it", async () => {
    renderAt('/Spaces-1/settings/users/Users-9')
    await screen.findByRole('heading', { name: 'Deploy Bot' })
    expect(screen.getByRole('heading', { name: 'Deploy Bot' }).parentElement).toHaveTextContent('Service account')

    await openApiKeysPanel()

    expect(await screen.findByText('Nightly deploy')).toBeInTheDocument()
    expect(apiKeys.listApiKeys).toHaveBeenCalledWith({ scope: 'user', userId: 9 }, { skip: 0, take: 30 }, {})
    expect(screen.getByRole('button', { name: 'New API Key' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete Nightly deploy' })).toBeInTheDocument()
  })

  it("offers no create for a person's keys, only delete", async () => {
    vi.mocked(apiKeys.listApiKeys).mockResolvedValue({ items: [{ ...BOT_KEY, ownerUserId: 7, ownerIsServiceAccount: false, purpose: 'Laptop' }], totalCount: 1 })
    renderAt('/Spaces-1/settings/users/Users-7')
    await openApiKeysPanel()

    expect(await screen.findByText('Laptop')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New API Key' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Delete Laptop' })).toBeInTheDocument()
  })

  it('offers neither create nor delete without UserEdit', async () => {
    renderAt('/Spaces-1/settings/users/Users-9', false)
    await openApiKeysPanel()

    expect(await screen.findByText('Nightly deploy')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New API Key' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Delete / })).toBeNull()
  })
})

describe('UsersSettings admin 2FA reset', () => {
  const ADMIN_SELF: users.UserDto = { id: 1, userName: 'admin', displayName: 'Admin', isService: false, isSystem: false, twoFactorEnabled: true }
  const SYSTEM_USER: users.UserDto = { id: 2, userName: 'system', displayName: 'System', isService: false, isSystem: true, twoFactorEnabled: false }
  const ALICE_ENROLLED: users.UserDto = { ...ALICE, twoFactorEnabled: true }
  const BOB_UNENROLLED: users.UserDto = { id: 8, userName: 'bob', displayName: 'Bob', isService: false, isSystem: false, twoFactorEnabled: false }

  beforeEach(() => {
    vi.mocked(users.getUsers).mockResolvedValue({ users: [ADMIN_SELF, ALICE_ENROLLED, BOB_UNENROLLED, BOT, SYSTEM_USER] })
    vi.mocked(apiKeys.listApiKeys).mockResolvedValue({ items: [], totalCount: 0 })
  })

  afterEach(() => {
    vi.clearAllMocks()
    document.body.innerHTML = ''
  })

  it('displays 2FA status badges for interactive users in the Users list and omits them for service/system accounts', async () => {
    renderAt('/Spaces-1/settings/users', true)

    const aliceRow = (await screen.findByText('Alice')).closest('li') as HTMLElement
    expect(within(aliceRow).getByText('2FA Enabled')).toBeInTheDocument()

    const bobRow = screen.getByText('Bob').closest('li') as HTMLElement
    expect(within(bobRow).getByText('No 2FA')).toBeInTheDocument()

    const botRow = screen.getByText('Deploy Bot').closest('li') as HTMLElement
    expect(within(botRow).queryByText('2FA Enabled')).toBeNull()
    expect(within(botRow).queryByText('No 2FA')).toBeNull()
  })

  it('shows Reset 2FA for enrolled interactive users with UserEdit, submits operator TOTP, and refreshes status', async () => {
    vi.mocked(mfaApi.resetUserMfa).mockResolvedValueOnce()
    vi.mocked(users.getUsers)
      .mockResolvedValueOnce({ users: [ADMIN_SELF, ALICE_ENROLLED, BOB_UNENROLLED, BOT, SYSTEM_USER] })
      .mockResolvedValueOnce({ users: [ADMIN_SELF, { ...ALICE_ENROLLED, twoFactorEnabled: false }, BOB_UNENROLLED, BOT, SYSTEM_USER] })

    renderAt('/Spaces-1/settings/users/Users-7', true)
    await screen.findByRole('heading', { name: 'Alice' })
    expect(screen.getByText('2FA Enabled')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Reset 2FA' }))
    const heading = await screen.findByText('Reset Two-Factor Authentication')
    const dialog = within(heading.closest('.ant-modal') as HTMLElement)

    fireEvent.change(dialog.getByLabelText('Your 6-digit authenticator code'), { target: { value: '123456' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Reset 2FA' }))

    await waitFor(() => expect(mfaApi.resetUserMfa).toHaveBeenCalledWith(7, { operatorVerificationCode: '123456' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reset 2FA' })).toBeNull())
    expect(await screen.findByText('No 2FA')).toBeInTheDocument()
  })

  it('guides the operator to Personal Settings when reset fails with MfaNotEnrolled', async () => {
    vi.mocked(mfaApi.resetUserMfa).mockRejectedValueOnce(
      new ApiError('Operator not enrolled', 409, 409, { code: 409, errorKind: 'MfaNotEnrolled' }),
    )

    renderAt('/Spaces-1/settings/users/Users-7', true)
    await screen.findByRole('heading', { name: 'Alice' })

    fireEvent.click(screen.getByRole('button', { name: 'Reset 2FA' }))
    const heading = await screen.findByText('Reset Two-Factor Authentication')
    const dialog = within(heading.closest('.ant-modal') as HTMLElement)

    fireEvent.change(dialog.getByLabelText('Your 6-digit authenticator code'), { target: { value: '123456' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Reset 2FA' }))

    expect(await dialog.findByRole('link', { name: /Manage 2FA in Personal Settings/i })).toHaveAttribute('href', '/users/me?tab=logins')
  })

  it('hides Reset 2FA for self, unenrolled users, service accounts, system users, and callers without UserEdit', async () => {
    const selfRender = renderAt('/Spaces-1/settings/users/Users-1', true)
    await screen.findByRole('heading', { name: 'Admin' })
    expect(screen.queryByRole('button', { name: 'Reset 2FA' })).toBeNull()
    selfRender.unmount()

    const unenrolledRender = renderAt('/Spaces-1/settings/users/Users-8', true)
    await screen.findByRole('heading', { name: 'Bob' })
    expect(screen.getByText('No 2FA')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset 2FA' })).toBeNull()
    unenrolledRender.unmount()

    const first = renderAt('/Spaces-1/settings/users/Users-9', true)
    await screen.findByRole('heading', { name: 'Deploy Bot' })
    expect(screen.queryByRole('button', { name: 'Reset 2FA' })).toBeNull()
    first.unmount()

    const second = renderAt('/Spaces-1/settings/users/Users-2', true)
    await screen.findByRole('heading', { name: 'System' })
    expect(screen.queryByRole('button', { name: 'Reset 2FA' })).toBeNull()
    second.unmount()

    renderAt('/Spaces-1/settings/users/Users-7', false)
    await screen.findByRole('heading', { name: 'Alice' })
    expect(screen.queryByRole('button', { name: 'Reset 2FA' })).toBeNull()
  })

  it('shows AdministerSystem permission message when resetting another admin fails with 403', async () => {
    vi.mocked(mfaApi.resetUserMfa).mockRejectedValueOnce(
      new ApiError('Permission denied', 403, 403, { code: 403, msg: 'Permission denied', missingPermission: 'AdministerSystem' }),
    )

    renderAt('/Spaces-1/settings/users/Users-7', true)
    await screen.findByRole('heading', { name: 'Alice' })

    fireEvent.click(screen.getByRole('button', { name: 'Reset 2FA' }))
    const heading = await screen.findByText('Reset Two-Factor Authentication')
    const dialog = within(heading.closest('.ant-modal') as HTMLElement)

    fireEvent.change(dialog.getByLabelText('Your 6-digit authenticator code'), { target: { value: '123456' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Reset 2FA' }))

    expect(await dialog.findByText(/requires the AdministerSystem permission/i)).toBeInTheDocument()
  })

  it('keeps Reset 2FA available for interactive users when an older backend omits twoFactorEnabled', async () => {
    vi.mocked(users.getUsers).mockResolvedValueOnce({
      users: [ADMIN_SELF, { id: 7, userName: 'alice', displayName: 'Alice', isService: false, isSystem: false }],
    })

    renderAt('/Spaces-1/settings/users/Users-7', true)
    await screen.findByRole('heading', { name: 'Alice' })
    expect(screen.getByRole('button', { name: 'Reset 2FA' })).toBeInTheDocument()
    expect(screen.queryByText('2FA Enabled')).toBeNull()
    expect(screen.queryByText('No 2FA')).toBeNull()
  })
})
