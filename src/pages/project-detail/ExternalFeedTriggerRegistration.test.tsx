import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, AxiosHeaders } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { getChannels } from 'pages/apis/channel'
import { getPackageReferences } from 'pages/apis/deploymentProcess'
import { getExternalFeeds } from 'pages/apis/externalFeed'
import { getRelease } from 'pages/apis/release'
import {
  changeProjectTrigger,
  getProjectTrigger,
  getProjectTriggerHistory,
  getProjectTriggers,
  getProjectTriggerTypes,
  updateProjectTrigger,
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
vi.mock('pages/apis/release', () => ({ getRelease: vi.fn() }))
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
  channelId: 7,
  channelName: 'Production',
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

it('offers a single External Feed creation entry', async () => {
  renderAt('new')
  expect(await screen.findByRole('radio', { name: /External feed/ })).toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: /Container Image/ })).toBeNull()
  expect(screen.queryByRole('radio', { name: /Helm Chart/ })).toBeNull()

  fireEvent.click(screen.getByRole('link', { name: /Configure trigger/ }))
  expect(await screen.findByRole('heading', { name: /Create External Feed trigger/ })).toBeInTheDocument()
})

it('summarizes the trigger action in the list', async () => {
  renderAt('')
  expect(await screen.findByText(
    'Create a release when a newer version of any of the 2 selected packages is pushed to the external feed connected to',
  )).toBeInTheDocument()
  expect(screen.getByText('Deploy API')).toBeInTheDocument()
  expect(screen.getByText('Deploy Chart')).toBeInTheDocument()
})

it('edits an External Feed trigger inline and enables Save only after changes', async () => {
  renderAt('31')
  const nameInput = await screen.findByLabelText('Release trigger name')
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  const save = screen.getByRole('button', { name: 'Save' })
  expect(save).toBeDisabled()

  fireEvent.change(nameInput, { target: { value: 'Renamed monitor' } })
  await waitFor(() => expect(save).toBeEnabled())

  fireEvent.click(save)
  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    projectId: 17,
    spaceId: 1,
    triggerType: 'ExternalFeed',
    actionType: 'CreateRelease',
    triggerId: 31,
    expectedRevision: 2,
    name: 'Renamed monitor',
    description: null,
    configuration: detail.configuration,
  })))
  expect(await screen.findByText('Trigger updated.')).toBeInTheDocument()
})

