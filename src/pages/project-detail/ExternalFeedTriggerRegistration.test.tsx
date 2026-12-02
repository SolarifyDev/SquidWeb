import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { getChannels } from 'pages/apis/channel'
import { getPackageReferences } from 'pages/apis/deploymentProcess'
import { getExternalFeeds } from 'pages/apis/externalFeed'
import {
  getProjectTrigger,
  getProjectTriggerHistory,
  getProjectTriggers,
  getProjectTriggerTypes,
  type ProjectTriggerDetail,
  type ProjectTriggerSummary,
} from 'pages/apis/projectTrigger'
import ProjectTriggers from './ProjectTriggers'
import { loadTriggerChannels, loadTriggerFeeds, loadTriggerPackageReferences } from './useExternalFeedTriggerOptions'

vi.mock('contexts/PermissionContext', () => ({
  usePermissions: () => ({ hasPermission: (permission: string) => permission === 'ProjectEdit', loading: false }),
}))
vi.mock('pages/apis/project', () => ({
  getProjects: vi.fn().mockResolvedValue({ projects: [{ id: 17, spaceId: 1, slug: 'web' }] }),
}))
vi.mock('pages/apis/channel', () => ({ getChannels: vi.fn() }))
vi.mock('pages/apis/environment', () => ({
  getEnvironments: vi.fn().mockResolvedValue({ count: 0, environments: [] }),
}))
vi.mock('pages/apis/machine', () => ({
  getMachines: vi.fn().mockResolvedValue({ count: 0, machines: [] }),
}))
vi.mock('pages/apis/externalFeed', () => ({ getExternalFeeds: vi.fn() }))
vi.mock('pages/apis/deploymentProcess', () => ({ getPackageReferences: vi.fn() }))
vi.mock('pages/apis/projectTrigger', () => ({
  changeProjectTrigger: vi.fn(),
  createProjectTrigger: vi.fn(),
  getProjectTrigger: vi.fn(),
  getProjectTriggerHistory: vi.fn(),
  getProjectTriggers: vi.fn(),
  getProjectTriggerTypes: vi.fn(),
  updateProjectTrigger: vi.fn(),
}))

const summary: ProjectTriggerSummary = {
  id: 31,
  projectId: 17,
  spaceId: 1,
  name: 'Release monitor',
  description: null,
  triggerType: 'ExternalFeed',
  actionType: 'CreateRelease',
  isAvailable: true,
  isDisabled: false,
  revision: 2,
  executionUserId: 8,
  lastCheckedAt: null,
  lastOutcome: 'No newer matching package version.',
  nextDueAt: null,
  createdDate: '2026-12-01T00:00:00Z',
  createdBy: 8,
  lastModifiedDate: '2026-12-01T00:00:00Z',
  lastModifiedBy: 8,
}

const detail: ProjectTriggerDetail = {
  ...summary,
  configuration: {
    schemaVersion: 1,
    channelId: 7,
    sources: [
      { actionName: 'Deploy API', packageReferenceName: 'api' },
      { actionName: 'Deploy Chart', packageReferenceName: 'platform-chart' },
    ],
  },
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[`/Spaces-1/projects/web/triggers/${path}`]}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName/triggers/*" element={<ProjectTriggers />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getProjectTriggerTypes).mockResolvedValue([{ triggerType: 'ExternalFeed', actionType: 'CreateRelease' }])
  vi.mocked(getProjectTriggers).mockResolvedValue({ totalCount: 1, items: [summary] })
  vi.mocked(getProjectTrigger).mockResolvedValue(detail)
  vi.mocked(getProjectTriggerHistory).mockResolvedValue({ totalCount: 0, items: [] })
  vi.mocked(getChannels).mockResolvedValue({
    count: 1,
    channels: [{ id: 7, name: 'Production', description: '', projectId: 17, lifecycleId: null, spaceId: 1, slug: 'production', isDefault: true }],
  })
  vi.mocked(getExternalFeeds).mockResolvedValue({
    count: 2,
    externalFeeds: [
      { id: 1, feedType: 'Docker Container Registry', feedUri: 'https://index.docker.io', username: '', name: 'Docker Hub', slug: 'docker-hub', packageAcquisitionLocationOptions: [], spaceId: 1 },
      { id: 2, feedType: 'Helm Feed', feedUri: 'https://charts.acme.io', username: '', name: 'Charts', slug: 'charts', packageAcquisitionLocationOptions: [], spaceId: 1 },
    ],
  })
  vi.mocked(getPackageReferences).mockResolvedValue({
    packageReferences: [
      { actionName: 'Deploy API', packageReferenceName: 'api', packageId: 'api', feedId: 1, feedName: 'Docker Hub' },
      { actionName: 'Deploy Chart', packageReferenceName: 'platform-chart', packageId: 'platform-chart', feedId: 2, feedName: 'Charts' },
    ],
  })
})

it('shares pending summary requests but reloads resources after they settle', async () => {
  const loaders = [
    () => loadTriggerChannels(17),
    () => loadTriggerFeeds(1),
    () => loadTriggerPackageReferences(17, 7),
  ]
  for (const load of loaders) {
    const first = load()
    const concurrent = load()
    expect(concurrent).toBe(first)
    await first
    expect(load()).not.toBe(first)
    await load()
  }
  expect(getChannels).toHaveBeenCalledTimes(2)
  expect(getExternalFeeds).toHaveBeenCalledTimes(2)
  expect(getPackageReferences).toHaveBeenCalledTimes(2)
})

it('offers a Container Image and a Helm Chart creation entry for the External Feed capability', async () => {
  renderAt('new')
  expect(await screen.findByRole('link', { name: /External Feed - Container Image/ })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /External Feed - Helm Chart/ })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('link', { name: /External Feed - Container Image/ }))
  expect(await screen.findByRole('heading', { name: 'Create External Feed Trigger' })).toBeInTheDocument()
})

it('summarizes the channel and the monitored container and Helm packages in the list', async () => {
  renderAt('')
  expect(await screen.findByText('Create a release when a newer package version is detected in')).toBeInTheDocument()
  expect(screen.getByText('1 container image')).toBeInTheDocument()
  expect(screen.getByText('1 Helm chart')).toBeInTheDocument()
  expect(screen.getByText('Production')).toBeInTheDocument()
})

it('shows the stored package references on the trigger detail page', async () => {
  renderAt('31')
  expect(await screen.findByText('Configuration')).toBeInTheDocument()
  expect(await screen.findByText('Production')).toBeInTheDocument()
  expect(screen.getByText('Deploy API')).toBeInTheDocument()
  expect(screen.getByText('Docker Hub')).toBeInTheDocument()
  expect(screen.getByText('Container image')).toBeInTheDocument()
  expect(screen.getByText('Helm chart')).toBeInTheDocument()
  await waitFor(() => expect(getProjectTrigger).toHaveBeenCalled())
})
