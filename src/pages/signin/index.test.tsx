import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import * as accountApi from 'pages/apis/account'
import * as mfaApi from 'pages/apis/mfa'
import { AUTH_TOKEN_KEY, clearAuthSession, peekPendingSignInReason, setPendingSignInReason } from 'utils/auth'
import { ApiError } from 'utils/request'
import SignInPage from './index'

vi.mock('./AntigravityCanvas', () => ({ AntigravityCanvas: () => null }))

vi.mock('pages/apis/account', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/account')>()
  return { ...actual, login: vi.fn() }
})

vi.mock('pages/apis/mfa', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/mfa')>()
  return {
    ...actual,
    completeMfaPasswordChallenge: vi.fn(),
    startMfaChallengeEnrollment: vi.fn(),
    confirmMfaChallengeEnrollment: vi.fn(),
    verifyMfaChallenge: vi.fn(),
  }
})

const ALICE: accountApi.UserAccountDto = {
  id: 4,
  userName: 'alice',
  displayName: 'Alice',
  isSystem: false,
  isDisabled: false,
  isService: false,
  createdDate: '2026-01-01T00:00:00Z',
  createdAtUtc: '2026-01-01T00:00:00Z',
}

const SETUP: mfaApi.MfaEnrollmentSetupDto = {
  factorType: 'totp',
  manualEntryKey: 'JBSWY3DPEHPK3PXP',
  otpAuthUri: 'otpauth://totp/Squid:alice?secret=JBSWY3DPEHPK3PXP&issuer=Squid&algorithm=SHA1&digits=6&period=30',
  issuer: 'Squid',
  accountName: 'alice',
}

