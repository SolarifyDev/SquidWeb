import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import * as mfaApi from 'pages/apis/mfa'
import * as spaceApi from 'pages/apis/space'
import * as teamApi from 'pages/apis/team'
import * as userApi from 'pages/apis/user'
import { ApiError } from 'utils/request'
import { AuthenticationSettings } from './AuthenticationSettings'

vi.mock('pages/apis/mfa', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/mfa')>()
  return {
    ...actual,
    getAuthenticationSettings: vi.fn(),
    updateAuthenticationSettings: vi.fn(),
    startMyMfaEnrollment: vi.fn(),
    confirmMyMfaEnrollment: vi.fn(),
  }
})

vi.mock('pages/apis/user', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/user')>()
  return {
    ...actual,
    getUsers: vi.fn(),
  }
})

vi.mock('pages/apis/team', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/team')>()
  return {
    ...actual,
    getTeams: vi.fn(),
    getTeamMembers: vi.fn(),
  }
})

vi.mock('pages/apis/space', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/space')>()
  return {
    ...actual,
    getSpaces: vi.fn(),
  }
})

const READY_SETTINGS: mfaApi.AuthenticationSettingsDto = {
  requireTwoFactor: false,
  twoFactorPolicyVersion: 0,
  twoFactorEnforcedAt: null,
  masterKeyReady: true,
  callerMfaEnabled: true,
  enrolledUserCount: 3,
  totalInteractiveUserCount: 10,
  supportedFactorTypes: ['totp'],
  includedUserIds: [],
  excludedUserIds: [],
}

const DEMO_USERS: userApi.UserDto[] = [
  { id: 1, userName: 'admin', displayName: 'Admin', isSystem: false, isService: false, isDisabled: false },
  { id: 2, userName: 'alice', displayName: 'Alice Chen', isSystem: false, isService: false, isDisabled: false },
  { id: 3, userName: 'bob', displayName: 'Bob Lin', isSystem: false, isService: false, isDisabled: false },
  { id: 4, userName: 'carol', displayName: 'Carol Old', isSystem: false, isService: false, isDisabled: true },
  { id: 5, userName: 'deploy-bot', displayName: 'Deploy Bot', isSystem: false, isService: true, isDisabled: false },
  { id: 6, userName: 'system', displayName: 'System', isSystem: true, isService: false, isDisabled: false },
]

const DEMO_TEAMS: teamApi.TeamDto[] = [
  { id: 10, name: 'Platform', description: 'Platform team', spaceId: 1 },
  { id: 20, name: 'Administrators', description: 'Built-in', spaceId: 0, isBuiltIn: true },
]

function renderPage() {
  return render(
    <MemoryRouter>
      <AuthenticationSettings />
    </MemoryRouter>,
  )
}

async function selectOverrideTab(target: 'include' | 'exclude') {
  const tabName = target === 'include' ? /Always require \(Include\)/i : /Always exempt \(Exclude\)/i
  fireEvent.click(screen.getByRole('tab', { name: tabName }))
}

async function openAndSelectTeam(target: 'include' | 'exclude', teamName: string) {
  await selectOverrideTab(target)
  const buttonName = target === 'include' ? 'Add from Team to Include list' : 'Add from Team to Exclude list'
  fireEvent.click(screen.getByRole('button', { name: buttonName }))
  const menuItem = await screen.findByText(teamName)
  fireEvent.click(menuItem)
}

