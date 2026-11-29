import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import { DeploymentAccountType } from 'pages/apis/deploymentAccount'
import AccountsCreatePage from './create'

const createAccount = vi.fn()
const testDraft = vi.fn()

vi.mock('pages/apis/deploymentAccount', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/deploymentAccount')>()),
  createDeploymentAccount: (...args: unknown[]) => createAccount(...args),
  testDraftDeploymentAccount: (...args: unknown[]) => testDraft(...args),
}))
vi.mock('pages/apis/environment', () => ({ getEnvironments: () => Promise.resolve({ count: 0, environments: [] }) }))

const renderPage = (accountType: number) => render(
  <MemoryRouter initialEntries={[`/Spaces-1/infrastructure/accounts/create?accountType=${accountType}`]}>
    <AccountsCreatePage />
  </MemoryRouter>,
)

describe('create account', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    createAccount.mockResolvedValue({})
  })

  it('awsOpenIdConnect_IsCreatedAsAnAwsOidcAccount', async () => {
    renderPage(DeploymentAccountType.AmazonWebServicesAccount)

    fireEvent.change(screen.getByPlaceholderText('Account name'), { target: { value: 'aws-oidc' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Use OpenID Connect' }))
    fireEvent.change(screen.getByLabelText('Role ARN'), { target: { value: 'arn:aws:iam::1:role/ci' } })
    fireEvent.change(screen.getByLabelText('Web Identity Token'), { target: { value: 'eyJ.token' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(createAccount).toHaveBeenCalledTimes(1))
    expect(createAccount.mock.calls[0][0]).toMatchObject({ name: 'aws-oidc', accountType: DeploymentAccountType.AmazonWebServicesOidcAccount, credentials: { roleArn: 'arn:aws:iam::1:role/ci', webIdentityToken: 'eyJ.token' } })
  })

  it('awsRoleAccount_CanBeCreated', async () => {
    renderPage(DeploymentAccountType.AmazonWebServicesRoleAccount)

    fireEvent.change(screen.getByPlaceholderText('Account name'), { target: { value: 'role' } })
    fireEvent.change(screen.getByLabelText('Access Key'), { target: { value: 'AKIA' } })
    fireEvent.change(screen.getByLabelText('Secret Key'), { target: { value: 's3cret' } })
    fireEvent.change(screen.getByLabelText('Role ARN'), { target: { value: 'arn:role' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(createAccount).toHaveBeenCalledTimes(1))
    expect(createAccount.mock.calls[0][0]).toMatchObject({ accountType: DeploymentAccountType.AmazonWebServicesRoleAccount, credentials: { accessKey: 'AKIA', secretKey: 's3cret', roleArn: 'arn:role' } })
  })

  it('testConnection_TestsTheDraftWithoutSaving_AndShowsTheResult', async () => {
    testDraft.mockResolvedValue({ successful: true, cause: null, output: null, identity: 'arn:aws:iam::1:user/me', verifiable: true, checkedAt: null })
    renderPage(DeploymentAccountType.AmazonWebServicesAccount)

    fireEvent.change(screen.getByPlaceholderText('Account name'), { target: { value: 'aws' } })
    fireEvent.change(screen.getByPlaceholderText('Access Key'), { target: { value: 'AKIA' } })
    fireEvent.change(screen.getByPlaceholderText('Secret Key'), { target: { value: 'sk' } })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))

    expect(await screen.findByText('arn:aws:iam::1:user/me')).toBeInTheDocument()
    expect(testDraft).toHaveBeenCalledWith({ spaceId: 1, accountType: DeploymentAccountType.AmazonWebServicesAccount, credentials: { accessKey: 'AKIA', secretKey: 'sk' } })
    expect(createAccount).not.toHaveBeenCalled()
  })

  it('serverFieldErrors_AreShownUnderTheirInputs', async () => {
    createAccount.mockRejectedValue(new ApiError('Validation failed', 400, 200, { code: 400, msg: 'Validation failed', fieldErrors: [{ field: 'Credentials.token', message: 'The token is not a valid JWT' }] }))
    renderPage(DeploymentAccountType.Token)

    fireEvent.change(screen.getByPlaceholderText('Account name'), { target: { value: 't' } })
    fireEvent.change(screen.getByPlaceholderText('Token'), { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The token is not a valid JWT')
  })
})
