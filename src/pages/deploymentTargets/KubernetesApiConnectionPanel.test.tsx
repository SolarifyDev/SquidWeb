import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import { DeploymentAccountType, type DeploymentAccountDto } from 'pages/apis/deploymentAccount'
import type { MachineDto } from 'pages/apis/machine'
import KubernetesApiConnectionPanel from './KubernetesApiConnectionPanel'

const updateMachine = vi.fn()
const testDraft = vi.fn()
const testEdited = vi.fn()
const testSaved = vi.fn()

vi.mock('pages/apis/machine', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/machine')>()),
  updateMachine: (...args: unknown[]) => updateMachine(...args),
  testKubernetesApiConnection: (...args: unknown[]) => testDraft(...args),
  testEditedMachineConnection: (...args: unknown[]) => testEdited(...args),
  testMachineConnection: (...args: unknown[]) => testSaved(...args),
}))
vi.mock('pages/apis/certificate', () => ({ getCertificates: () => Promise.resolve({ count: 1, certificates: [{ id: 2, name: 'cluster-ca' }] }) }))

const accounts = [{ id: 6, spaceId: 1, name: 'aws-prod', slug: 'aws-prod', accountType: DeploymentAccountType.AmazonWebServicesAccount, credentials: null }] as DeploymentAccountDto[]

const eksEndpoint = {
  CommunicationStyle: 'KubernetesApi', ClusterUrl: 'https://ABC.gr7.us-west-2.eks.amazonaws.com', Namespace: 'apps', SkipTlsVerification: 'False',
  ProviderType: 1, ProviderConfig: JSON.stringify({ clusterName: 'eks-prod', region: '', useInstanceRole: false, assumeRoleArn: 'arn:aws:iam::1:role/deploy' }),
  Proxy: { Host: 'proxy.corp', Port: '3128', Username: 'svc', Password: '***' },
  ResourceReferences: [{ Type: 1, ResourceId: 6 }, { Type: 3, ResourceId: 2 }],
}

const machine = { id: 12, name: 'k8s-prod', roles: ['web'], environmentIds: [1], endpoint: JSON.stringify(eksEndpoint) } as unknown as MachineDto

const renderPanel = (onSaved = vi.fn()) => render(
  <MemoryRouter>
    <KubernetesApiConnectionPanel machine={machine} accounts={accounts} spaceId={1} spaceSlug="Spaces-1" onSaved={onSaved} />
  </MemoryRouter>,
)

const rowValue = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement

