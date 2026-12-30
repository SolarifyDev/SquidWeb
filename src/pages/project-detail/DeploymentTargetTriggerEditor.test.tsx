import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, AxiosHeaders } from 'axios'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { getDeployment, type DeploymentDto } from 'pages/apis/deployment'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import { getMachines } from 'pages/apis/machine'
import { getRelease } from 'pages/apis/release'
import { getServerTaskDetails, type ServerTaskDetailsDto } from 'pages/apis/serverTask'
import {
  changeProjectTrigger,
  createProjectTrigger,
  getProjectTrigger,
  getProjectTriggerHistory,
  getProjectTriggers,
  getProjectTriggerTypes,
  updateProjectTrigger,
  type ProjectTriggerDetail,
} from 'pages/apis/projectTrigger'
import ProjectTriggers from './ProjectTriggers'
import ProjectTaskDetail from './ProjectTaskDetail'
import ProjectTriggerRecord from './ProjectTriggerRecord'

vi.mock('contexts/PermissionContext', () => ({
  usePermissions: () => ({ hasPermission: (permission: string) => ['ProjectEdit', 'ReleaseCreate', 'FeedView', 'DeploymentCreate'].includes(permission), loading: false }),
}))
vi.mock('pages/apis/project', () => ({
  getProjects: vi.fn().mockResolvedValue({ projects: [{ id: 17, spaceId: 1, slug: 'web' }] }),
}))
vi.mock('pages/apis/deployment', () => ({ getDeployment: vi.fn() }))
vi.mock('pages/apis/environment', () => ({
  getEnvironments: vi.fn().mockResolvedValue({ count: 0, environments: [] }),
}))
vi.mock('pages/apis/machine', () => ({ getMachines: vi.fn() }))
vi.mock('pages/apis/release', () => ({ getRelease: vi.fn() }))
vi.mock('pages/apis/serverTask', () => ({ getServerTaskDetails: vi.fn() }))
vi.mock('pages/apis/projectTrigger', () => ({
  changeProjectTrigger: vi.fn(),
  getProjectTriggers: vi.fn().mockResolvedValue({ totalCount: 0, items: [] }),
  getProjectTriggerTypes: vi.fn(),
  getProjectTriggerHistory: vi.fn(),
  getProjectTrigger: vi.fn(),
  createProjectTrigger: vi.fn(),
  updateProjectTrigger: vi.fn(),
}))

const type = { triggerType: 'DeploymentTarget', actionType: 'AutoDeploy' }
const trigger: ProjectTriggerDetail = {
  ...type,
  id: 31,
  projectId: 17,
  spaceId: 1,
  name: 'Original',
  description: null,
  revision: 2,
  isAvailable: true,
  isDisabled: false,
  executionUserId: 8,
  lastCheckedAt: null,
  lastOutcome: null,
  nextDueAt: null,
  createdDate: '2026-11-27T08:00:00Z',
  createdBy: 8,
  lastModifiedDate: '2026-11-27T08:00:00Z',
  lastModifiedBy: 8,
  configuration: { schemaVersion: 1, tags: [' Web ', 'web'] },
}
const change = { id: 31, revision: 3, isDisabled: false, isDeleted: false, executionUserId: 8 }

function triggerRequestError(status: number, msg: string) {
  return new AxiosError(`Request failed with status code ${status}`, undefined, undefined, undefined, {
    config: { headers: new AxiosHeaders() },
    data: { code: status, msg },
    headers: {},
    status,
    statusText: msg,
  })
}

