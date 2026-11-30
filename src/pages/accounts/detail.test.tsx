import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import { DeploymentAccountType, type DeploymentAccountDto } from 'pages/apis/deploymentAccount'
import { EventCategory, type EventDto } from 'pages/apis/events'
import AccountsDetailPage from './detail'

const getAccounts = vi.fn()
const updateAccount = vi.fn()
const testAccount = vi.fn()
const testTargets = vi.fn()
const deleteAccount = vi.fn()
const getEvents = vi.fn()

vi.mock('pages/apis/deploymentAccount', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/deploymentAccount')>()),
  getDeploymentAccounts: (...args: unknown[]) => getAccounts(...args),
  updateDeploymentAccount: (...args: unknown[]) => updateAccount(...args),
  testDeploymentAccount: (...args: unknown[]) => testAccount(...args),
  testDeploymentAccountTargets: (...args: unknown[]) => testTargets(...args),
  deleteDeploymentAccount: (...args: unknown[]) => deleteAccount(...args),
}))
vi.mock('pages/apis/environment', () => ({ getEnvironments: () => Promise.resolve({ count: 1, environments: [{ id: 1, name: 'Production' }] }) }))
vi.mock('pages/apis/events', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/events')>()),
  getEvents: (...args: unknown[]) => getEvents(...args),
}))

const sshAccount: DeploymentAccountDto = {
  id: 5, spaceId: 1, name: 'deploy-ssh', slug: 'deploy-ssh', accountType: DeploymentAccountType.SshKeyPair, environmentIds: [1],
  credentials: { username: 'deploy', privateKeyFileHasValue: true, passphraseHasValue: true },
}

const awsAccount: DeploymentAccountDto = {
  id: 6, spaceId: 1, name: 'aws', slug: 'aws', accountType: DeploymentAccountType.AmazonWebServicesAccount, environmentIds: [],
  credentials: { accessKey: 'AKIA1', secretKeyHasValue: true },
}

const result = (patch: Record<string, unknown>) => ({ successful: true, cause: null, output: null, identity: null, verifiable: true, checkedAt: '2026-11-29T10:00:00Z', ...patch })

// The header buttons render (disabled) before the account loads, so wait for it before clicking them.
async function renderPage(account: DeploymentAccountDto, tab = '') {
  getAccounts.mockResolvedValue({ count: 1, deploymentAccounts: [account] })

  render(
    <MemoryRouter initialEntries={[`/Spaces-1/infrastructure/accounts/${account.slug}${tab}`]}>
      <Routes>
        <Route path="/Spaces-1/infrastructure/accounts/:accountSlug/:tab?" element={<AccountsDetailPage />} />
        <Route path="/Spaces-1/infrastructure/accounts" element={<div>Accounts list</div>} />
      </Routes>
    </MemoryRouter>,
  )

  await screen.findByRole('heading', { name: account.name })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Test connection' })).toBeEnabled())
}

// The details tab is always the edit form; stored secrets show masked until "Change" is clicked.
async function startEditing() {
  return screen.findByTestId('account-edit-form')
}

describe('account detail — edit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    updateAccount.mockImplementation((command) => Promise.resolve({ ...sshAccount, name: command.name ?? sshAccount.name }))
  })

  it('save_KeepsBlankSecrets_SendsTypedOnes_AndClearsTheChosenOne', async () => {
    await renderPage(sshAccount)
    await startEditing()

    expect(screen.getByLabelText('Private Key File is set')).toHaveTextContent('••••••••')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ops' } })
    fireEvent.click(screen.getByRole('button', { name: 'Clear Passphrase' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(updateAccount).toHaveBeenCalledTimes(1))
    expect(updateAccount.mock.calls[0][0]).toEqual({ id: 5, spaceId: 1, credentials: { username: 'ops' }, clearCredentialFields: ['privateKeyPassphrase'] })
  })

  it('save_SendsANewSecretWhenTyped', async () => {
    await renderPage(sshAccount)
    await startEditing()

    fireEvent.click(screen.getByRole('button', { name: 'Change Private Key File' }))
    fireEvent.change(screen.getByLabelText('Private Key File'), { target: { value: '-----BEGIN KEY-----' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(updateAccount).toHaveBeenCalledTimes(1))
    expect(updateAccount.mock.calls[0][0]).toEqual({ id: 5, spaceId: 1, credentials: { privateKeyFile: '-----BEGIN KEY-----' } })
  })

  it('serverFieldErrors_AreShownUnderTheirFields', async () => {
    updateAccount.mockRejectedValue(new ApiError('Validation failed', 400, 200, {
      code: 400, msg: 'Validation failed', fieldErrors: [{ field: 'Credentials.username', message: 'Username is not allowed' }, { field: 'ClearCredentialFields', message: "'x' is not a credential field" }],
    }))
    await renderPage(sshAccount)
    const form = await startEditing()

    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'root' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await screen.findByText('Username is not allowed')
    const usernameField = screen.getByLabelText('Username').closest('section')!
    expect(within(usernameField).getByText('Username is not allowed')).toBeInTheDocument()
    expect(within(form).getByText("'x' is not a credential field")).toBeInTheDocument()
  })
})

describe('account detail — test connection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('success_ShowsWhoItAuthenticatedAs', async () => {
    testAccount.mockResolvedValue(result({ identity: 'arn:aws:iam::123:user/deployer' }))
    await renderPage(awsAccount)

    fireEvent.click(await screen.findByRole('button', { name: 'Test connection' }))

    expect(await screen.findByText('arn:aws:iam::123:user/deployer')).toBeInTheDocument()
    expect(testAccount).toHaveBeenCalledWith(6, {})
  })

  it('failure_ShowsTheCauseFirst_AndTheRawOutputOnRequest', async () => {
    testAccount.mockResolvedValue(result({ successful: false, cause: 'AWS rejected the access key: it does not exist.', output: 'InvalidClientTokenId: The security token included in the request is invalid.' }))
    await renderPage(awsAccount)

    fireEvent.click(await screen.findByRole('button', { name: 'Test connection' }))

    expect(await screen.findByText('AWS rejected the access key: it does not exist.')).toBeInTheDocument()
    expect(screen.queryByText(/InvalidClientTokenId/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Show raw output' }))
    expect(screen.getByTestId('connection-test-output')).toHaveTextContent('InvalidClientTokenId')
  })

  it('whileEditing_TestsTheUnsavedChanges', async () => {
    testAccount.mockResolvedValue(result({}))
    await renderPage(awsAccount)
    await startEditing()

    fireEvent.click(screen.getByRole('button', { name: 'Change Secret Key' }))
    fireEvent.change(screen.getByLabelText('Secret Key'), { target: { value: 'new-secret' } })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))

    await waitFor(() => expect(testAccount).toHaveBeenCalledWith(6, { credentials: { secretKey: 'new-secret' } }))
  })

  it('notVerifiable_ExplainsWhy_AndTestsTheTargetsThatUseIt', async () => {
    testAccount.mockResolvedValue(result({ successful: false, verifiable: false }))
    testTargets.mockResolvedValue([
      { machineId: 12, machineName: 'k8s-prod', result: result({ identity: 'system:serviceaccount:squid' }) },
      { machineId: 13, machineName: 'k8s-dev', result: result({ successful: false, cause: 'The cluster rejected the token (401 Unauthorized).' }) },
    ])
    await renderPage({ ...awsAccount, accountType: DeploymentAccountType.Token, credentials: { tokenHasValue: true } })

    fireEvent.click(await screen.findByRole('button', { name: 'Test connection' }))

    expect(await screen.findByText('This account type can only be verified through the targets that use it.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Test the targets that use this account' }))

    const list = await screen.findByRole('list', { name: 'Target test results' })
    expect(within(list).getByText('k8s-prod')).toBeInTheDocument()
    expect(within(list).getByText('The cluster rejected the token (401 Unauthorized).')).toBeInTheDocument()
    expect(testTargets).toHaveBeenCalledWith(6)
  })
})

