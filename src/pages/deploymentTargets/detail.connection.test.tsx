import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EventCategory, type EventDto } from 'pages/apis/events'
import DeploymentTargetDetailPage from './detail'

const testSaved = vi.fn()
const checkHealth = vi.fn()
const getEvents = vi.fn()

const endpoint = JSON.stringify({ CommunicationStyle: 'KubernetesApi', ClusterUrl: 'https://k', Namespace: 'apps', SkipTlsVerification: 'True', ResourceReferences: [] , UsePodServiceAccount: true })
const machine = {
  id: 12, name: 'k8s-prod', isDisabled: false, roles: ['web'], environmentIds: [1], endpoint, spaceId: 1,
  healthStatus: 'Unavailable',
  healthDetail: 'The cluster rejected the token (401 Unauthorized): it has expired or was revoked.\n\nerror: You must be logged in to the server (Unauthorized)',
  healthLastChecked: '2026-11-29T10:00:00Z',
}

vi.mock('pages/apis/machine', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/machine')>()),
  getMachines: () => Promise.resolve({ count: 1, machines: [machine] }),
  testMachineConnection: (...args: unknown[]) => testSaved(...args),
  checkMachineHealth: (...args: unknown[]) => checkHealth(...args),
  getMachineUpgradeEvents: () => Promise.resolve({ machineId: 12, events: [] }),
  getMachineUpgradeLog: () => Promise.resolve({ machineId: 12, log: '' }),
  getMachineConnectionLog: () => Promise.resolve({ machineId: 12, endpoint: '', entries: [] }),
}))
vi.mock('pages/apis/environment', () => ({ getEnvironments: () => Promise.resolve({ count: 1, environments: [{ id: 1, name: 'Production' }] }) }))
vi.mock('pages/apis/deploymentAccount', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/deploymentAccount')>()), getDeploymentAccounts: () => Promise.resolve({ count: 0, deploymentAccounts: [] }) }))
vi.mock('pages/apis/targetTag', () => ({ getTargetTags: () => Promise.resolve({ targetTags: [] }) }))
vi.mock('pages/apis/certificate', () => ({ getCertificates: () => Promise.resolve({ count: 0, certificates: [] }) }))
vi.mock('pages/apis/events', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/events')>()), getEvents: (...args: unknown[]) => getEvents(...args) }))

const renderTab = (tab: string) => render(
  <MemoryRouter initialEntries={[`/Spaces-1/deployment/targets/12/${tab}`]}>
    <Routes>
      <Route path="/Spaces-1/deployment/targets/:targetId/:tab?" element={<DeploymentTargetDetailPage />} />
    </Routes>
  </MemoryRouter>,
)

describe('target detail — connection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('healthFailure_ShowsTheCauseFirst_AndTheRawOutputOnlyOnRequest', async () => {
    renderTab('connectivity')

    expect(await screen.findByTestId('health-failure-cause')).toHaveTextContent('The cluster rejected the token (401 Unauthorized): it has expired or was revoked.')
    expect(screen.getByTestId('health-failure-cause')).not.toHaveTextContent('You must be logged in')

    fireEvent.click(screen.getByRole('button', { name: 'Show raw output' }))
    expect(screen.getByText('error: You must be logged in to the server (Unauthorized)')).toBeInTheDocument()
  })

  it('checkHealth_ShowsTheStatedCauseFirst_AndTheDetailAsRawOutput', async () => {
    checkHealth.mockResolvedValue({ HealthStatus: 'Unhealthy', HealthDetail: 'Squid could not sign in to AWS: the access key was deleted.\n\nAn error occurred (InvalidClientTokenId)', cause: 'Squid could not sign in to AWS: the access key was deleted.', HealthLastChecked: '2026-11-29T12:00:00Z' })
    renderTab('connectivity')

    fireEvent.click(await screen.findByRole('button', { name: 'Check health' }))

    await waitFor(() => expect(screen.getByTestId('health-failure-cause')).toHaveTextContent('Squid could not sign in to AWS: the access key was deleted.'))
    expect(screen.getByTestId('health-failure-cause')).not.toHaveTextContent('InvalidClientTokenId')
    fireEvent.click(screen.getByRole('button', { name: 'Show raw output' }))
    expect(screen.getByText('An error occurred (InvalidClientTokenId)')).toBeInTheDocument()
  })

  it('testConnection_TestsTheSavedTarget', async () => {
    testSaved.mockResolvedValue({ successful: true, cause: null, output: null, identity: 'system:serviceaccount:squid:squid', verifiable: true, checkedAt: null })
    renderTab('connectivity')

    fireEvent.click(await screen.findByRole('button', { name: 'Test connection' }))

    expect(await screen.findByText('system:serviceaccount:squid:squid')).toBeInTheDocument()
    expect(testSaved).toHaveBeenCalledWith(12)
  })

  it('settings_ShowTheFullKubernetesConnection', async () => {
    renderTab('settings')

    fireEvent.click(await screen.findByText('Kubernetes Connection'))

    const connection = await screen.findByTestId('kubernetes-api-connection')
    expect(within(connection).getByText('Pod Service Account')).toBeInTheDocument()
    expect(within(connection).getByText('https://k')).toBeInTheDocument()
  })

  it('events_ShowTheChangeHistory_WithSecretsMasked', async () => {
    const changed: EventDto = {
      id: 40, category: EventCategory.DocumentModified, categoryName: 'Document modified', messageTemplate: '{Document} was modified',
      referencesJson: JSON.stringify({ DocumentType: 'Machine', Name: 'k8s-prod', Changes: [
        { Field: 'Namespace', OldValue: 'default', NewValue: 'apps', IsSecret: false },
        { Field: 'Proxy.Password', OldValue: 'hunter2', NewValue: 'hunter3', IsSecret: true },
      ] }),
      spaceId: 1, projectId: null, releaseId: null, deploymentId: null, environmentId: null, machineId: 12, serverTaskId: null,
      userId: 3, username: 'carol', establishedWith: 1, establishedWithName: 'Session', userAgent: null, occurred: '2026-11-29T11:00:00Z',
    }
    getEvents.mockResolvedValue({ events: [changed], nextCursor: null, hasMore: false })
    renderTab('events')

    const history = await screen.findByTestId('change-history')
    expect(await within(history).findByText('carol')).toBeInTheDocument()
    expect(within(history).getByText('apps')).toBeInTheDocument()
    expect(within(history).getByText('changed (secret, value not shown)')).toBeInTheDocument()
    expect(within(history).queryByText(/hunter/)).toBeNull()
    expect(getEvents).toHaveBeenCalledWith(expect.objectContaining({ machineId: 12, documentType: 'Machine' }))
  })
})