it('keeps unavailable triggers read-only', async () => {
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

it('toggles the trigger from the detail actions menu without a confirmation dialog', async () => {
  vi.mocked(changeProjectTrigger).mockResolvedValue({ id: 31, revision: 3, executionUserId: 8, isDisabled: true, isDeleted: false })
  vi.mocked(getProjectTrigger)
    .mockResolvedValueOnce(detail)
    .mockResolvedValue({ ...detail, revision: 3, isDisabled: true, lastOutcome: 'Disabled on server', nextDueAt: '2026-12-03T00:00:00Z' })
  renderAt('31')
  fireEvent.click(await screen.findByRole('button', { name: /Actions/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }))
  await waitFor(() => expect(changeProjectTrigger).toHaveBeenLastCalledWith('disable', {
    projectId: 17, spaceId: 1, triggerId: 31, expectedRevision: 2,
  }))
  await waitFor(() => expect(screen.getByText('This trigger is currently disabled')).toBeInTheDocument())
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: /Actions/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Enable' }))
  await waitFor(() => expect(changeProjectTrigger).toHaveBeenLastCalledWith('enable', {
    projectId: 17, spaceId: 1, triggerId: 31, expectedRevision: 3,
  }))
})

it('deletes the trigger from the detail actions menu after confirmation', async () => {
  vi.mocked(changeProjectTrigger).mockResolvedValueOnce({
    id: 31, revision: 3, executionUserId: 8, isDisabled: false, isDeleted: true,
  })
  renderAt('31')

  fireEvent.click(await screen.findByRole('button', { name: /Actions/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))

  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText(/Release monitor/)).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

  await waitFor(() => expect(changeProjectTrigger).toHaveBeenCalledWith('delete', {
    projectId: 17, spaceId: 1, triggerId: 31, expectedRevision: 2,
  }))
})

it('renders discovered packages and the last release from history', async () => {
  vi.mocked(getProjectTriggerHistory).mockResolvedValue({
    totalCount: 1,
    items: [{
      id: 1001,
      triggerId: 31,
      revision: 2,
      executionUserId: 8,
      triggerType: 'ExternalFeed',
      actionType: 'CreateRelease',
      observedAt: '2026-12-07T02:00:00Z',
      completedAt: '2026-12-07T02:00:02Z',
      status: 'ReleaseCreated',
      reason: null,
      attempts: 1,
      environmentId: null,
      machineId: null,
      baselineDeploymentId: null,
      releaseId: 301,
      deploymentId: null,
      taskId: null,
      discoveredPackages: [
        { actionName: 'Deploy API', packageReferenceName: 'app', packageId: 'demo/app', feedId: 3, version: '1.0.2' },
        { actionName: null, packageReferenceName: null, packageId: null, feedId: null, version: '9.9.9' },
      ],
    }],
  })
  vi.mocked(getRelease).mockResolvedValue({
    id: 301,
    version: '1.0.3',
    channelId: 7,
    projectId: 17,
    spaceId: 1,
    assembled: '2026-12-07T02:00:02Z',
    lastModified: '2026-12-07T02:00:02Z',
  })

  renderAt('31')

  expect(await screen.findByText('demo/app: 1.0.2')).toBeInTheDocument()
  expect(screen.getByText('package: 9.9.9')).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Release 1.0.3' }))
    .toHaveAttribute('href', '/Spaces-1/projects/web/releases/by-id/301')
})

it('shows the stored package references on the trigger detail page', async () => {
  renderAt('31')
  expect(await screen.findByText(/Latest packages in channel Production/)).toBeInTheDocument()
  expect(screen.getByText('Deploy API')).toBeInTheDocument()
  expect(screen.getByText('Deploy Chart')).toBeInTheDocument()
  expect(screen.getByText('api')).toBeInTheDocument()
  expect(screen.getByText('platform-chart')).toBeInTheDocument()

  fireEvent.change(screen.getByPlaceholderText('Search by step or package name'), { target: { value: 'platform' } })
  expect(screen.queryByText('Deploy API')).not.toBeInTheDocument()
  expect(screen.getByText('Deploy Chart')).toBeInTheDocument()

  fireEvent.change(screen.getByPlaceholderText('Search by step or package name'), { target: { value: 'no-match' } })
  expect(screen.getByText('No package references match your search.')).toBeInTheDocument()

  await waitFor(() => expect(getProjectTrigger).toHaveBeenCalled())
})

it('expands and collapses every detail section independently', async () => {
  renderAt('31')
  await screen.findByText(/Latest packages in channel Production/)

  const channelPanel = screen.getAllByRole('button').find((button) =>
    button.hasAttribute('aria-expanded') && button.textContent?.includes('Channel'))
  expect(channelPanel).toBeDefined()
  if (!channelPanel) throw new Error('Channel section not found')
  expect(channelPanel).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText('This trigger hasn\'t executed yet.')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
  expect(channelPanel).toHaveAttribute('aria-expanded', 'true')
  for (const prompt of [
    'Enter a name for your release trigger.',
    'Enter a description for your trigger.',
    'Select the channel to use when selecting packages for the release',
    'Select the packages that will be used to trigger release creation.',
    'See details about the most recent trigger execution.',
    'See details about the most recent trigger execution that resulted in a new release.',
  ]) {
    expect(screen.getByText(prompt)).toBeInTheDocument()
  }
  expect(screen.getByText(/This trigger hasn't executed yet\. Squid will run it every minute/)).toBeInTheDocument()
  expect(screen.getByText("This trigger hasn't created a release yet.")).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
  expect(channelPanel).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText(/Latest packages in channel Production/)).toBeInTheDocument()

  fireEvent.click(channelPanel)
  expect(channelPanel).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Select the channel to use when selecting packages for the release')).toBeInTheDocument()
})