describe('Kubernetes API connection on the target page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('showsEveryConnectionSetting_IncludingTheProviderAndProxy', async () => {
    renderPanel()

    expect(await screen.findByText('cluster-ca')).toBeInTheDocument()
    expect(rowValue('Authentication')).toHaveTextContent('AWS Account')
    expect(rowValue('Account')).toHaveTextContent('aws-prod')
    expect(rowValue('Cluster URL')).toHaveTextContent('https://ABC.gr7.us-west-2.eks.amazonaws.com')
    expect(rowValue('Skip TLS verification')).toHaveTextContent('No')
    expect(rowValue('Default namespace')).toHaveTextContent('apps')
    expect(rowValue('Cloud provider')).toHaveTextContent('Amazon EKS')
    expect(rowValue('EKS cluster name')).toHaveTextContent('eks-prod')
    expect(rowValue('AWS region')).toHaveTextContent('us-west-2 (from the cluster URL)')
    expect(rowValue('Assume role')).toHaveTextContent('arn:aws:iam::1:role/deploy')
    expect(rowValue('Proxy')).toHaveTextContent('proxy.corp:3128 as svc (password set)')
    expect(rowValue('Pod service account')).toHaveTextContent('No')
  })

  it('edit_SavesTheWholeConnection_KeepingTheStoredProxyPassword', async () => {
    const onSaved = vi.fn()
    updateMachine.mockResolvedValue({ ...machine, name: 'k8s-prod' })
    renderPanel(onSaved)

    fireEvent.click(await screen.findByRole('button', { name: 'Edit connection' }))
    fireEvent.change(screen.getByLabelText('Default Kubernetes namespace'), { target: { value: 'web' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save connection' }))

    await waitFor(() => expect(updateMachine).toHaveBeenCalledTimes(1))
    const sent = updateMachine.mock.calls[0][0]
    expect(sent).toMatchObject({
      machineId: 12, clusterUrl: 'https://ABC.gr7.us-west-2.eks.amazonaws.com', namespace: 'web', skipTlsVerification: false, providerType: 1, usePodServiceAccount: false,
      resourceReferences: [{ type: 1, resourceId: 6 }, { type: 3, resourceId: 2 }],
      proxy: { host: 'proxy.corp', port: '3128', username: 'svc', password: '' },
    })
    expect(JSON.parse(sent.providerConfig)).toEqual({ clusterName: 'eks-prod', region: '', useInstanceRole: false, assumeRoleArn: 'arn:aws:iam::1:role/deploy' })
    expect(onSaved).toHaveBeenCalled()
  })

  it('edit_ShowsServerFieldErrorsUnderTheirInputs', async () => {
    updateMachine.mockRejectedValue(new ApiError('Validation failed', 400, 200, { code: 400, fieldErrors: [{ field: 'ProviderConfig.ClusterName', message: 'No EKS cluster named eks-prod in us-west-2' }] }))
    renderPanel()

    fireEvent.click(await screen.findByRole('button', { name: 'Edit connection' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save connection' }))

    const field = screen.getByLabelText('EKS cluster name').closest('.mb-5') as HTMLElement
    expect(await within(field).findByText('No EKS cluster named eks-prod in us-west-2')).toBeInTheDocument()
  })

  it('testBeforeSaving_TestsTheUnsavedSettingsAgainstThisTarget_KeepingTheStoredProxyPassword', async () => {
    testEdited.mockResolvedValue({ successful: true, cause: null, output: null, identity: 'arn:aws:sts::1:assumed-role/deploy', verifiable: true, checkedAt: null })
    renderPanel()

    fireEvent.click(await screen.findByRole('button', { name: 'Edit connection' }))
    fireEvent.change(screen.getByLabelText('Kubernetes cluster URL'), { target: { value: 'https://new.eks.example' } })
    fireEvent.change(screen.getByLabelText('AWS region'), { target: { value: 'eu-west-1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))

    expect(await screen.findByText('arn:aws:sts::1:assumed-role/deploy')).toBeInTheDocument()
    expect(testEdited).toHaveBeenCalledTimes(1)
    expect(testEdited.mock.calls[0][0]).toBe(12)
    expect(testEdited.mock.calls[0][1]).toMatchObject({ environmentIds: [1], clusterUrl: 'https://new.eks.example', proxy: { host: 'proxy.corp', port: '3128', username: 'svc', password: '' } })
    expect(testDraft).not.toHaveBeenCalled()
    expect(updateMachine).not.toHaveBeenCalled()
    expect(testSaved).not.toHaveBeenCalled()
  })

  it('testSavedTarget_ShowsTheCauseThenTheRawOutput', async () => {
    testSaved.mockResolvedValue({ successful: false, cause: 'EKS rejected the credentials: the IAM user is not mapped in aws-auth.', output: 'error: You must be logged in to the server (Unauthorized)', identity: null, verifiable: true, checkedAt: null })
    renderPanel()

    fireEvent.click(await screen.findByRole('button', { name: 'Test connection' }))

    expect(await screen.findByText('EKS rejected the credentials: the IAM user is not mapped in aws-auth.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show raw output' }))
    expect(screen.getByTestId('connection-test-output')).toHaveTextContent('Unauthorized')
    expect(testSaved).toHaveBeenCalledWith(12)
  })
})
