import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, AxiosHeaders } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { getEnvironments } from 'pages/apis/environment'
import { getMachines } from 'pages/apis/machine'
import { getChannels } from 'pages/apis/channel'
import { getPackageReferences } from 'pages/apis/deploymentProcess'
import { getExternalFeeds } from 'pages/apis/externalFeed'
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

const { hasPermission } = vi.hoisted(() => ({ hasPermission: vi.fn<[string], boolean>() }))
vi.mock('contexts/PermissionContext', () => ({
  usePermissions: () => ({ hasPermission, loading: false }),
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

const releaseHistory: Awaited<ReturnType<typeof getProjectTriggerHistory>> = {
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
    releaseId: 55,
    deploymentId: null,
    taskId: null,
    discoveredPackages: [
      { actionName: 'Deploy API', packageReferenceName: 'app', packageId: 'demo/app', feedId: 3, version: '1.0.2' },
      { actionName: null, packageReferenceName: null, packageId: null, feedId: null, version: '9.9.9' },
    ],
  }],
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
  hasPermission.mockImplementation((permission) => ['ProjectEdit', 'ReleaseCreate', 'ReleaseView', 'FeedView', 'DeploymentCreate'].includes(permission))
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

it('offers a single External Feed creation entry', async () => {
  renderAt('new')
  expect(await screen.findByRole('radio', { name: /External feed/ })).toBeInTheDocument()
  expect(screen.queryByRole('radio', { name: /Container Image/ })).toBeNull()
  expect(screen.queryByRole('radio', { name: /Helm Chart/ })).toBeNull()

  fireEvent.click(screen.getByRole('link', { name: /Configure trigger/ }))
  expect(await screen.findByRole('heading', { name: /Create External Feed trigger/ })).toBeInTheDocument()
})

it('shows why External Feed cannot be configured when the Engine does not advertise it', async () => {
  vi.mocked(getProjectTriggerTypes).mockResolvedValue([])
  renderAt('new')

  expect(await screen.findByRole('radio', { name: /External feed/i })).toBeInTheDocument()
  expect(screen.getByText('External Feed triggers are unavailable on the connected Squid Engine.')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Configure trigger/ })).not.toBeInTheDocument()
})

it.each([true, false])('shows a single Unavailable status with isDisabled=%s', async (isDisabled) => {
  vi.mocked(getProjectTriggers).mockResolvedValue({ totalCount: 1, items: [{ ...summary, isAvailable: false, isDisabled }] })
  renderAt('')

  const row = within(await screen.findByRole('row', { name: /Release monitor/ }))
  expect(row.getByText('Unavailable')).toBeInTheDocument()
  expect(row.queryByText(/^(Enabled|Disabled)$/)).not.toBeInTheDocument()
  expect(row.getByRole('button', { name: 'Actions for Release monitor' })).toBeInTheDocument()
})

it.each([true, false])('keeps row actions after disabling with FeedView=%s', async (canViewFeed) => {
  hasPermission.mockImplementation((permission) => ['ProjectEdit', 'ReleaseCreate'].includes(permission) || (canViewFeed && permission === 'FeedView'))
  vi.mocked(changeProjectTrigger).mockResolvedValueOnce({ id: 31, revision: 3, executionUserId: 8, isDisabled: true, isDeleted: false })
  renderAt('')

  const actions = await screen.findByRole('button', { name: 'Actions for Release monitor' })
  fireEvent.click(actions)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }))
  expect(await screen.findByText('Disabled')).toBeInTheDocument()
  expect(getProjectTriggers).toHaveBeenCalledTimes(1)
  fireEvent.click(actions)
  const enable = await screen.findByRole('menuitem', { name: /^Enable/ })
  if (!canViewFeed) {
    expect(enable).toHaveAttribute('aria-disabled', 'true')
    expect(enable).toHaveTextContent('Enabling requires FeedView.')
    return
  }

  vi.mocked(changeProjectTrigger).mockResolvedValueOnce({ id: 31, revision: 4, executionUserId: 8, isDisabled: false, isDeleted: false })
  fireEvent.click(enable)
  expect(await screen.findByText('Enabled')).toBeInTheDocument()
  expect(changeProjectTrigger).toHaveBeenLastCalledWith('enable', { projectId: 17, spaceId: 1, triggerId: 31, expectedRevision: 3 })
})

