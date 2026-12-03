import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import AddSshForm from './AddSshForm'
import DeploymentTargetDetailPage from './detail'
import { SSH_FINGERPRINT_PLACEHOLDER } from './detailModel'

let sshEndpoint: Record<string, unknown> = {}
const machine = () => ({ id: 12, name: 'ssh-box', isDisabled: false, roles: ['web'], environmentIds: [1], endpoint: JSON.stringify(sshEndpoint), spaceId: 1, healthStatus: 'Healthy' })

vi.mock('pages/apis/machine', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/machine')>()),
  getMachines: () => Promise.resolve({ count: 1, machines: [machine()] }),
  getMachineUpgradeEvents: () => Promise.resolve({ machineId: 12, events: [] }),
  getMachineConnectionLog: () => Promise.resolve({ machineId: 12, endpoint: '', entries: [] }),
}))
vi.mock('pages/apis/environment', () => ({ getEnvironments: () => Promise.resolve({ count: 1, environments: [{ id: 1, name: 'Production' }] }) }))
vi.mock('pages/apis/deploymentAccount', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/deploymentAccount')>()), getDeploymentAccounts: () => Promise.resolve({ count: 0, deploymentAccounts: [] }) }))
vi.mock('pages/apis/targetTag', () => ({ getTargetTags: () => Promise.resolve({ targetTags: [] }), createTargetTag: vi.fn() }))
vi.mock('pages/apis/machinePolicy', () => ({ getMachinePolicies: () => Promise.resolve({ machinePolicies: [] }) }))
vi.mock('pages/apis/serverConfiguration', () => ({ getServerConfiguration: () => Promise.resolve({}) }))
vi.mock('pages/apis/certificate', () => ({ getCertificates: () => Promise.resolve({ count: 0, certificates: [] }) }))

const renderSettings = () => render(
  <MemoryRouter initialEntries={['/Spaces-1/deployment/targets/12/settings']}>
    <Routes><Route path="/Spaces-1/deployment/targets/:targetId/:tab?" element={<DeploymentTargetDetailPage />} /></Routes>
  </MemoryRouter>,
)

describe('add SSH target — fingerprint copy', () => {
  it('fingerprintField_ExplainsLearnOnFirstUse_AndSuggestsOnlySha256', async () => {
    render(<MemoryRouter><AddSshForm spaceId={1} spaceSlug="Spaces-1" onCancel={vi.fn()} onCreated={vi.fn()} /></MemoryRouter>)

    const field = await screen.findByPlaceholderText(SSH_FINGERPRINT_PLACEHOLDER)
    expect(field.getAttribute('placeholder')).toMatch(/^SHA256:/)
    expect(field.getAttribute('placeholder')).not.toMatch(/MD5/i)
    expect(screen.getByText(/learns the host key on the first connection/)).toBeInTheDocument()
    expect(screen.getByText(/connection is refused unless the host key matches/)).toBeInTheDocument()
    expect(screen.queryByText(/skip host fingerprint validation/)).toBeNull()
  })
})

describe('target detail — SSH host key', () => {
  it('learnedFingerprint_IsShownReadOnly_WithTheExplanation', async () => {
    sshEndpoint = { CommunicationStyle: 'Ssh', Host: 'h', Fingerprint: '', LearnedFingerprint: 'SHA256:learnedkey' }
    renderSettings()

    fireEvent.click(await screen.findByText('SSH Host Key'))

    const learned = await screen.findByTestId('ssh-learned-fingerprint')
    expect(learned).toHaveTextContent('SHA256:learnedkey')
    expect(learned).toHaveTextContent('Learned on the first connection')
    expect(learned.querySelector('input')).toBeNull()
  })

  it('enteredFingerprint_IsShownAsEnforced_NotAsLearned', async () => {
    sshEndpoint = { CommunicationStyle: 'Ssh', Host: 'h', Fingerprint: 'SHA256:typedkey', LearnedFingerprint: 'SHA256:stale' }
    renderSettings()

    fireEvent.click(await screen.findByText('SSH Host Key'))

    expect(await screen.findByText('SHA256:typedkey')).toBeInTheDocument()
    expect(screen.queryByTestId('ssh-learned-fingerprint')).toBeNull()
  })
})
