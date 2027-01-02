import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, AxiosHeaders } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { getChannels } from 'pages/apis/channel'
import { getPackageReferences } from 'pages/apis/deploymentProcess'
import { getExternalFeeds } from 'pages/apis/externalFeed'
import { getLifecycles } from 'pages/apis/lifecycle'
import {
  createProjectTrigger,
  getProjectTrigger,
  updateProjectTrigger,
  type ProjectTriggerDetail,
} from 'pages/apis/projectTrigger'
import ExternalFeedTriggerEditor from './ExternalFeedTriggerEditor'

vi.mock('pages/apis/channel', () => ({ getChannels: vi.fn() }))
vi.mock('pages/apis/externalFeed', () => ({ getExternalFeeds: vi.fn() }))
vi.mock('pages/apis/deploymentProcess', () => ({ getPackageReferences: vi.fn() }))
vi.mock('pages/apis/lifecycle', () => ({ getLifecycles: vi.fn() }))
vi.mock('pages/apis/projectTrigger', () => ({
  createProjectTrigger: vi.fn(),
  getProjectTrigger: vi.fn(),
  updateProjectTrigger: vi.fn(),
}))

const scope = { projectId: 17, spaceId: 1 }
const change = { id: 31, revision: 3, executionUserId: 8, isDisabled: false, isDeleted: false }

const channels = [
  { id: 7, name: 'Production', description: '', projectId: 17, lifecycleId: 11, spaceId: 1, slug: 'production', isDefault: true },
  { id: 8, name: 'Staging', description: '', projectId: 17, lifecycleId: null, spaceId: 1, slug: 'staging', isDefault: false },
]

const feeds = [
  { id: 1, feedType: 'Docker Container Registry', feedUri: 'https://index.docker.io', username: '', name: 'Docker Hub', slug: 'docker-hub', packageAcquisitionLocationOptions: [], spaceId: 1 },
  { id: 2, feedType: 'Helm Feed', feedUri: 'https://charts.acme.io', username: '', name: 'Charts', slug: 'charts', packageAcquisitionLocationOptions: [], spaceId: 1 },
  { id: 3, feedType: 'NuGet Feed', feedUri: 'https://api.nuget.org/v3/index.json', username: '', name: 'NuGet', slug: 'nuget', packageAcquisitionLocationOptions: [], spaceId: 1 },
]

const packageReferences = [
  { actionName: 'Deploy API', packageReferenceName: 'api', packageId: 'api', feedId: 1, feedName: 'Docker Hub' },
  { actionName: 'Deploy Chart', packageReferenceName: 'platform-chart', packageId: 'platform-chart', feedId: 2, feedName: 'Charts' },
  { actionName: 'Deploy NuGet', packageReferenceName: 'pkg', packageId: 'pkg', feedId: 3, feedName: 'NuGet' },
  { actionName: 'Deploy Dynamic', packageReferenceName: 'dynamic', packageId: '#{Package.Id}', feedId: 1, feedName: 'Docker Hub' },
]

const lifecycle = {
  id: 11,
  name: 'Default',
  slug: 'default',
  description: null,
  spaceId: 1,
  json: '',
  lastModifiedOn: null,
  lastModifiedBy: '',
  phases: [
    { id: 1, lifecycleId: 11, name: 'TEST', sortOrder: 1, automaticDeploymentTargetIds: [], optionalDeploymentTargetIds: [], minimumEnvironmentsBeforePromotion: 0, isOptionalPhase: false, isPriorityPhase: false },
    { id: 2, lifecycleId: 11, name: 'PRD', sortOrder: 2, automaticDeploymentTargetIds: [], optionalDeploymentTargetIds: [], minimumEnvironmentsBeforePromotion: 0, isOptionalPhase: false, isPriorityPhase: false },
  ],
  lifecycle: {
    id: 11, name: 'Default', spaceId: 1, slug: 'default',
    releaseRetentionUnit: 0 as const, releaseRetentionQuantity: 0, releaseRetentionKeepForever: true,
    tentacleRetentionUnit: 0 as const, tentacleRetentionQuantity: 0, tentacleRetentionKeepForever: true,
  },
}