it('summarizes the trigger action in the list', async () => {
  vi.mocked(getProjectTriggers).mockResolvedValue({
    totalCount: 1,
    items: [{
      ...summary,
      sources: [
        { actionName: 'Deploy API', packageReferenceName: 'api' },
        { actionName: 'Deploy Chart', packageReferenceName: 'platform-chart' },
      ],
    }],
  })

  renderAt('')
  expect(await screen.findByText(
    'Create a release when a newer version of any of the 2 selected packages is pushed to the external feed connected to',
  )).toBeInTheDocument()
  expect(screen.getByText('Deploy API')).toBeInTheDocument()
  expect(screen.getByText('Deploy Chart')).toBeInTheDocument()
  expect(getProjectTrigger).not.toHaveBeenCalled()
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

it('locks all configuration fields while saving and restores editing after a failed request', async () => {
  let rejectSave!: (error: Error) => void
  vi.mocked(updateProjectTrigger).mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject }))
  renderAt('31')
  await screen.findByText(/Latest packages in channel Production/)
  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
  const name = screen.getByLabelText('Release trigger name')
  const source = await screen.findByLabelText('Select api in Deploy API')
  fireEvent.change(name, { target: { value: 'Pending update' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(name).toBeDisabled())
  expect(screen.getByLabelText('Trigger description')).toBeDisabled()
  expect(screen.getByRole('combobox')).toBeDisabled()
  expect(source).toBeDisabled()
  rejectSave(new Error('Save failed'))
  await screen.findByText('Save failed')
  expect(name).toBeEnabled()
  expect(name).toHaveValue('Pending update')
})

it('keeps unavailable triggers read-only', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...detail, configuration: null, isAvailable: false, isDisabled: true })
  renderAt('31/edit')
  expect(await screen.findByText('This trigger cannot be edited.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Enable' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
})

it('allows expanding the External Feed detail without edit permissions', async () => {
  hasPermission.mockReturnValue(false)
  renderAt('31')

  fireEvent.click(await screen.findByRole('button', { name: 'Expand all' }))
  expect(screen.getByRole('button', { name: 'Collapse Channel' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
  expect(screen.getByRole('button', { name: 'Expand Channel' })).toBeInTheDocument()
})

it('preserves the inline draft and takes untouched fields from the latest revision after a 409', async () => {
  const latest = {
    ...detail,
    revision: 5,
    description: 'Changed on the server',
    configuration: { schemaVersion: 1, channelId: 7, actionName: 'Deploy Chart', packageReferenceName: 'platform-chart' },
  }
  vi.mocked(getProjectTrigger).mockResolvedValueOnce(detail).mockResolvedValue(latest)
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(new AxiosError('Revision conflict', undefined, undefined, undefined, {
    config: { headers: new AxiosHeaders() }, data: { code: 409 }, headers: {}, status: 409, statusText: 'Conflict',
  }))
  renderAt('31')
  const name = await screen.findByLabelText('Release trigger name')
  fireEvent.change(name, { target: { value: 'Draft name' } })
  const save = screen.getByRole('button', { name: 'Save' })
  fireEvent.click(save)

  expect(await screen.findByText(/Latest revision is 5/)).toBeInTheDocument()
  expect(name).toHaveValue('Draft name')
  expect(screen.getByLabelText('Trigger description')).toHaveValue(latest.description)
  expect(within(screen.getByRole('row', { name: /Deploy API/ })).getByRole('checkbox')).not.toBeChecked()
  expect(within(screen.getByRole('row', { name: /Deploy Chart/ })).getByRole('checkbox')).toBeChecked()
  fireEvent.click(save)

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedRevision: 5,
    name: 'Draft name',
    description: latest.description,
    configuration: latest.configuration,
  })))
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

it('keeps the inline draft if the user cancels disabling the trigger', async () => {
  renderAt('31')
  const name = await screen.findByLabelText('Release trigger name')
  fireEvent.change(name, { target: { value: 'Draft name' } })

  fireEvent.click(screen.getByRole('button', { name: /Actions/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }))

  expect(name).toHaveValue('Draft name')
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  expect(changeProjectTrigger).not.toHaveBeenCalled()
})

it('shows a completed baseline check without a run or target lookups', async () => {
  hasPermission.mockReturnValue(true)
  vi.mocked(getProjectTrigger).mockResolvedValue({
    ...detail, lastCheckedAt: '2026-12-07T02:00:00Z', lastOutcome: 'External feed baseline established.',
    isDisabled: true, nextDueAt: '2026-12-07T02:01:00Z',
  })
  renderAt('31')
  await waitFor(() => expect(screen.getAllByText(/Last checked .*External feed baseline established/).length).toBeGreaterThan(0))
  expect(screen.queryByText(/Next check/)).toBeNull()
  expect(getEnvironments).not.toHaveBeenCalled()
  expect(getMachines).not.toHaveBeenCalled()
})

it('retries failed history reads without claiming the release history is empty', async () => {
  vi.mocked(getProjectTriggerHistory).mockRejectedValueOnce(new Error('History read failed'))
  renderAt('31')
  await screen.findByText('History read failed')
  expect(screen.queryByText(/hasn't created a release/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(screen.getAllByText(/hasn't created a release/).length).toBeGreaterThan(0))
  expect(getProjectTriggerHistory).toHaveBeenCalledTimes(2)
})