describe('AuthenticationSettings', () => {
  beforeEach(() => {
    vi.mocked(userApi.getUsers).mockResolvedValue({ users: DEMO_USERS })
    vi.mocked(teamApi.getTeams).mockResolvedValue({ teams: DEMO_TEAMS })
    vi.mocked(spaceApi.getSpaces).mockResolvedValue([{ id: 1, name: 'Default', slug: 'Spaces-1', isDefault: true }])
  })

  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('disables global switch and blocks saving Include enforcement when masterKeyReady is false', async () => {
    vi.mocked(mfaApi.getAuthenticationSettings).mockResolvedValueOnce({
      ...READY_SETTINGS,
      masterKeyReady: false,
    })
    vi.mocked(teamApi.getTeamMembers).mockResolvedValueOnce({
      members: [{ teamId: 10, userId: 2 }],
    })

    renderPage()

    expect(await screen.findByText(/Active encryption key required/i)).toBeInTheDocument()
    expect(screen.getAllByText(/Security:VariableEncryption:MasterKey/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Security:VariableEncryption:Keys/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Security:VariableEncryption:ActiveKeyId/i).length).toBeGreaterThan(0)
    expect(screen.getByRole('switch', { name: /Require two-factor authentication/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()

    // Even if admin adds a user to Include via team import, Save stays disabled without masterKeyReady
    await openAndSelectTeam('include', 'Platform')
    await waitFor(() => expect(screen.getByText(/Configure an active encryption master key on the server before saving/i)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })

  it('blocks editing when callerMfaEnabled is false and allows inline self-enrollment', async () => {
    vi.mocked(mfaApi.getAuthenticationSettings)
      .mockResolvedValueOnce({ ...READY_SETTINGS, callerMfaEnabled: false })
      .mockResolvedValueOnce({ ...READY_SETTINGS, callerMfaEnabled: true, enrolledUserCount: 4 })
    vi.mocked(mfaApi.startMyMfaEnrollment).mockResolvedValueOnce({
      factorType: 'totp',
      manualEntryKey: 'ADMIN KEY',
      otpAuthUri: 'otpauth://totp/Squid:admin?secret=ADMINKEY',
      issuer: 'Squid',
      accountName: 'admin',
    })
    vi.mocked(mfaApi.confirmMyMfaEnrollment).mockResolvedValueOnce({
      stage: 'authenticated',
      factorType: 'totp',
      accessToken: 'admin-mfa-jwt',
      expiresAtUtc: '2026-12-24T01:00:00Z',
      userAccount: { id: 1, userName: 'admin', displayName: 'Admin', isSystem: false, createdAtUtc: '' },
      recoveryCodes: ['ADMIN-CODE-1'],
    })

    renderPage()

    const toggle = await screen.findByRole('switch', { name: /Require two-factor authentication/i })
    expect(toggle).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Add from Team to Include list' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Set up 2FA now' }))
    fireEvent.change(await screen.findByLabelText('Current password'), { target: { value: 'admin-pass' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByTestId('totp-qr-code')).toBeInTheDocument()
    expect(mfaApi.startMyMfaEnrollment).toHaveBeenCalledWith({ currentPassword: 'admin-pass', factorType: 'totp' })

    fireEvent.change(screen.getByLabelText('6-digit verification code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify & Enable' }))

    expect(await screen.findByTestId('recovery-codes-list')).toHaveTextContent('ADMIN-CODE-1')
    fireEvent.click(screen.getByLabelText(/I have saved these recovery codes/i))
    fireEvent.click(screen.getByRole('button', { name: /Done & return to Authentication Settings/i }))

    expect(await screen.findByText(/Your authenticator is now enabled/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('switch', { name: /Require two-factor authentication/i })).toBeEnabled())
  })

  it('stages global toggle and Exclude list atomically and requires operator TOTP on Save changes', async () => {
    vi.mocked(mfaApi.getAuthenticationSettings).mockResolvedValueOnce(READY_SETTINGS)
    vi.mocked(teamApi.getTeamMembers).mockResolvedValueOnce({
      members: [
        { teamId: 10, userId: 2 },
        { teamId: 10, userId: 4 }, // disabled interactive user is allowed
        { teamId: 10, userId: 5 }, // service account ignored
        { teamId: 10, userId: 6 }, // system account ignored
      ],
    })
    vi.mocked(mfaApi.updateAuthenticationSettings).mockResolvedValueOnce({
      ...READY_SETTINGS,
      requireTwoFactor: true,
      excludedUserIds: [2, 4],
      twoFactorPolicyVersion: 1,
      twoFactorEnforcedAt: '2026-12-23T01:00:00Z',
    })

    renderPage()

    const saveBtn = await screen.findByRole('button', { name: 'Save changes' })
    expect(saveBtn).toBeDisabled()

    // Import Platform members into Exclude (filters out service/system accounts), then flip Global ON
    await openAndSelectTeam('exclude', 'Platform')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled())

    fireEvent.click(screen.getByRole('switch', { name: /Require two-factor authentication/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    const dialogTitle = await screen.findByText('Confirm Two-Factor Policy Enforcement?')
    const dialog = within(dialogTitle.closest('.ant-modal') as HTMLElement)
    expect(dialog.getByText(/Active password-only sessions will be signed out immediately/i)).toBeInTheDocument()
    expect(dialog.getByText(/second administrator also has 2FA enabled/i)).toBeInTheDocument()
    expect(dialog.getByText(/recovery codes and the server encryption master key are securely backed up/i)).toBeInTheDocument()

    fireEvent.change(dialog.getByLabelText('Your 6-digit authenticator code'), { target: { value: '654321' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm & Apply Policy' }))

    await waitFor(() =>
      expect(mfaApi.updateAuthenticationSettings).toHaveBeenCalledWith({
        requireTwoFactor: true,
        includedUserIds: null,
        excludedUserIds: [2, 4],
        expectedPolicyVersion: 0,
        operatorVerificationCode: '654321',
      }),
    )

    expect(await screen.findByText('2FA Required (With Exceptions)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })

  it('opens conflict modal on Team import when members exist in the opposite list and supports Skip conflicts', async () => {
    vi.mocked(mfaApi.getAuthenticationSettings).mockResolvedValueOnce({
      ...READY_SETTINGS,
      excludedUserIds: [2],
    })
    vi.mocked(teamApi.getTeamMembers).mockResolvedValueOnce({
      members: [
        { teamId: 10, userId: 2 }, // conflicts with Exclude
        { teamId: 10, userId: 3 }, // eligible new member
      ],
    })
    vi.mocked(mfaApi.updateAuthenticationSettings).mockResolvedValueOnce({
      ...READY_SETTINGS,
      includedUserIds: [3],
      excludedUserIds: [2],
      twoFactorPolicyVersion: 2,
    })

    renderPage()
    await screen.findByRole('button', { name: 'Save changes' })

    await openAndSelectTeam('include', 'Platform')
    const conflictModal = await screen.findByTestId('team-import-conflict-modal')
    expect(within(conflictModal).getByText(/Alice Chen \(@alice\)/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Skip conflicts \(add 1\)/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled())

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    const dialogTitle = await screen.findByText('Confirm Two-Factor Policy Enforcement?')
    const dialog = within(dialogTitle.closest('.ant-modal') as HTMLElement)
    fireEvent.change(dialog.getByLabelText('Your 6-digit authenticator code'), { target: { value: '111222' } })
    fireEvent.click(dialog.getByRole('button', { name: /Confirm & Apply Policy/i }))

    await waitFor(() =>
      expect(mfaApi.updateAuthenticationSettings).toHaveBeenCalledWith({
        requireTwoFactor: false,
        includedUserIds: [3],
        excludedUserIds: null,
        expectedPolicyVersion: 0,
        operatorVerificationCode: '111222',
      }),
    )
  })

  it('supports Move & overwrite in the Team import conflict modal', async () => {
    vi.mocked(mfaApi.getAuthenticationSettings).mockResolvedValueOnce({
      ...READY_SETTINGS,
      excludedUserIds: [2],
    })
    vi.mocked(teamApi.getTeamMembers).mockResolvedValueOnce({
      members: [
        { teamId: 10, userId: 2 }, // conflicts with Exclude
        { teamId: 10, userId: 3 }, // eligible new member
      ],
    })
    vi.mocked(mfaApi.updateAuthenticationSettings).mockResolvedValueOnce({
      ...READY_SETTINGS,
      includedUserIds: [2, 3],
      excludedUserIds: [],
      twoFactorPolicyVersion: 3,
    })

    renderPage()
    await screen.findByRole('button', { name: 'Save changes' })

    await openAndSelectTeam('include', 'Platform')
    const moveBtn = await screen.findByRole('button', { name: /Move & overwrite \(add 2\)/i })
    fireEvent.click(moveBtn)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled())

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    const dialogTitle = await screen.findByText('Confirm Two-Factor Policy Enforcement?')
    const dialog = within(dialogTitle.closest('.ant-modal') as HTMLElement)
    fireEvent.change(dialog.getByLabelText('Your 6-digit authenticator code'), { target: { value: '333444' } })
    fireEvent.click(dialog.getByRole('button', { name: /Confirm & Apply Policy/i }))

    await waitFor(() =>
      expect(mfaApi.updateAuthenticationSettings).toHaveBeenCalledWith({
        requireTwoFactor: false,
        includedUserIds: [2, 3],
        excludedUserIds: [],
        expectedPolicyVersion: 0,
        operatorVerificationCode: '333444',
      }),
    )

    expect(await screen.findByText('2FA Required (Selected Users)')).toBeInTheDocument()
  })

  it('sends null lists and expectedPolicyVersion on global-only toggle, closes modal on 409 concurrent change, and surfaces fieldErrors on 400', async () => {
    vi.mocked(mfaApi.getAuthenticationSettings)
      .mockResolvedValueOnce({ ...READY_SETTINGS, twoFactorPolicyVersion: 3, includedUserIds: [2], excludedUserIds: [3] })
      .mockResolvedValueOnce({ ...READY_SETTINGS, requireTwoFactor: true, twoFactorPolicyVersion: 4, includedUserIds: [2], excludedUserIds: [3] })
    vi.mocked(mfaApi.updateAuthenticationSettings)
      .mockRejectedValueOnce(
        new ApiError('Validation failed', 400, 400, {
          code: 400,
          msg: 'Validation failed',
          fieldErrors: [{ field: 'includedUserIds', message: 'Users cannot be in both include and exclude lists.' }],
        }),
      )
      .mockRejectedValueOnce(
        new ApiError('Concurrent update', 409, 409, {
          code: 409,
          errorKind: 'AuthenticationSettingsConcurrentChange',
        }),
      )

    renderPage()

    fireEvent.click(await screen.findByRole('switch', { name: /Require two-factor authentication/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    const dialogTitle = await screen.findByText('Confirm Two-Factor Policy Enforcement?')
    const dialog = within(dialogTitle.closest('.ant-modal') as HTMLElement)

    fireEvent.change(dialog.getByLabelText('Your 6-digit authenticator code'), { target: { value: '123456' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm & Apply Policy' }))
    expect(await dialog.findByText(/Users cannot be in both include and exclude lists/i)).toBeInTheDocument()
    expect(mfaApi.updateAuthenticationSettings).toHaveBeenLastCalledWith({
      requireTwoFactor: true,
      includedUserIds: null,
      excludedUserIds: null,
      expectedPolicyVersion: 3,
      operatorVerificationCode: '123456',
    })

    fireEvent.click(dialog.getByRole('button', { name: /Confirm & Apply Policy/i }))
    expect(await screen.findByText(/Policy updated by another administrator/i)).toBeInTheDocument()
    expect(await screen.findByText(/latest settings have been loaded/i)).toBeInTheDocument()
    await waitFor(() => expect(mfaApi.getAuthenticationSettings).toHaveBeenCalledTimes(2))
    await waitFor(() => {
      const remainingDialog = screen.queryByRole('dialog')
      expect(remainingDialog === null || remainingDialog.classList.contains('ant-zoom-leave')).toBe(true)
    })
    expect(screen.getByText('2FA Required (With Exceptions)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })

  it('requires secondary confirmation before discarding unsaved changes and supports 1-click move/remove in the user lists', async () => {
    vi.mocked(mfaApi.getAuthenticationSettings).mockResolvedValueOnce({
      ...READY_SETTINGS,
      includedUserIds: [2],
      excludedUserIds: [4],
    })

    renderPage()

    // Include tab shows Alice Chen; switching to Exclude tab shows Carol Old with Disabled badge
    const includeList = await screen.findByTestId('mfa-include-list')
    expect(within(includeList).getByText('Alice Chen')).toBeInTheDocument()
    expect(within(includeList).getByText('@alice')).toBeInTheDocument()

    await selectOverrideTab('exclude')
    const excludeList = await screen.findByTestId('mfa-exclude-list')
    expect(within(excludeList).getByText('Carol Old')).toBeInTheDocument()
    expect(within(excludeList).getByText('Disabled')).toBeInTheDocument()

    // Switch back to Include and 1-click move Alice from Include to Exclude
    await selectOverrideTab('include')
    fireEvent.click(within(screen.getByTestId('mfa-include-list')).getByRole('button', { name: /Move Alice Chen to Exclude/i }))
    await selectOverrideTab('exclude')
    await waitFor(() => expect(within(screen.getByTestId('mfa-exclude-list')).getByText('Alice Chen')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()

    // Clicking Discard opens secondary confirmation modal; Keep editing preserves the draft
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    const discardModal = await screen.findByTestId('discard-policy-modal')
    expect(within(discardModal).getByText(/Your unsaved policy edits will be lost/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled()
    expect(within(screen.getByTestId('mfa-exclude-list')).getByText('Alice Chen')).toBeInTheDocument()

    // Confirming Discard reverts Alice back to Include and disables Save
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    const discardConfirmButtons = await screen.findAllByRole('button', { name: 'Discard changes' })
    fireEvent.click(discardConfirmButtons[discardConfirmButtons.length - 1])

    await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled())
    await selectOverrideTab('include')
    expect(within(screen.getByTestId('mfa-include-list')).getByText('Alice Chen')).toBeInTheDocument()
  })
})