const trigger: ProjectTriggerDetail = {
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
  lastOutcome: null,
  nextDueAt: null,
  createdDate: '2026-12-01T00:00:00Z',
  createdBy: 8,
  lastModifiedDate: '2026-12-01T00:00:00Z',
  lastModifiedBy: 8,
  configuration: { schemaVersion: 1, channelId: 7, actionName: 'Deploy API', packageReferenceName: 'api' },
}

function requestError(status: number, msg: string) {
  return new AxiosError(`Request failed with status code ${status}`, undefined, undefined, undefined, {
    config: { headers: new AxiosHeaders() },
    data: { code: status, msg },
    headers: {},
    status,
    statusText: msg,
  })
}

function renderEditor(props?: { trigger?: ProjectTriggerDetail; projectLifecycleId?: number }) {
  const onSaved = vi.fn()
  render(
    <MemoryRouter initialEntries={['/Spaces-1/projects/web/triggers/new']}>
      <Routes>
        <Route path="/:space/projects/:projectName/triggers/*" element={
          <ExternalFeedTriggerEditor
            scope={scope}
            trigger={props?.trigger}
            projectLifecycleId={props?.projectLifecycleId}
            cancelPath="/triggers"
            onNotFound={vi.fn()}
            onSaved={onSaved}
          />
        } />
      </Routes>
    </MemoryRouter>,
  )
  return onSaved
}

async function chooseChannel(label: string) {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Channel' }))
  fireEvent.click(await screen.findByText(label))
}

async function toggleSource(rowName: RegExp) {
  const row = await screen.findByRole('row', { name: rowName })
  fireEvent.click(within(row).getByRole('checkbox'))
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getChannels).mockResolvedValue({ count: channels.length, channels })
  vi.mocked(getExternalFeeds).mockResolvedValue({ count: feeds.length, externalFeeds: feeds })
  vi.mocked(getPackageReferences).mockResolvedValue({ packageReferences })
  vi.mocked(getLifecycles).mockResolvedValue({ count: 1, lifecycles: [lifecycle] })
  vi.mocked(createProjectTrigger).mockResolvedValue(change)
  vi.mocked(updateProjectTrigger).mockResolvedValue(change)
  vi.mocked(getProjectTrigger).mockResolvedValue(trigger)
})

it('creates a trigger from the selected channel and checked package sources', async () => {
  const onSaved = renderEditor()
  expect(await screen.findByRole('heading', { name: /Create External Feed trigger/ })).toBeInTheDocument()
  fireEvent.change(screen.getByPlaceholderText('Release trigger name'), { target: { value: '  Release monitor  ' } })
  await chooseChannel('Production')
  await toggleSource(/Deploy API/)
  await toggleSource(/Deploy Chart/)

  expect(await screen.findByText('Lifecycle preview')).toBeInTheDocument()
  expect(await screen.findByText('TEST')).toBeInTheDocument()
  expect(screen.getByText('PRD')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Edit lifecycle/ }))
    .toHaveAttribute('href', '/Spaces-1/lifecycles')
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith({
    projectId: 17,
    spaceId: 1,
    triggerType: 'ExternalFeed',
    actionType: 'CreateRelease',
    name: 'Release monitor',
    description: null,
    isDisabled: false,
    configuration: {
      schemaVersion: 1,
      channelId: 7,
      sources: [
        { actionName: 'Deploy API', packageReferenceName: 'api' },
        { actionName: 'Deploy Chart', packageReferenceName: 'platform-chart' },
      ],
    },
  }))
  expect(onSaved).toHaveBeenCalledWith(change)
  expect(getPackageReferences).toHaveBeenCalledWith(17, { channelId: 7 }, expect.anything())
  expect(screen.queryByText(/Deploy NuGet/)).toBeNull()
})

it('previews the project lifecycle when the selected channel has no lifecycle of its own', async () => {
  renderEditor({ projectLifecycleId: 11 })
  await chooseChannel('Staging')

  expect(await screen.findByText('TEST')).toBeInTheDocument()
  expect(screen.getByText('PRD')).toBeInTheDocument()
})