function renderSignIn(initialUrl = '/users/sign-in?redirect=%2FSpaces-1%2Fprojects') {
  return render(
    <MemoryRouter initialEntries={[initialUrl]}>
      <Routes>
        <Route path="/users/sign-in" element={<SignInPage />} />
        <Route path="/" element={<div data-testid="default-home">Default Home</div>} />
        <Route path="/Spaces-1/projects" element={<div data-testid="projects-home">Projects Home</div>} />
        <Route path="/users/change-password" element={<div data-testid="change-password-page">Change Password</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

function submitCredentials(userName = 'alice', password = 'secret-password') {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: userName } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
}

describe('SignInPage MFA state machine', () => {
  beforeEach(() => {
    clearAuthSession()
    window.sessionStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.resetAllMocks()
    clearAuthSession()
    window.sessionStorage.clear()
    document.body.innerHTML = ''
  })

  it('shows the TwoFactorRequired banner when redirected with reason=two-factor-required', () => {
    renderSignIn('/users/sign-in?redirect=%2FSpaces-1%2Fprojects&reason=two-factor-required')

    expect(screen.getByTestId('signin-reason-banner')).toHaveTextContent(/two-factor authentication is required/i)
  })

  it('shows the SessionRevoked banner when redirected with reason=session-revoked', () => {
    renderSignIn('/users/sign-in?redirect=%2FSpaces-1%2Fprojects&reason=session-revoked')

    expect(screen.getByTestId('signin-reason-banner')).toHaveTextContent(/previous sign-in session is no longer valid/i)
  })

  it('shows the SessionExpired banner when redirected with reason=session-expired', () => {
    renderSignIn('/users/sign-in?redirect=%2FSpaces-1%2Fprojects&reason=session-expired')

    expect(screen.getByTestId('signin-reason-banner')).toHaveTextContent(/sign-in session has expired/i)
  })

  it('recovers the pending sign-in reason from sessionStorage when the redirect URL omits reason and clears it after mount', () => {
    setPendingSignInReason('two-factor-required')
    renderSignIn('/users/sign-in?redirect=%2FSpaces-1%2Fprojects')

    expect(screen.getByTestId('signin-reason-banner')).toHaveTextContent(/two-factor authentication is required/i)
    expect(peekPendingSignInReason()).toBeNull()
  })

  it('completes password sign-in in one step when stage is authenticated', async () => {
    vi.mocked(accountApi.login).mockResolvedValueOnce({
      stage: 'authenticated',
      accessToken: 'direct-jwt',
      expiresAtUtc: '2026-12-24T01:00:00Z',
      challengeToken: null,
      challengeExpiresAtUtc: null,
      factorType: null,
      userAccount: ALICE,
      mustChangePassword: false,
    })

    renderSignIn()
    submitCredentials()

    expect(await screen.findByTestId('projects-home')).toBeInTheDocument()
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBe('direct-jwt')
  })

  it('handles password-change-required -> enrollment-required (local QR) -> recovery codes -> authenticated without persisting challengeToken', async () => {
    vi.mocked(accountApi.login).mockResolvedValueOnce({
      stage: 'password-change-required',
      accessToken: null,
      expiresAtUtc: null,
      challengeToken: 'pw-challenge-secret',
      challengeExpiresAtUtc: '2099-12-23T09:30:00Z',
      factorType: null,
      userAccount: ALICE,
      mustChangePassword: true,
    })
    vi.mocked(mfaApi.completeMfaPasswordChallenge).mockResolvedValueOnce({
      stage: 'enrollment-required',
      accessToken: null,
      expiresAtUtc: null,
      challengeToken: 'enroll-challenge-secret',
      challengeExpiresAtUtc: '2099-12-23T09:35:00Z',
      factorType: null,
      userAccount: ALICE,
      mustChangePassword: false,
    })
    vi.mocked(mfaApi.startMfaChallengeEnrollment).mockResolvedValueOnce(SETUP)
    vi.mocked(mfaApi.confirmMfaChallengeEnrollment)
      .mockRejectedValueOnce(new ApiError('Invalid code', 401, 401, { code: 401, errorKind: 'MfaVerificationFailed' }))
      .mockResolvedValueOnce({
        stage: 'authenticated',
        factorType: 'totp',
        accessToken: 'final-mfa-jwt',
        expiresAtUtc: '2026-12-24T01:00:00Z',
        userAccount: ALICE,
        recoveryCodes: ['AAAA-BBBB-CCCC-DDDD', 'EEEE-FFFF-GGGG-HHHH'],
      })

    renderSignIn()
    submitCredentials()

    // Step 1: password-change-required
    expect(await screen.findByRole('heading', { name: 'Update your password' })).toBeInTheDocument()
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull()
    expect(JSON.stringify(window.localStorage)).not.toContain('pw-challenge-secret')
    expect(JSON.stringify(window.sessionStorage)).not.toContain('pw-challenge-secret')

    fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'NewStrongPass1!' } })
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'NewStrongPass1!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update password & continue' }))

    // Step 2: enrollment-required with local SVG QR code & manual entry key
    expect(await screen.findByTestId('totp-qr-code')).toBeInTheDocument()
    expect(screen.getByTestId('totp-qr-code').querySelector('svg')).not.toBeNull()
    expect(screen.getByTestId('totp-manual-key')).toHaveTextContent('JBSWY3DPEHPK3PXP')
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull()
    expect(JSON.stringify(window.localStorage)).not.toContain('enroll-challenge-secret')

    // Wrong code stays on enrollment screen and shows inline error
    fireEvent.change(screen.getByLabelText('6-digit verification code'), { target: { value: '000 000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify & enable 2FA' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid or already used/i)
    expect(screen.getByTestId('totp-qr-code')).toBeInTheDocument()

    // Correct code transitions to one-time recovery codes acknowledgement
    fireEvent.change(screen.getByLabelText('6-digit verification code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify & enable 2FA' }))

    expect(await screen.findByTestId('recovery-codes-list')).toHaveTextContent('AAAA-BBBB-CCCC-DDDD')
    const continueButton = screen.getByRole('button', { name: 'Continue to Squid' })
    expect(continueButton).toBeDisabled()
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull()

    fireEvent.click(screen.getByLabelText(/I have saved these recovery codes/i))
    expect(continueButton).toBeEnabled()
    fireEvent.click(continueButton)

    expect(await screen.findByTestId('projects-home')).toBeInTheDocument()
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBe('final-mfa-jwt')
  })

  it('verifies mfa-required stage and supports recovery code re-enrollment transition', async () => {
    vi.mocked(accountApi.login).mockResolvedValueOnce({
      stage: 'mfa-required',
      accessToken: null,
      expiresAtUtc: null,
      challengeToken: 'totp-challenge-1',
      challengeExpiresAtUtc: '2099-12-23T09:30:00Z',
      factorType: 'totp',
      userAccount: ALICE,
      mustChangePassword: false,
    })
    vi.mocked(mfaApi.verifyMfaChallenge).mockResolvedValueOnce({
      stage: 'enrollment-required',
      accessToken: null,
      expiresAtUtc: null,
      challengeToken: 're-enroll-challenge',
      challengeExpiresAtUtc: '2099-12-23T09:35:00Z',
      factorType: null,
      userAccount: ALICE,
      mustChangePassword: false,
    })
    vi.mocked(mfaApi.startMfaChallengeEnrollment).mockResolvedValueOnce(SETUP)

    renderSignIn()
    submitCredentials()

    expect(await screen.findByRole('heading', { name: 'Two-factor verification' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Use a recovery code/i }))
    fireEvent.change(screen.getByLabelText('Recovery code'), { target: { value: 'ABCD-EFGH-IJKL-MNOP' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))

    await waitFor(() =>
      expect(mfaApi.verifyMfaChallenge).toHaveBeenCalledWith({
        challengeToken: 'totp-challenge-1',
        recoveryCode: 'ABCD-EFGH-IJKL-MNOP',
      }),
    )

    expect(await screen.findByText(/previous authenticator has been revoked/i)).toBeInTheDocument()
    expect(await screen.findByTestId('totp-qr-code')).toBeInTheDocument()
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBeNull()
  })

  it('returns to password form when challenge expires (410 MfaChallengeExpired)', async () => {
    vi.mocked(accountApi.login).mockResolvedValueOnce({
      stage: 'mfa-required',
      accessToken: null,
      expiresAtUtc: null,
      challengeToken: 'expiring-token',
      challengeExpiresAtUtc: '2099-12-23T09:30:00Z',
      factorType: 'totp',
      userAccount: ALICE,
      mustChangePassword: false,
    })
    vi.mocked(mfaApi.verifyMfaChallenge).mockRejectedValueOnce(
      new ApiError('Challenge expired', 410, 410, { code: 410, errorKind: 'MfaChallengeExpired' }),
    )

    renderSignIn()
    submitCredentials()

    expect(await screen.findByRole('heading', { name: 'Two-factor verification' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('6-digit verification code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))

    expect(await screen.findByRole('heading', { name: 'Sign in to Squid' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(/expired/i)
  })

  it('disables submission with Retry-After countdown when rate limited (429 MfaRateLimited)', async () => {
    vi.mocked(accountApi.login).mockResolvedValueOnce({
      stage: 'mfa-required',
      accessToken: null,
      expiresAtUtc: null,
      challengeToken: 'rl-token',
      challengeExpiresAtUtc: '2099-12-23T09:30:00Z',
      factorType: 'totp',
      userAccount: ALICE,
      mustChangePassword: false,
    })
    vi.mocked(mfaApi.verifyMfaChallenge).mockRejectedValueOnce(
      new ApiError('Rate limited', 429, 429, { code: 429, errorKind: 'MfaRateLimited' }, 42),
    )

    renderSignIn()
    submitCredentials()

    expect(await screen.findByRole('heading', { name: 'Two-factor verification' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('6-digit verification code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))

    const button = await screen.findByRole('button', { name: /Try again in 42s/i })
    expect(button).toBeDisabled()
  })

  it('ignores protocol-relative redirect targets and falls back to /', async () => {
    vi.mocked(accountApi.login).mockResolvedValueOnce({
      stage: 'authenticated',
      accessToken: 'direct-jwt',
      expiresAtUtc: '2099-12-24T01:00:00Z',
      challengeToken: null,
      challengeExpiresAtUtc: null,
      factorType: null,
      userAccount: ALICE,
      mustChangePassword: false,
    })

    renderSignIn('/users/sign-in?redirect=%2F%2Fevil.example.com%2Fphish')
    submitCredentials()

    expect(await screen.findByTestId('default-home')).toBeInTheDocument()
  })

  it('recovers from a transient enrollment/start failure via Retry and clears code on QR refresh', async () => {
    vi.mocked(accountApi.login).mockResolvedValueOnce({
      stage: 'enrollment-required',
      accessToken: null,
      expiresAtUtc: null,
      challengeToken: 'enroll-retry-token',
      challengeExpiresAtUtc: '2099-12-23T09:35:00Z',
      factorType: null,
      userAccount: ALICE,
      mustChangePassword: false,
    })
    vi.mocked(mfaApi.startMfaChallengeEnrollment)
      .mockRejectedValueOnce(new Error('Temporary network error'))
      .mockResolvedValueOnce(SETUP)
      .mockResolvedValueOnce({ ...SETUP, manualEntryKey: 'REFRESHEDKEY1234' })

    renderSignIn()
    submitCredentials()

    expect(await screen.findByRole('alert')).toHaveTextContent('Temporary network error')
    fireEvent.click(screen.getByRole('button', { name: /Retry loading QR code/i }))

    expect(await screen.findByTestId('totp-manual-key')).toHaveTextContent('JBSWY3DPEHPK3PXP')
    const codeInput = screen.getByLabelText('6-digit verification code')
    fireEvent.change(codeInput, { target: { value: '123456' } })
    expect(codeInput).toHaveValue('123456')

    fireEvent.click(screen.getByRole('button', { name: /Refresh QR code/i }))
    expect(await screen.findByTestId('totp-manual-key')).toHaveTextContent('REFRESHEDKEY1234')
    expect(screen.getByLabelText('6-digit verification code')).toHaveValue('')
  })

  it('still allows submitting 2FA verification when local device clock is ahead of server challengeExpiresAtUtc', async () => {
    // Simulate a laptop clock 6 minutes ahead of the server (challengeExpiresAtUtc appears in the past locally).
    const sixMinutesAgo = new Date(Date.now() - 6 * 60 * 1000).toISOString()
    vi.mocked(accountApi.login).mockResolvedValueOnce({
      stage: 'mfa-required',
      accessToken: null,
      expiresAtUtc: null,
      challengeToken: 'clock-skew-challenge',
      challengeExpiresAtUtc: sixMinutesAgo,
      factorType: 'totp',
      userAccount: ALICE,
      mustChangePassword: false,
    })
    vi.mocked(mfaApi.verifyMfaChallenge).mockResolvedValueOnce({
      stage: 'authenticated',
      accessToken: 'skew-ok-jwt',
      expiresAtUtc: '2099-12-24T01:00:00Z',
      challengeToken: null,
      challengeExpiresAtUtc: null,
      factorType: null,
      userAccount: ALICE,
      mustChangePassword: false,
    })

    renderSignIn()
    submitCredentials()

    const codeInput = await screen.findByLabelText('6-digit verification code')
    expect(codeInput).toBeEnabled()
    expect(screen.getByText(/may have expired according to your device clock/i)).toBeInTheDocument()

    fireEvent.change(codeInput, { target: { value: '654321' } })
    const verifyBtn = screen.getByRole('button', { name: 'Verify' })
    expect(verifyBtn).toBeEnabled()
    fireEvent.click(verifyBtn)

    expect(await screen.findByTestId('projects-home')).toBeInTheDocument()
    expect(window.localStorage.getItem(AUTH_TOKEN_KEY)).toBe('skew-ok-jwt')
  })
})