it('hides the historical release when the server returns no visible last release', async () => {
  vi.mocked(getProjectTriggerHistory).mockResolvedValueOnce(releaseHistory)
  vi.mocked(getProjectTrigger).mockResolvedValueOnce({ ...detail, lastReleaseId: null })
  renderAt('31')

  await screen.findByText('demo/app: 1.0.2')
  expect(screen.queryAllByText(/Release #55/)).toHaveLength(0)
  expect(screen.queryByRole('link', { name: /^Release / })).not.toBeInTheDocument()
})

it('renders discovered packages from history and the visible release from the trigger summary', async () => {
  vi.mocked(getProjectTriggerHistory).mockResolvedValueOnce(releaseHistory)
  vi.mocked(getProjectTrigger).mockResolvedValue({
    ...detail,
    lastReleaseId: 301,
    lastReleaseVersion: '1.0.3',
    lastReleaseCreatedAt: '2026-12-07T02:00:02Z',
  })

  renderAt('31')

  expect(await screen.findByText('demo/app: 1.0.2')).toBeInTheDocument()
  expect(screen.getByText('package: 9.9.9')).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: 'Release 1.0.3' }))
    .toHaveAttribute('href', '/Spaces-1/projects/web/releases/by-id/301')
  expect(getProjectTriggerHistory).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('region', { name: 'Run history' })).not.toBeInTheDocument()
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
  expect(await screen.findAllByText('This trigger has not been checked yet.')).toHaveLength(2)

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
  expect(screen.getByText('This trigger has not been checked yet.')).toBeInTheDocument()
  expect(screen.getByText("This trigger hasn't created a release yet.")).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
  expect(channelPanel).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText(/Latest packages in channel Production/)).toBeInTheDocument()

  fireEvent.click(channelPanel)
  expect(channelPanel).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Select the channel to use when selecting packages for the release')).toBeInTheDocument()
})

it('renders the list action summary from the trigger summary without fetching details', async () => {
  vi.mocked(getProjectTriggers).mockResolvedValue({
    totalCount: 1,
    items: [{ ...summary, sources: [{ actionName: 'Deploy API', packageReferenceName: 'api' }] }],
  })

  renderAt('')

  const row = await screen.findByRole('row', { name: /Release monitor/ })
  expect(within(row).getByText(/Create a release when the package api is pushed/)).toBeInTheDocument()
  expect(getProjectTrigger).not.toHaveBeenCalled()
})

it('warns before closing the tab while the detail page has unsaved edits', async () => {
  renderAt('31')

  fireEvent.change(await screen.findByLabelText('Release trigger name'), { target: { value: 'Renamed monitor' } })
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled())

  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)

  expect(event.defaultPrevented).toBe(true)
})

it('keeps stored package references that the deployment process no longer offers', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValue({
    ...detail,
    configuration: {
      schemaVersion: 1,
      channelId: 7,
      sources: [
        { actionName: 'Deploy API', packageReferenceName: 'api' },
        { actionName: 'Deploy Legacy', packageReferenceName: 'legacy' },
      ],
    },
  })

  renderAt('31')

  expect(await screen.findByText('Deploy Legacy')).toBeInTheDocument()
  expect(screen.getByText('No longer in the deployment process')).toBeInTheDocument()
  expect(screen.queryByText('Unsaved')).toBeNull()
})

it('does not label stored packages as removed from the process when feeds fail to load', async () => {
  vi.mocked(getExternalFeeds).mockRejectedValueOnce(new Error('Feed access forbidden'))
  renderAt('31')

  expect(await screen.findByText('Deploy API')).toBeInTheDocument()
  expect(await screen.findByText('Feed access forbidden')).toBeInTheDocument()
  expect(screen.queryByText('No longer in the deployment process')).toBeNull()
})

it('states ReleaseView is required instead of claiming no release was created', async () => {
  hasPermission.mockImplementation((permission) => ['ProjectEdit', 'ReleaseCreate', 'FeedView'].includes(permission))
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...detail, lastReleaseId: null })
  renderAt('31')

  await waitFor(() => expect(screen.getAllByText('Viewing releases requires ReleaseView.').length).toBeGreaterThan(0))
  expect(screen.queryByText(/hasn't created a release/)).toBeNull()
})

it('echoes, preserves, and clears useDefaultReleaseVersioning on the External Feed detail page', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValue({
    ...detail,
    configuration: {
      schemaVersion: 1,
      channelId: 7,
      sources: [{ actionName: 'Deploy API', packageReferenceName: 'api' }],
      useDefaultReleaseVersioning: true,
    },
  })
  renderAt('31')

  const checkbox = await screen.findByRole('checkbox', { name: 'Use default Squid release versioning' })
  expect(checkbox).toBeChecked()

  fireEvent.click(within(screen.getByRole('row', { name: /Deploy Chart/ })).getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: {
      schemaVersion: 1,
      channelId: 7,
      sources: [
        { actionName: 'Deploy API', packageReferenceName: 'api' },
        { actionName: 'Deploy Chart', packageReferenceName: 'platform-chart' },
      ],
      useDefaultReleaseVersioning: true,
    },
  })))

  fireEvent.click(await screen.findByRole('checkbox', { name: 'Use default Squid release versioning' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledTimes(2))
  const secondConfig = vi.mocked(updateProjectTrigger).mock.calls[1][0].configuration
  expect('useDefaultReleaseVersioning' in secondConfig).toBe(false)
})