it('requires a name, channel and at least one package source before creating', async () => {
  renderEditor()
  fireEvent.click(await screen.findByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  expect(await screen.findByText('Enter a name.')).toBeInTheDocument()
  expect(await screen.findByText('Select a channel.')).toBeInTheDocument()

  fireEvent.change(screen.getByPlaceholderText('Release trigger name'), { target: { value: 'Release monitor' } })
  await chooseChannel('Production')
  await screen.findByRole('row', { name: /Deploy API/ })
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  expect(await screen.findByText('Select at least one package reference to monitor.')).toBeInTheDocument()
  expect(createProjectTrigger).not.toHaveBeenCalled()
})

it('filters the trigger sources by step or package name', async () => {
  renderEditor()
  await chooseChannel('Production')
  expect(await screen.findByRole('row', { name: /Deploy API/ })).toBeInTheDocument()

  fireEvent.change(screen.getByPlaceholderText('Search by step or package name'), { target: { value: 'chart' } })
  expect(screen.queryByRole('row', { name: /Deploy API/ })).toBeNull()
  expect(screen.getByRole('row', { name: /Deploy Chart/ })).toBeInTheDocument()
})

it('keeps Helm OCI sources visible but prevents choosing them for a new trigger', async () => {
  vi.mocked(getExternalFeeds).mockResolvedValue({
    count: 2,
    externalFeeds: [feeds[0], { ...feeds[1], feedUri: 'oci://registry.example.com/charts' }],
  })
  renderEditor()
  await chooseChannel('Production')
  const row = await screen.findByRole('row', { name: /Deploy Chart/ })
  expect(within(row).getByRole('checkbox')).toBeDisabled()
  expect(within(row).getByText(/Helm OCI repositories are not supported/)).toBeInTheDocument()
  expect(screen.getByLabelText('Select api in Deploy API')).toBeEnabled()
})

it('disables package sources whose package ID cannot be resolved', async () => {
  renderEditor()
  await chooseChannel('Production')
  const row = await screen.findByRole('row', { name: /Deploy Dynamic/ })
  expect(within(row).getByRole('checkbox')).toBeDisabled()
  expect(within(row).getByText('The package ID is not a concrete value.')).toBeInTheDocument()
})

it('keeps the stored legacy configuration when only the name changes', async () => {
  renderEditor({ trigger })
  expect(await screen.findByText(/legacy single-package configuration/)).toBeInTheDocument()
  await screen.findByRole('row', { name: /Deploy API/ })
  fireEvent.change(screen.getByPlaceholderText('Release trigger name'), { target: { value: 'Renamed' } })
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    triggerId: 31,
    expectedRevision: 2,
    triggerType: 'ExternalFeed',
    actionType: 'CreateRelease',
    name: 'Renamed',
    configuration: trigger.configuration,
  })))
})

it('converts a legacy configuration to sources when the monitored packages change', async () => {
  renderEditor({ trigger })
  await toggleSource(/Deploy Chart/)
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    expectedRevision: 2,
    configuration: {
      schemaVersion: 1,
      channelId: 7,
      sources: [
        { actionName: 'Deploy API', packageReferenceName: 'api' },
        { actionName: 'Deploy Chart', packageReferenceName: 'platform-chart' },
      ],
    },
  })))
  expect(vi.mocked(updateProjectTrigger).mock.calls[0][0].configuration).not.toHaveProperty('actionName')
})

it('clears checked sources when the channel changes', async () => {
  renderEditor({ trigger })
  await chooseChannel('Staging')
  const apiRow = await screen.findByRole('row', { name: /Deploy API/ })
  expect(within(apiRow).getByRole('checkbox')).not.toBeChecked()

  await toggleSource(/Deploy Chart/)
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: {
      schemaVersion: 1,
      channelId: 8,
      sources: [{ actionName: 'Deploy Chart', packageReferenceName: 'platform-chart' }],
    },
  })))
})

it('keeps sources cleared when the channel changes back to the original channel', async () => {
  renderEditor({ trigger })
  await chooseChannel('Staging')
  await toggleSource(/Deploy Chart/)
  await chooseChannel('Production')

  const apiRow = await screen.findByRole('row', { name: /Deploy API/ })
  expect(within(apiRow).getByRole('checkbox')).not.toBeChecked()
  const chartRow = await screen.findByRole('row', { name: /Deploy Chart/ })
  expect(within(chartRow).getByRole('checkbox')).not.toBeChecked()
})

