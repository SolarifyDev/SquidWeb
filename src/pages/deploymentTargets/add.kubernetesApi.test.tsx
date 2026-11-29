import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DeploymentAccountType } from 'pages/apis/deploymentAccount'
import AddDeploymentTargetPage from './add'

const register = vi.fn()
const testDraft = vi.fn()

vi.mock('pages/apis/machine', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/machine')>()),
  getMachines: () => Promise.resolve({ count: 0, machines: [] }),
  registerKubernetesApi: (...args: unknown[]) => register(...args),
  testKubernetesApiConnection: (...args: unknown[]) => testDraft(...args),
}))
vi.mock('pages/apis/environment', () => ({ getEnvironments: () => Promise.resolve({ count: 1, environments: [{ id: 1, name: 'Production' }] }) }))
vi.mock('pages/apis/targetTag', () => ({ getTargetTags: () => Promise.resolve({ targetTags: [{ name: 'web' }] }), createTargetTag: vi.fn() }))
vi.mock('pages/apis/machinePolicy', () => ({ getMachinePolicies: () => Promise.resolve({ machinePolicies: [] }) }))
vi.mock('pages/apis/serverConfiguration', () => ({ getServerConfiguration: () => Promise.resolve({}) }))
vi.mock('pages/apis/certificate', () => ({ getCertificates: () => Promise.resolve({ count: 0, certificates: [] }) }))
vi.mock('pages/apis/deploymentAccount', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/deploymentAccount')>()),
  getDeploymentAccounts: () => Promise.resolve({ count: 3, deploymentAccounts: [
    { id: 5, name: 'azure-sp', accountType: DeploymentAccountType.AzureServicePrincipal },
    { id: 10, name: 'gcp', accountType: DeploymentAccountType.GoogleCloudAccount },
    { id: 11, name: 'aws-oidc', accountType: DeploymentAccountType.AmazonWebServicesOidcAccount },
  ] }),
}))

// antd selects open on mouse down of their selector and pick an option by its title.
async function choose(label: string, option: string) {
  const field = screen.getByText(label, { selector: 'label' }).parentElement as HTMLElement
  fireEvent.mouseDown(field.querySelector('.ant-select-selector') as HTMLElement)
  const choices = await screen.findAllByTitle(option)
  fireEvent.click(choices[choices.length - 1])
}

async function openKubernetesApiForm() {
  render(<MemoryRouter><AddDeploymentTargetPage /></MemoryRouter>)

  const card = (await screen.findByText('Kubernetes API')).closest('.relative') as HTMLElement
  fireEvent.mouseEnter(card)
  fireEvent.click(within(card).getByRole('button', { name: 'Add' }))

  await screen.findByText('Add Kubernetes API')
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'k8s' } })
  await choose('Select environments', 'Production')
  await choose('Target tags', 'web')
}

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }))

describe('add a Kubernetes API target', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    register.mockResolvedValue({ machineId: 1 })
  })

  it('podServiceAccount_SendsUsePodServiceAccount_AndNoAccount', async () => {
    await openKubernetesApiForm()
    await choose('Select an authentication type', 'Pod Service Account')
    fireEvent.change(screen.getByLabelText('Kubernetes cluster URL'), { target: { value: 'https://kubernetes.default.svc' } })
    save()

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    expect(register.mock.calls[0][0]).toMatchObject({ machineName: 'k8s', environmentIds: [1], roles: ['web'], usePodServiceAccount: true, resourceReferences: [], clusterUrl: 'https://kubernetes.default.svc' })
  })

  it('aks_IsSavedWithoutAClusterUrl', async () => {
    await openKubernetesApiForm()
    await choose('Select an authentication type', 'Azure Service Principal')
    await choose('Select account', 'azure-sp')
    fireEvent.change(screen.getByLabelText('AKS cluster name'), { target: { value: 'aks1' } })
    fireEvent.change(screen.getByLabelText('AKS resource group name'), { target: { value: 'rg' } })

    expect(screen.queryByLabelText('Kubernetes cluster URL')).toBeNull()
    save()

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const sent = register.mock.calls[0][0]
    expect('clusterUrl' in sent).toBe(false)
    expect(sent).toMatchObject({ providerType: 2, usePodServiceAccount: false, resourceReferences: [{ type: 1, resourceId: 5 }] })
  })

  it('gke_SendsItsProviderConfig', async () => {
    await openKubernetesApiForm()
    await choose('Select an authentication type', 'Google Cloud Account')
    await choose('Select account', 'gcp')
    fireEvent.change(screen.getByLabelText('GKE cluster name'), { target: { value: 'gke1' } })
    fireEvent.change(screen.getByLabelText('Google Cloud project'), { target: { value: 'proj' } })
    fireEvent.change(screen.getByLabelText('Region'), { target: { value: 'us-central1' } })
    save()

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const sent = register.mock.calls[0][0]
    expect(sent.providerType).toBe(3)
    expect(JSON.parse(sent.providerConfig)).toEqual({ clusterName: 'gke1', project: 'proj', region: 'us-central1', useClusterInternalIp: 'False' })
  })

  it('awsOidc_SendsTheEksConfig_WithTheRegionLeftToTheEksUrl', async () => {
    await openKubernetesApiForm()
    await choose('Select an authentication type', 'AWS OIDC Account')
    await choose('Select account', 'aws-oidc')
    fireEvent.change(screen.getByLabelText('EKS cluster name'), { target: { value: 'eks1' } })
    fireEvent.change(screen.getByLabelText('Kubernetes cluster URL'), { target: { value: 'https://AB.gr7.eu-west-1.eks.amazonaws.com' } })

    expect(screen.getByText('eu-west-1')).toBeInTheDocument()
    save()

    await waitFor(() => expect(register).toHaveBeenCalledTimes(1))
    const sent = register.mock.calls[0][0]
    expect(sent.providerType).toBe(1)
    expect(JSON.parse(sent.providerConfig)).toEqual({ clusterName: 'eks1', region: '', useInstanceRole: false })
  })

  it('testConnection_RunsTheDraftCheckWithoutSaving_AndShowsTheCause', async () => {
    testDraft.mockResolvedValue({ successful: false, cause: 'The cluster at https://k did not answer: connection refused.', output: 'dial tcp: connect: connection refused', identity: null, verifiable: true, checkedAt: null })
    await openKubernetesApiForm()
    await choose('Select an authentication type', 'Pod Service Account')
    fireEvent.change(screen.getByLabelText('Kubernetes cluster URL'), { target: { value: 'https://k' } })

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Test connection' })) })

    expect(await screen.findByText('The cluster at https://k did not answer: connection refused.')).toBeInTheDocument()
    expect(testDraft.mock.calls[0][0]).toMatchObject({ usePodServiceAccount: true, clusterUrl: 'https://k' })
    expect(register).not.toHaveBeenCalled()
  })

  it('missingProviderFields_AreShownUnderTheirInputs_AndNothingIsSent', async () => {
    await openKubernetesApiForm()
    await choose('Select an authentication type', 'Google Cloud Account')
    await choose('Select account', 'gcp')
    save()

    const field = screen.getByLabelText('GKE cluster name').closest('.mb-5') as HTMLElement
    expect(await within(field).findByText('Enter the GKE cluster name.')).toBeInTheDocument()
    expect(register).not.toHaveBeenCalled()
  })
})
