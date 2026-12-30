import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as mfaApi from 'pages/apis/mfa'
import { ApiError } from 'utils/request'
import { TwoFactorSection } from './TwoFactorSection'

vi.mock('pages/apis/mfa', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/mfa')>()
  return {
    ...actual,
    getMyMfaStatus: vi.fn(),
    startMyMfaEnrollment: vi.fn(),
    confirmMyMfaEnrollment: vi.fn(),
    rotateMyRecoveryCodes: vi.fn(),
    disableMyMfa: vi.fn(),
  }
})

describe('TwoFactorSection', () => {
  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('enrolls 2FA with current password check, local QR, and one-time recovery codes', async () => {
    vi.mocked(mfaApi.getMyMfaStatus)
      .mockResolvedValueOnce({
        enabled: false,
        factorType: null,
        enabledAt: null,
        unusedRecoveryCodeCount: 0,
        requiredByPolicy: false,
      })
      .mockResolvedValueOnce({
        enabled: true,
        factorType: 'totp',
        enabledAt: '2026-12-23T01:00:00Z',
        unusedRecoveryCodeCount: 10,
        requiredByPolicy: false,
      })
    vi.mocked(mfaApi.startMyMfaEnrollment)
      .mockRejectedValueOnce(new ApiError('Current password is incorrect', 401, 401, { code: 401, msg: 'Current password is incorrect', errorKind: null }))
      .mockResolvedValueOnce({
        factorType: 'totp',
        manualEntryKey: 'USER KEY 1234',
        otpAuthUri: 'otpauth://totp/Squid:alice?secret=USERKEY1234',
        issuer: 'Squid',
        accountName: 'alice',
      })
    vi.mocked(mfaApi.confirmMyMfaEnrollment).mockResolvedValueOnce({
      stage: 'authenticated',
      factorType: 'totp',
      accessToken: 'upgraded-jwt',
      expiresAtUtc: '2099-12-24T01:00:00Z',
      userAccount: { id: 4, userName: 'alice', displayName: 'Alice', isSystem: false, createdAtUtc: '' },
      recoveryCodes: ['REC-1', 'REC-2'],
    })

    render(<TwoFactorSection userName="alice" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Enable two-factor authentication' }))

    // Step 1: wrong current password stays on modal and shows error inline
    fireEvent.change(await screen.findByLabelText('Current password'), { target: { value: 'wrong-pass' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText(/Current password is incorrect/i)).toBeInTheDocument()

    // Step 1 retry with valid password proceeds to QR code
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'correct-pass' } })
    fireEvent.click(screen.getByRole('button', { name: /Continue/i }))

    expect(await screen.findByTestId('totp-qr-code')).toBeInTheDocument()
    expect(mfaApi.startMyMfaEnrollment).toHaveBeenLastCalledWith({ currentPassword: 'correct-pass', factorType: 'totp' })
    expect(screen.getByTestId('totp-manual-key')).toHaveTextContent('USER KEY 1234')

    fireEvent.change(screen.getByLabelText('6-digit verification code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify & Enable' }))

    expect(await screen.findByTestId('recovery-codes-list')).toHaveTextContent('REC-1')
    fireEvent.click(screen.getByLabelText(/I have saved these recovery codes/i))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    expect(await screen.findByText(/10 unused codes remaining/i)).toBeInTheDocument()
  })

  it('shows low recovery code warning and rotates recovery codes', async () => {
    vi.mocked(mfaApi.getMyMfaStatus)
      .mockResolvedValueOnce({
        enabled: true,
        factorType: 'totp',
        enabledAt: '2026-12-22T08:00:00Z',
        unusedRecoveryCodeCount: 2,
        requiredByPolicy: false,
      })
      .mockResolvedValueOnce({
        enabled: true,
        factorType: 'totp',
        enabledAt: '2026-12-22T08:00:00Z',
        unusedRecoveryCodeCount: 10,
        requiredByPolicy: false,
      })
    vi.mocked(mfaApi.rotateMyRecoveryCodes).mockResolvedValueOnce({ recoveryCodes: ['FRESH-1', 'FRESH-2'] })

    render(<TwoFactorSection userName="alice" />)

    expect(await screen.findByText(/You are running low on recovery codes/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Regenerate recovery codes' }))
    const rotateHeading = await screen.findByText('Regenerate Recovery Codes')
    const rotateModal = within(rotateHeading.closest('.ant-modal') as HTMLElement)
    fireEvent.change(rotateModal.getByLabelText('Current password'), { target: { value: 'my-pass' } })
    fireEvent.change(rotateModal.getByLabelText('6-digit authenticator code'), { target: { value: '111222' } })
    fireEvent.click(rotateModal.getByRole('button', { name: 'Regenerate codes' }))

    expect(await screen.findByTestId('recovery-codes-list')).toHaveTextContent('FRESH-1')
    fireEvent.click(screen.getByLabelText(/I have saved these recovery codes/i))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    expect(await screen.findByText(/10 unused codes remaining/i)).toBeInTheDocument()
  })

  it('disables 2FA when allowed by policy', async () => {
    vi.mocked(mfaApi.getMyMfaStatus)
      .mockResolvedValueOnce({
        enabled: true,
        factorType: 'totp',
        enabledAt: '2026-12-22T08:00:00Z',
        unusedRecoveryCodeCount: 8,
        requiredByPolicy: false,
      })
      .mockResolvedValueOnce({
        enabled: false,
        factorType: null,
        enabledAt: null,
        unusedRecoveryCodeCount: 0,
        requiredByPolicy: false,
      })
    vi.mocked(mfaApi.disableMyMfa).mockResolvedValueOnce()

    render(<TwoFactorSection userName="alice" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Disable two-factor authentication' }))
    const disableHeading = await screen.findByText('Disable Two-Factor Authentication')
    const disableModal = within(disableHeading.closest('.ant-modal') as HTMLElement)
    fireEvent.change(disableModal.getByLabelText('Current password'), { target: { value: 'my-pass' } })
    fireEvent.change(disableModal.getByLabelText('6-digit authenticator code'), { target: { value: '333444' } })
    fireEvent.click(disableModal.getByRole('button', { name: 'Disable 2FA' }))

    await waitFor(() =>
      expect(mfaApi.disableMyMfa).toHaveBeenCalledWith({ currentPassword: 'my-pass', code: '333444' }),
    )
    expect(await screen.findByRole('button', { name: 'Enable two-factor authentication' })).toBeInTheDocument()
  })

  it('disables the Disable 2FA button when requiredByPolicy is true', async () => {
    vi.mocked(mfaApi.getMyMfaStatus).mockResolvedValueOnce({
      enabled: true,
      factorType: 'totp',
      enabledAt: '2026-12-22T08:00:00Z',
      unusedRecoveryCodeCount: 8,
      requiredByPolicy: true,
    })

    render(<TwoFactorSection userName="alice" />)

    expect(await screen.findByRole('button', { name: 'Disable two-factor authentication' })).toBeDisabled()
    expect(screen.getByText(/required by instance policy and cannot be disabled/i)).toBeInTheDocument()
  })

  it('refreshes status when disabling is blocked concurrently by MfaDisableForbiddenByPolicy', async () => {
    vi.mocked(mfaApi.getMyMfaStatus)
      .mockResolvedValueOnce({
        enabled: true,
        factorType: 'totp',
        enabledAt: '2026-12-22T08:00:00Z',
        unusedRecoveryCodeCount: 8,
        requiredByPolicy: false,
      })
      .mockResolvedValueOnce({
        enabled: true,
        factorType: 'totp',
        enabledAt: '2026-12-22T08:00:00Z',
        unusedRecoveryCodeCount: 8,
        requiredByPolicy: true,
      })
    vi.mocked(mfaApi.disableMyMfa).mockRejectedValueOnce(
      new ApiError('Policy forbids disable', 409, 409, { code: 409, errorKind: 'MfaDisableForbiddenByPolicy' }),
    )

    render(<TwoFactorSection userName="alice" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Disable two-factor authentication' }))
    const disableHeading = await screen.findByText('Disable Two-Factor Authentication')
    const disableModal = within(disableHeading.closest('.ant-modal') as HTMLElement)
    fireEvent.change(disableModal.getByLabelText('Current password'), { target: { value: 'my-pass' } })
    fireEvent.change(disableModal.getByLabelText('6-digit authenticator code'), { target: { value: '123456' } })
    fireEvent.click(disableModal.getByRole('button', { name: 'Disable 2FA' }))

    expect(await disableModal.findByRole('alert')).toHaveTextContent(/requires two-factor authentication/i)
    await waitFor(() => expect(mfaApi.getMyMfaStatus).toHaveBeenCalledTimes(2))
  })
})