it('waits for package references before allowing a stored source to be saved', async () => {
  let resolveReferences!: (response: Awaited<ReturnType<typeof getPackageReferences>>) => void
  vi.mocked(getPackageReferences).mockReturnValueOnce(new Promise((resolve) => { resolveReferences = resolve }))
  renderEditor({ trigger })

  await waitFor(() => expect(getPackageReferences).toHaveBeenCalled())
  const save = screen.getByRole('button', { name: 'Save changes' })
  expect(save).toBeDisabled()
  fireEvent.click(save)
  expect(updateProjectTrigger).not.toHaveBeenCalled()

  resolveReferences({ packageReferences: [{ ...packageReferences[0], stepIsDisabled: true }] })
  expect(await screen.findByText('This step is disabled.')).toBeInTheDocument()
  fireEvent.click(save)

  expect(await screen.findByText(/These steps are disabled:/)).toBeInTheDocument()
  expect(updateProjectTrigger).not.toHaveBeenCalled()
})

it('blocks saving sources that belong to a disabled step', async () => {
  vi.mocked(getPackageReferences).mockResolvedValue({
    packageReferences: [
      ...packageReferences,
      { actionName: 'Deploy Legacy', packageReferenceName: 'legacy', packageId: 'legacy', feedId: 1, feedName: 'Docker Hub', stepIsDisabled: true },
    ],
  })
  renderEditor({
    trigger: {
      ...trigger,
      configuration: { schemaVersion: 1, channelId: 7, actionName: 'Deploy Legacy', packageReferenceName: 'legacy' },
    },
  })

  expect(await screen.findByText('This step is disabled.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  expect(await screen.findByText(/These steps are disabled:/)).toBeInTheDocument()
  expect(updateProjectTrigger).not.toHaveBeenCalled()
})

it('lets a stored source from a disabled step be unchecked and removed before saving', async () => {
  vi.mocked(getPackageReferences).mockResolvedValue({
    packageReferences: [
      ...packageReferences,
      { actionName: 'Deploy Legacy', packageReferenceName: 'legacy', packageId: 'legacy', feedId: 1, feedName: 'Docker Hub', stepIsDisabled: true },
    ],
  })
  renderEditor({
    trigger: {
      ...trigger,
      configuration: { schemaVersion: 1, channelId: 7, actionName: 'Deploy Legacy', packageReferenceName: 'legacy' },
    },
  })

  const legacyRow = await screen.findByRole('row', { name: /Deploy Legacy/ })
  const legacyCheckbox = within(legacyRow).getByRole('checkbox')
  expect(legacyCheckbox).toBeChecked()
  // Unselectable rows stay removable, otherwise the stored source would be impossible to clear.
  expect(legacyCheckbox).not.toBeDisabled()
  fireEvent.click(legacyCheckbox)
  await toggleSource(/Deploy API/)

  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: {
      schemaVersion: 1,
      channelId: 7,
      sources: [{ actionName: 'Deploy API', packageReferenceName: 'api' }],
    },
  })))
})

it('reloads the revision and keeps the draft after a revision conflict', async () => {
  const latest = { ...trigger, revision: 5, description: 'Changed on server' }
  vi.mocked(getProjectTrigger).mockResolvedValue(latest)
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(
    requestError(409, 'Revision conflict.'),
  )
  renderEditor({ trigger })
  await screen.findByRole('row', { name: /Deploy API/ })

  fireEvent.change(await screen.findByPlaceholderText('Release trigger name'), { target: { value: 'My draft' } })
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  expect(await screen.findByText('Revision conflict.')).toBeInTheDocument()
  expect(await screen.findByText(/Latest revision is 5/)).toBeInTheDocument()
  expect(screen.getByPlaceholderText('Release trigger name')).toHaveValue('My draft')
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedRevision: 5,
    name: 'My draft',
    description: latest.description,
    configuration: latest.configuration,
  })))
})