function renderPage(path: string) {
  return render(
    <MemoryRouter initialEntries={[`/Spaces-1/projects/web/triggers/${path}`]}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName/triggers/*" element={<ProjectTriggers />} />
        <Route path="/:spaceId/projects/:projectName/tasks/:taskId" element={<ProjectTaskDetail />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getProjectTriggerTypes).mockResolvedValue([type])
  vi.mocked(getProjectTrigger).mockResolvedValue(trigger)
  vi.mocked(getProjectTriggerHistory).mockResolvedValue({ totalCount: 0, items: [] })
  vi.mocked(createProjectTrigger).mockResolvedValue(change)
  vi.mocked(updateProjectTrigger).mockResolvedValue(change)
})

it('summarizes the events, environments, and target tags in the trigger list', async () => {
  const configured = {
    ...trigger,
    configuration: {
      schemaVersion: 1,
      eventCategories: ['MachineCreated', 'MachineFoundHealthy'],
      environmentIds: [9, 12],
      tags: ['web'],
    },
  }
  const allEnvironments = { ...trigger, id: 32, name: 'Default events' }
  const unavailable = { ...trigger, id: 33, name: 'Unregistered trigger', isAvailable: false }
  vi.mocked(getProjectTriggers).mockResolvedValueOnce({
    totalCount: 3,
    items: [configured, allEnvironments, unavailable],
  })
  vi.mocked(getProjectTrigger).mockImplementation(async ({ triggerId }) => triggerId === 31 ? configured : allEnvironments)
  vi.mocked(getEnvironments).mockResolvedValueOnce({
    count: 1, environments: [{ id: 9, name: 'Production' } as EnvironmentDto],
  })
  renderPage('')

  const configuredRow = within(await screen.findByRole('row', { name: /Original/ }))
  expect(await configuredRow.findByText('Automatically deploy when')).toBeInTheDocument()
  expect(configuredRow.queryByText('Auto-deploy', { exact: true })).not.toBeInTheDocument()
  expect(configuredRow.getByText('Machine created')).toBeInTheDocument()
  expect(configuredRow.getByText('Machine became healthy')).toBeInTheDocument()
  expect(await configuredRow.findByText('Production')).toBeInTheDocument()
  expect(configuredRow.getByText('Environment #12')).toBeInTheDocument()
  expect(configuredRow.getByText('for targets tagged')).toBeInTheDocument()
  expect(configuredRow.getByText('web')).toBeInTheDocument()

  const defaultRow = within(screen.getByRole('row', { name: /Default events/ }))
  expect(defaultRow.getByText('Machine enabled')).toBeInTheDocument()
  expect(defaultRow.getByText('Machine became healthy')).toBeInTheDocument()
  expect(defaultRow.getByText('Machine found with warnings')).toBeInTheDocument()
  expect(defaultRow.getByText('in any environment')).toBeInTheDocument()
  const unavailableRow = within(screen.getByRole('row', { name: /Unregistered trigger/ }))
  expect(unavailableRow.getByRole('cell', { name: 'Auto-deploy' })).toBeInTheDocument()
  expect(getProjectTrigger).toHaveBeenCalledWith(
    { triggerId: 31, projectId: 17, spaceId: 1 }, expect.objectContaining({ silentLoading: true }),
  )
  expect(getEnvironments).toHaveBeenCalledTimes(1)
})

it('registers the Auto-deploy choice and submits the configuration for the current project', async () => {
  vi.mocked(getProjectTriggerTypes).mockResolvedValue([type, { triggerType: 'Scheduled', actionType: 'DeployLatestRelease' }])
  renderPage('new')
  const deployment = await screen.findByRole('radio', { name: 'Deployment target' })
  expect(deployment).toBeChecked()
  const configure = screen.getByRole('link', { name: 'Configure trigger' })
  fireEvent.click(screen.getByRole('radio', { name: 'Scheduled' }))
  expect(screen.getByRole('heading', { name: 'Scheduled trigger' })).toBeVisible()
  const example = within(screen.getByRole('list', { name: 'Example' }))
  const [when, then] = example.getAllByRole('listitem')
  expect(when).toHaveTextContent(/When\s*Every weekday at 09:00\./)
  expect(then).toHaveTextContent(/Then\s*Deploy the latest release to TEST\./)
  expect(configure).toHaveAttribute('href', '/Spaces-1/projects/web/triggers/new/scheduled')
  fireEvent.click(deployment)
  expect(screen.getByRole('heading', { name: 'Deployment target Auto-deploy' })).toBeVisible()
  expect(when).toHaveTextContent(/When\s*A web server becomes healthy in TEST\./)
  expect(then).toHaveTextContent(/Then\s*Deploy to that server\./)
  expect(configure).toHaveAttribute('href', '/Spaces-1/projects/web/triggers/new/deployment-target-auto-deploy')
  fireEvent.click(configure)
  const name = await screen.findByLabelText('Name')
  fireEvent.change(name, { target: { value: '  Web targets  ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Name' }))
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Events' }))
  for (const label of ['Machine created', 'Machine deployment-related properties modified', 'Machine disabled', 'Machine became unavailable']) {
    fireEvent.click(await screen.findByText(label))
  }
  const tags = screen.getByRole('combobox', { name: 'Target tags' })
  fireEvent.mouseDown(tags)
  fireEvent.change(tags, { target: { value: 'web' } })
  fireEvent.keyDown(tags, { key: 'Enter', code: 'Enter', keyCode: 13 })
  fireEvent.click(screen.getByRole('switch', { name: 'Create as disabled' }))
  fireEvent.click(screen.getByRole('button', { name: 'Create Trigger' }))

  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith({
    projectId: 17,
    spaceId: 1,
    ...type,
    name: 'Web targets',
    description: null,
    isDisabled: true,
    configuration: {
      schemaVersion: 1,
      eventType: 'MachineBecameAvailable',
      eventCategories: ['MachineCreated', 'MachineDeploymentRelatedPropertyModified', 'MachineDisabled', 'MachineFoundUnavailable'],
      environmentIds: [],
      tags: ['web'],
      shouldRedeploy: false,
    },
  }))
  expect(getMachines).not.toHaveBeenCalled()
  expect(await screen.findByRole('heading', { name: 'Original' })).toBeInTheDocument()
})

it('opens the collapsed section containing an invalid name before submitting', async () => {
  renderPage('new/deployment-target-auto-deploy')
  const section = await screen.findByRole('button', { name: 'Collapse Name' })
  fireEvent.click(section)
  expect(section).toHaveAttribute('aria-expanded', 'false')

  fireEvent.click(screen.getByRole('button', { name: 'Create Trigger' }))

  await waitFor(() => expect(screen.getByText('Enter a name.')).toBeVisible())
  expect(section).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus()
  expect(createProjectTrigger).not.toHaveBeenCalled()
})

it('requires an event when creating a trigger and opens the collapsed event filters', async () => {
  renderPage('new/deployment-target-auto-deploy')
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Web targets' } })
  const section = screen.getByRole('button', { name: 'Collapse Event filters' })
  fireEvent.click(section)
  expect(section).toHaveAttribute('aria-expanded', 'false')

  fireEvent.click(screen.getByRole('button', { name: 'Create Trigger' }))

  await waitFor(() => expect(screen.getByText('The trigger must have an event that it applies to.')).toBeVisible())
  expect(section).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('combobox', { name: 'Events' })).toHaveFocus()
  expect(createProjectTrigger).not.toHaveBeenCalled()
})

it('submits the stored configuration unchanged when only the name is edited', async () => {
  renderPage('31/edit')
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Renamed' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith({
    projectId: 17,
    spaceId: 1,
    triggerId: 31,
    expectedRevision: 2,
    ...type,
    name: 'Renamed',
    description: null,
    configuration: trigger.configuration,
  }))

  expect(await screen.findByText('Machine enabled, Machine became healthy, Machine found with warnings')).toBeInTheDocument()
})

it('saves edited target tags under tags', async () => {
  renderPage('31/edit')
  const tags = await screen.findByRole('combobox', { name: 'Target tags' })
  fireEvent.mouseDown(tags)
  fireEvent.change(tags, { target: { value: 'worker' } })
  fireEvent.keyDown(tags, { key: 'Enter', code: 'Enter', keyCode: 13 })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: { schemaVersion: 1, tags: ['Web', 'worker'] },
  })))
})

it('omits the obsolete roles field when adding a custom tag to an older trigger', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValueOnce({
    ...trigger,
    configuration: { schemaVersion: 1, eventCategories: ['MachineEnabled'], roles: [] },
  })
  renderPage('31/edit')
  const tags = await screen.findByRole('combobox', { name: 'Target tags' })
  fireEvent.mouseDown(tags)
  fireEvent.change(tags, { target: { value: 'custom-tag' } })
  fireEvent.keyDown(tags, { key: 'Enter', code: 'Enter', keyCode: 13 })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: { schemaVersion: 1, eventCategories: ['MachineEnabled'], tags: ['custom-tag'] },
  })))
})

it('keeps the draft after a revision conflict and uses the latest untouched configuration on retry', async () => {
  const latest = { ...trigger, revision: 5, description: 'Changed on server', configuration: { schemaVersion: 1, tags: ['new-tag'] } }
  vi.mocked(getProjectTrigger).mockResolvedValueOnce(trigger).mockResolvedValue(latest)
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(triggerRequestError(409, 'Revision conflict'))
  renderPage('31/edit')

  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'My draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByText(/Latest revision is 5/)).toBeInTheDocument()
  expect(screen.getByText('Revision conflict')).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('My draft')
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedRevision: 5,
    name: 'My draft',
    description: latest.description,
    configuration: latest.configuration,
  })))
})

it('toggles the trigger from the details page without a confirmation dialog', async () => {
  vi.mocked(changeProjectTrigger).mockResolvedValueOnce({ ...change, isDisabled: true })
  renderPage('31')

  const configuration = await screen.findByRole('region', { name: 'Configuration' })
  expect(within(configuration).getByText('Target tags')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Actions/ }))
  expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeInTheDocument()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }))

  await waitFor(() => expect(changeProjectTrigger).toHaveBeenCalledWith('disable', {
    projectId: 17, spaceId: 1, triggerId: 31, expectedRevision: 2,
  }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('deletes the trigger from the details page after confirmation', async () => {
  vi.mocked(changeProjectTrigger).mockResolvedValueOnce({ ...change, isDeleted: true })
  renderPage('31')

  await screen.findByRole('region', { name: 'Configuration' })
  fireEvent.click(screen.getByRole('button', { name: /Actions/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))

  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Run history remains available after deletion.')).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))

  expect(await screen.findByRole('heading', { name: 'Triggers' })).toBeInTheDocument()
  expect(await screen.findByText(/No triggers configured\./)).toBeInTheDocument()
  expect(changeProjectTrigger).toHaveBeenCalledWith('delete', { projectId: 17, spaceId: 1, triggerId: 31, expectedRevision: 2 })
  expect(getProjectTriggers).toHaveBeenCalledWith(
    { projectId: 17, spaceId: 1, pageIndex: 1, pageSize: 20 }, expect.anything(),
  )
})

it('paginates history for a deleted trigger and only links records with IDs', async () => {
  vi.mocked(getProjectTrigger).mockRejectedValue(triggerRequestError(404, 'Trigger not found'))
  vi.mocked(getProjectTriggerHistory).mockResolvedValue({
    totalCount: 21,
    items: [{
      ...type,
      id: 10,
      triggerId: 31,
      revision: 4,
      executionUserId: 8,
      observedAt: '2026-11-27T08:15:00Z',
      completedAt: null,
      status: 'Failed',
      reason: 'Dispatch failed',
      attempts: 2,
      environmentId: 9,
      machineId: 52,
      baselineDeploymentId: 138,
      releaseId: null,
      deploymentId: null,
      taskId: 183,
    }],
  })
  vi.mocked(getServerTaskDetails).mockResolvedValue({
    task: { id: 183, name: 'Deploy to target', state: 'Success' },
    activityLogs: [],
    physicalLogSize: 0,
    progress: {},
  } as unknown as ServerTaskDetailsDto)
  renderPage('31')

  expect(await screen.findByText('Dispatch failed')).toBeInTheDocument()
  const history = screen.getByRole('region', { name: 'Run history' })
  for (const label of ['Last executed at', 'Completed at', 'Outcome', 'Reason']) {
    expect(within(history).getByRole('columnheader', { name: label })).toBeVisible()
  }
  expect(screen.getByText('Environment #9')).toBeInTheDocument()
  expect(screen.getByText('Target #52')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Baseline deployment #138' })).toHaveAttribute('href', '/Spaces-1/projects/web/deployments/138')
  expect(screen.getByRole('link', { name: 'Task #183' })).toHaveAttribute('href', '/Spaces-1/projects/web/tasks/183')
  expect(screen.queryByRole('link', { name: /^Release #/ })).toBeNull()
  expect(screen.queryByRole('link', { name: /^Deployment #/ })).toBeNull()

  fireEvent.click(within(screen.getByRole('region', { name: 'Run history' })).getByTitle('2'))
  await waitFor(() => expect(getProjectTriggerHistory).toHaveBeenLastCalledWith(
    { projectId: 17, spaceId: 1, triggerId: 31, pageIndex: 2, pageSize: 20 }, expect.anything(),
  ))

  fireEvent.click(screen.getByRole('link', { name: 'Task #183' }))
  expect(await screen.findByRole('heading', { name: 'Deploy to target' })).toBeInTheDocument()
  expect(screen.getByText('Success')).toBeInTheDocument()
  expect(getServerTaskDetails).toHaveBeenCalledWith(183, expect.anything(), expect.anything())
})

it.each([
  ['releases/by-id/21', 'releases/1.0.0?releaseId=21'],
  ['deployments/138', 'releases/1.0.0/deployments/138'],
])('opens %s from trigger history using the existing detail route', async (path, destination) => {
  vi.mocked(getDeployment).mockResolvedValue({ deployment: { releaseId: 21 } as DeploymentDto, taskDetails: null })
  vi.mocked(getRelease).mockResolvedValue({
    id: 21,
    version: '1.0.0',
    lastModified: undefined,
  } as Awaited<ReturnType<typeof getRelease>>)
  const projectPath = '/Spaces-1/projects/web'
  const projectRoute = '/:spaceId/projects/:projectName'

  function Destination() {
    const { pathname, search } = useLocation()
    return <h1>{pathname}{search}</h1>
  }

  render(
    <MemoryRouter initialEntries={[`${projectPath}/${path}`]}>
      <Routes>
        <Route path={`${projectRoute}/releases/by-id/:releaseId`} element={<ProjectTriggerRecord />} />
        <Route path={`${projectRoute}/deployments/:deploymentId`} element={<ProjectTriggerRecord />} />
        <Route path={`${projectRoute}/releases/:version`} element={<Destination />} />
        <Route path={`${projectRoute}/releases/:version/deployments/:deploymentId`} element={<Destination />} />
      </Routes>
    </MemoryRouter>,
  )

  expect(await screen.findByRole('heading', { name: `${projectPath}/${destination}` })).toBeInTheDocument()
  expect(getRelease).toHaveBeenCalledWith(21, expect.objectContaining({ signal: expect.any(AbortSignal) }))
})

it('preserves legacy roles as tags when reading a Deployment Target trigger', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValue({
    id: 31,
    projectId: 17,
    spaceId: 1,
    name: 'Legacy roles trigger',
    description: null,
    triggerType: 'DeploymentTarget',
    actionType: 'AutoDeploy',
    isAvailable: true,
    isDisabled: false,
    revision: 2,
    executionUserId: 8,
    lastCheckedAt: null,
    lastOutcome: null,
    nextDueAt: null,
    createdDate: '2026-11-27T08:00:00Z',
    createdBy: 8,
    lastModifiedDate: '2026-11-27T08:00:00Z',
    lastModifiedBy: 8,
    configuration: {
      schemaVersion: 1,
      eventCategories: ['MachineEnabled'],
      roles: ['web', 'api'],
    },
  })

  render(
    <MemoryRouter initialEntries={['/Spaces-1/projects/web/triggers/31']}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName/triggers/*" element={<ProjectTriggers />} />
      </Routes>
    </MemoryRouter>,
  )

  expect(await screen.findByText('web, api')).toBeInTheDocument()
})