describe('account detail — summaries, history and delete', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('awsRoleAccount_ShowsItsRole_NotNoAccessKey', async () => {
    await renderPage({ ...awsAccount, accountType: DeploymentAccountType.AmazonWebServicesRoleAccount, credentials: { accessKey: 'AKIA9', secretKeyHasValue: true, roleArn: 'arn:aws:iam::9:role/deploy', sessionDuration: '900', externalIdHasValue: false } as never })

    expect(await screen.findByText('arn:aws:iam::9:role/deploy')).toBeInTheDocument()
    expect(screen.getByText('AKIA9')).toBeInTheDocument()
    expect(screen.queryByText('No access key set')).toBeNull()
  })

  it('history_ShowsWhoWhenAndWhatChanged_WithSecretsMasked', async () => {
    const modified: EventDto = {
      id: 30, category: EventCategory.DocumentModified, categoryName: 'Document modified', messageTemplate: '{Document} was modified',
      referencesJson: JSON.stringify({ DocumentType: 'DeploymentAccount', Name: 'aws', Changes: [
        { Field: 'Credentials.accessKey', OldValue: 'AKIA0', NewValue: 'AKIA1', IsSecret: false },
        { Field: 'Credentials.secretKey', OldValue: null, NewValue: null, IsSecret: true },
      ] }),
      spaceId: 1, projectId: null, releaseId: null, deploymentId: null, environmentId: null, machineId: null, serverTaskId: null,
      userId: 2, username: 'bob', establishedWith: 1, establishedWithName: 'Session', userAgent: null, occurred: '2026-11-29T10:00:00Z',
    }
    getEvents.mockResolvedValue({ events: [{ ...modified, documentId: 6 }], nextCursor: null, hasMore: false })
    await renderPage(awsAccount, '/history')

    const history = await screen.findByTestId('change-history')
    await within(history).findByText('bob')
    expect(within(history).getAllByRole('listitem').filter((li) => li.closest('[aria-label="Changed fields"]'))).toHaveLength(2)
    expect(within(history).getByText('AKIA0')).toBeInTheDocument()
    expect(within(history).getByText('AKIA1')).toBeInTheDocument()
    expect(within(history).getByText('changed (secret, value not shown)')).toBeInTheDocument()
    expect(getEvents).toHaveBeenCalledWith(expect.objectContaining({ documentType: 'DeploymentAccount', documentId: 6 }))
  })

  it('history_WithoutPermission_SaysSoInsteadOfFailing', async () => {
    getEvents.mockRejectedValue(new ApiError('Permission denied', 403, 200, { code: 403, msg: 'Permission denied', missingPermission: 'ProjectView' }))
    await renderPage(awsAccount, '/history')

    expect(await screen.findByText(/do not have permission to see the change history/)).toBeInTheDocument()
  })

  it('delete_InUse_ShowsTheServersMessageInADialog', async () => {
    deleteAccount.mockRejectedValue(new ApiError("Cannot delete: Account 6 is used by deployment target 'k8s-prod' (ID 12). Remove or change those references first.", 409, 200))
    await renderPage(awsAccount)

    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }))
    fireEvent.click(await screen.findByText('Delete'))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))

    expect((await screen.findAllByText('Still in use — not deleted')).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/used by deployment target 'k8s-prod' \(ID 12\)/).length).toBeGreaterThan(0)
  })
})