it('does not treat an error message as a revision conflict without code 409', async () => {
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(requestError(500, 'The trigger has changed.'))
  renderEditor({ trigger })
  await screen.findByRole('row', { name: /Deploy API/ })
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))
  expect(await screen.findByText('The trigger has changed.')).toBeInTheDocument()
  expect(getProjectTrigger).not.toHaveBeenCalled()
  expect(screen.queryByText(/Latest revision is/)).toBeNull()
})

it('requires explicit channel and source selection to repair a null configuration', async () => {
  renderEditor({ trigger: { ...trigger, configuration: null } })
  expect(await screen.findByText(/Select a channel and package references to replace it/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))
  expect(await screen.findByText('Select a channel.')).toBeInTheDocument()
  expect(updateProjectTrigger).not.toHaveBeenCalled()
  await chooseChannel('Production')
  await screen.findByRole('row', { name: /Deploy API/ })
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))
  expect(await screen.findByText('Select at least one package reference to monitor.')).toBeInTheDocument()
  expect(updateProjectTrigger).not.toHaveBeenCalled()
  await toggleSource(/Deploy API/)
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))
  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    expectedRevision: 2,
    configuration: { schemaVersion: 1, channelId: 7, sources: [{ actionName: 'Deploy API', packageReferenceName: 'api' }] },
  })))
})

it('requires resource reselection when a conflict refresh returns a null configuration', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...trigger, revision: 5, configuration: null })
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(requestError(409, 'Revision conflict.'))
  renderEditor({ trigger })
  await screen.findByRole('row', { name: /Deploy API/ })
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))
  await screen.findByText(/Latest revision is 5/)
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))
  expect(await screen.findByText('Select a channel.')).toBeInTheDocument()
  expect(updateProjectTrigger).toHaveBeenCalledTimes(1)
  await chooseChannel('Production')
  await toggleSource(/Deploy API/)
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))
  await waitFor(() => expect(updateProjectTrigger).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedRevision: 5,
    configuration: { schemaVersion: 1, channelId: 7, sources: [{ actionName: 'Deploy API', packageReferenceName: 'api' }] },
  })))
})

it('preserves hidden selections when selecting another source after searching', async () => {
  renderEditor()
  fireEvent.change(screen.getByPlaceholderText('Release trigger name'), { target: { value: 'Search monitor' } })
  await chooseChannel('Production')
  await toggleSource(/Deploy API/)
  fireEvent.change(screen.getByPlaceholderText('Search by step or package name'), { target: { value: 'chart' } })
  await toggleSource(/Deploy Chart/)
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: {
      schemaVersion: 1,
      channelId: 7,
      sources: [
        { actionName: 'Deploy API', packageReferenceName: 'api' },
        { actionName: 'Deploy Chart', packageReferenceName: 'platform-chart' },
      ],
    },
  })))
})

it('preserves concurrent source changes when the draft only changes the name', async () => {
  const configuration = {
    schemaVersion: 1,
    channelId: 8,
    sources: [{ actionName: 'Deploy Chart', packageReferenceName: 'platform-chart' }],
  }
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...trigger, revision: 5, configuration })
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(requestError(409, 'The trigger has changed.'))
  renderEditor({ trigger })
  await screen.findByRole('row', { name: /Deploy API/ })
  fireEvent.change(screen.getByPlaceholderText('Release trigger name'), { target: { value: 'My draft' } })
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))
  await screen.findByText(/Latest revision is 5/)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedRevision: 5,
    name: 'My draft',
    configuration,
  })))
})

it('submits useDefaultReleaseVersioning when checked on create and omits it by default', async () => {
  renderEditor()
  fireEvent.change(screen.getByPlaceholderText('Release trigger name'), { target: { value: 'Imported trigger' } })
  await chooseChannel('Production')
  await toggleSource(/Deploy API/)
  const checkbox = screen.getByRole('checkbox', { name: 'Use default Squid release versioning' })
  expect(checkbox).not.toBeChecked()
  fireEvent.click(checkbox)
  expect(checkbox).toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: /^(Save changes|Create Trigger)$/ }))

  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: {
      schemaVersion: 1,
      channelId: 7,
      sources: [{ actionName: 'Deploy API', packageReferenceName: 'api' }],
      useDefaultReleaseVersioning: true,
    },
  })))
})
