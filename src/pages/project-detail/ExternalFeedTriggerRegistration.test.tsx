import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, AxiosHeaders } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { getChannels } from 'pages/apis/channel'
import { getPackageReferences } from 'pages/apis/deploymentProcess'
import { getExternalFeeds } from 'pages/apis/externalFeed'
import {
  changeProjectTrigger,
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
  expect(await screen.findByRole('radio', { name: /External Feed - Container Image/ })).toBeInTheDocument()
  expect(screen.getByRole('radio', { name: /External Feed - Helm Chart/ })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('radio', { name: /External Feed - Container Image/ }))
  fireEvent.click(screen.getByRole('link', { name: /Configure trigger/ }))
  expect(await screen.findByRole('heading', { name: 'Create External Feed Trigger' })).toBeInTheDocument()
})

it('summarizes the channel and the monitored container and Helm packages in the list', async () => {
  renderAt('')
  expect(await screen.findByText('Create a release when a newer package version is detected in')).toBeInTheDocument()
  expect(screen.getByText('1 container image')).toBeInTheDocument()
  expect(screen.getByText('1 Helm chart')).toBeInTheDocument()
  expect(screen.getByText('Production')).toBeInTheDocument()
})

it('allows repairing an available External Feed trigger with null configuration', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...detail, configuration: null })
  renderAt('31')
  expect(await screen.findByText(/This trigger has no usable configuration/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(await screen.findByRole('heading', { name: 'Edit Release monitor' })).toBeInTheDocument()
  expect(await screen.findByText(/Select a channel and package references to replace it/)).toBeInTheDocument()
})

it('keeps editing and enabling unavailable triggers disabled', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...detail, configuration: null, isAvailable: false, isDisabled: true })
  renderAt('31/edit')
  expect(await screen.findByText('This trigger cannot be edited.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Enable' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
})

it('explains a detail 404 and provides a link back to the list', async () => {
  vi.mocked(getProjectTrigger).mockRejectedValue(new AxiosError('Not found', undefined, undefined, undefined, {
    config: { headers: new AxiosHeaders() }, data: { code: 404, msg: 'Not found' }, headers: {}, status: 404, statusText: 'Not found',
  }))
  renderAt('31')
  expect(await screen.findByText('Trigger not found in this project or space. Return to All triggers to select another trigger.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Triggers' })).toHaveAttribute('href', '/Spaces-1/projects/web/triggers')
})

it('refreshes detail scheduling and outcome after changing state and uses the new revision', async () => {
  vi.mocked(changeProjectTrigger).mockResolvedValue({ id: 31, revision: 3, executionUserId: 8, isDisabled: true, isDeleted: false })
  vi.mocked(getProjectTrigger)
    .mockResolvedValueOnce(detail)
    .mockResolvedValue({ ...detail, revision: 3, isDisabled: true, lastOutcome: 'Disabled on server', nextDueAt: '2026-12-03T00:00:00Z' })
  renderAt('31')
  fireEvent.click(await screen.findByRole('button', { name: /Actions/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }))
  const confirmation = await screen.findByRole('dialog', { name: 'Disable trigger' })
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Disable' }))
  expect(await screen.findByText('Disabled on server')).toBeInTheDocument()
  expect(screen.getByText('Next due')).toBeInTheDocument()
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Disable trigger' })).toBeNull())
  fireEvent.click(await screen.findByRole('button', { name: /Actions/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Enable' }))
  const enableConfirmation = await screen.findByRole('dialog', { name: 'Enable trigger' })
  fireEvent.click(within(enableConfirmation).getByRole('button', { name: /Enable$/ }))
  await waitFor(() => expect(changeProjectTrigger).toHaveBeenLastCalledWith('enable', {
    projectId: 17, spaceId: 1, triggerId: 31, expectedRevision: 3,
  }))
})

it('shows the stored package references on the trigger detail page', async () => {
  renderAt('31')
  expect(await screen.findByRole('heading', { name: 'Configuration' })).toBeInTheDocument()
  expect(await screen.findByText('Production')).toBeInTheDocument()
  expect(screen.getByText('Deploy API')).toBeInTheDocument()
  expect(screen.getByText('Docker Hub')).toBeInTheDocument()
  expect(screen.getByText('Container image')).toBeInTheDocument()
  expect(screen.getByText('Helm chart')).toBeInTheDocument()
  await waitFor(() => expect(getProjectTrigger).toHaveBeenCalled())
})
