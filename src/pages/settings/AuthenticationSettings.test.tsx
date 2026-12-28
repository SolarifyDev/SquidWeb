import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import * as mfaApi from 'pages/apis/mfa'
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

const READY_SETTINGS: mfaApi.AuthenticationSettingsDto = {
  requireTwoFactor: false,
  twoFactorPolicyVersion: 0,
  twoFactorEnforcedAt: null,
  masterKeyReady: true,
  callerMfaEnabled: true,
  enrolledUserCount: 3,
  totalInteractiveUserCount: 10,
  supportedFactorTypes: ['totp'],
}

function renderPage() {
  return render(
    <MemoryRouter>
      <AuthenticationSettings />
    </MemoryRouter>,
  )
}

describe('AuthenticationSettings', () => {
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('disables enabling when masterKeyReady is false and explains encryption key configuration', async () => {
    vi.mocked(mfaApi.getAuthenticationSettings).mockResolvedValueOnce({
      ...READY_SETTINGS,
      masterKeyReady: false,
    })

    renderPage()

    expect(await screen.findByText(/Active encryption key required/i)).toBeInTheDocument()
    expect(screen.getAllByText(/Security:VariableEncryption:MasterKey/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Security:VariableEncryption:Keys/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Security:VariableEncryption:ActiveKeyId/i).length).toBeGreaterThan(0)
    expect(screen.getByRole('switch', { name: /Require two-factor authentication/i })).toBeDisabled()
  })

  it('blocks enabling when callerMfaEnabled is false and allows inline self-enrollment', async () => {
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

    fireEvent.click(screen.getByRole('button', { name: 'Set up 2FA now' }))
    expect(await screen.findByTestId('totp-qr-code')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('6-digit verification code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify & Enable' }))

    expect(await screen.findByTestId('recovery-codes-list')).toHaveTextContent('ADMIN-CODE-1')
    fireEvent.click(screen.getByLabelText(/I have saved these recovery codes/i))
    fireEvent.click(screen.getByRole('button', { name: /Done & return to Authentication Settings/i }))

    expect(await screen.findByText(/Your authenticator is now enabled/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('switch', { name: /Require two-factor authentication/i })).toBeEnabled())
  })

  it('requires operator TOTP confirmation to enable global 2FA and updates state', async () => {
    vi.mocked(mfaApi.getAuthenticationSettings).mockResolvedValueOnce(READY_SETTINGS)
    vi.mocked(mfaApi.updateAuthenticationSettings).mockResolvedValueOnce({
      ...READY_SETTINGS,
      requireTwoFactor: true,
      twoFactorPolicyVersion: 1,
      twoFactorEnforcedAt: '2026-12-23T01:00:00Z',
    })

    renderPage()

    const toggle = await screen.findByRole('switch', { name: /Require two-factor authentication/i })
    fireEvent.click(toggle)

    const dialogTitle = await screen.findByText('Require Two-Factor Authentication?')
    const dialog = within(dialogTitle.closest('.ant-modal') as HTMLElement)
    expect(dialog.getByText(/Active password-only sessions will be signed out immediately/i)).toBeInTheDocument()

    fireEvent.change(dialog.getByLabelText('Your 6-digit authenticator code'), { target: { value: '654321' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm & Enforce 2FA' }))

    await waitFor(() =>
      expect(mfaApi.updateAuthenticationSettings).toHaveBeenCalledWith({
        requireTwoFactor: true,
        operatorVerificationCode: '654321',
      }),
    )

    expect(await screen.findByText('2FA Required')).toBeInTheDocument()
  })

  it('reloads settings when a concurrent modification 409 occurs', async () => {
    vi.mocked(mfaApi.getAuthenticationSettings)
      .mockResolvedValueOnce(READY_SETTINGS)
      .mockResolvedValueOnce({ ...READY_SETTINGS, requireTwoFactor: true, twoFactorPolicyVersion: 2 })
    vi.mocked(mfaApi.updateAuthenticationSettings).mockRejectedValueOnce(
      new ApiError('Concurrent update', 409, 409, { code: 409, errorKind: 'AuthenticationSettingsConcurrentChange' }),
    )

    renderPage()

    fireEvent.click(await screen.findByRole('switch', { name: /Require two-factor authentication/i }))
    const dialogTitle = await screen.findByText('Require Two-Factor Authentication?')
    const dialog = within(dialogTitle.closest('.ant-modal') as HTMLElement)

    fireEvent.change(dialog.getByLabelText('Your 6-digit authenticator code'), { target: { value: '123456' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Confirm & Enforce 2FA' }))

    expect(await dialog.findByText(/another administrator/i)).toBeInTheDocument()
    await waitFor(() => expect(mfaApi.getAuthenticationSettings).toHaveBeenCalledTimes(2))
  })
})
