import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { changeProjectTrigger, getProjectTriggers, getProjectTriggerTypes, type ProjectTriggerSummary } from 'pages/apis/projectTrigger'
import ProjectDetail from './index'
import { ProjectContext } from './ProjectContext'
import ProjectTriggers from './ProjectTriggers'

vi.mock('contexts/PermissionContext', () => ({
  usePermissions: () => ({ hasPermission: (permission: string) => ['ProjectEdit', 'ReleaseCreate', 'FeedView', 'DeploymentCreate'].includes(permission), loading: false }),
}))
vi.mock('pages/apis/project', async (importOriginal) => ({
  ...await importOriginal<typeof import('pages/apis/project')>(),
  getProjects: vi.fn().mockResolvedValue({ projects: [{ id: 17, spaceId: 1, slug: 'web' }] }),
}))
vi.mock('pages/apis/projectGroup', () => ({
  getProjectGroups: vi.fn().mockResolvedValue({ projectGroups: [] }),
}))
vi.mock('pages/apis/projectTrigger', () => ({
  changeProjectTrigger: vi.fn(),
  getProjectTriggers: vi.fn().mockResolvedValue({ items: [], totalCount: 0 }),
  getProjectTriggerTypes: vi.fn(),
}))
vi.mock('./projectTriggerTypes', () => {
  const exampleType = {
    id: 'example-trigger',
    triggerType: 'Example',
    actionType: 'ExampleAction',
    actionTypes: ['ExampleAction'],
    label: 'Example trigger',
    description: 'Configure the example trigger.',
    example: { when: 'An example event occurs.', then: 'Deploy an example release.' },
    Icon: () => null,
    Editor: ({ scope }: { scope: { projectId: number } }) => <h1>Editor for project {scope.projectId}</h1>,
    ActionSummary: ({ trigger }: { trigger: ProjectTriggerSummary }) => <span>Configured for {trigger.name}</span>,
  }
  return {
    projectTriggerTypes: [exampleType],
    findProjectTriggerType: (type: ProjectTriggerSummary) =>
      type.triggerType === exampleType.triggerType && type.actionType === exampleType.actionType ? exampleType : undefined,
    projectTriggerTypeLabel: vi.fn(),
  }
})

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/Spaces-1/projects/web/triggers']}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName/triggers/*" element={<ProjectTriggers />} />
      </Routes>
    </MemoryRouter>,
  )
}

const trigger: ProjectTriggerSummary = {
  id: 31,
  projectId: 17,
  spaceId: 1,
  name: 'Web targets',
  description: null,
  triggerType: 'Example',
  actionType: 'ExampleAction',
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
}

beforeEach(() => {
  vi.clearAllMocks()
})

it('opens project triggers from the sidebar link directly below Releases', async () => {
  render(
    <MemoryRouter initialEntries={['/Spaces-1/projects/web/releases']}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName" element={<ProjectDetail />}>
          <Route path="releases" element={<h1>Releases</h1>} />
          <Route path="triggers/*" element={<ProjectTriggers />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )

  const nav = within(screen.getByRole('navigation', { name: 'Project navigation' }))
  const link = nav.getByRole('link', { name: 'Triggers' })
  expect(nav.getByRole('link', { name: 'Releases' }).nextElementSibling).toBe(link)
  expect(link).toHaveAttribute('href', '/Spaces-1/projects/web/triggers')

  fireEvent.click(link)
  expect(await screen.findByText(/No triggers configured\./)).toBeInTheDocument()
  expect(link).toHaveAttribute('aria-current', 'page')
})

it('opens the form registered for a type the server supports', async () => {
  vi.mocked(getProjectTriggerTypes).mockResolvedValue([{ triggerType: 'Example', actionType: 'ExampleAction' }])
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Create Trigger' }))
  expect(await screen.findByRole('heading', { name: 'Create Trigger' })).toBeInTheDocument()
  expect(await screen.findByRole('radio', { name: 'Example' })).toBeChecked()
  const preview = within(screen.getByRole('region', { name: 'Example trigger' }))
  expect(preview.getByText('Configure the example trigger.')).toBeVisible()
  fireEvent.click(preview.getByRole('link', { name: 'Configure trigger' }))
  expect(await screen.findByRole('heading', { name: 'Editor for project 17' })).toBeInTheDocument()
  expect(getProjectTriggerTypes).toHaveBeenCalledWith({ projectId: 17, spaceId: 1 }, expect.anything())
})

it('does not offer a type if the server reports a different action', async () => {
  vi.mocked(getProjectTriggerTypes).mockResolvedValue([{ triggerType: 'Example', actionType: 'OtherAction' }])
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Create Trigger' }))
  expect(await screen.findByText('No trigger types are available to create.')).toBeInTheDocument()
  expect(screen.queryByRole('radio')).toBeNull()
  expect(screen.queryByRole('link', { name: 'Configure trigger' })).toBeNull()
})

it('uses the registered summary as the action and falls back to the action name', async () => {
  vi.mocked(getProjectTriggers).mockResolvedValueOnce({
    totalCount: 2,
    items: [
      { ...trigger, channelId: 12, channelName: 'Production' },
      { ...trigger, id: 32, name: 'Deployment targets', triggerType: 'DeploymentTarget', actionType: 'AutoDeploy' },
    ],
  })
  renderPage()

  expect(await screen.findByRole('columnheader', { name: 'Trigger action' })).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: 'Channel' })).toBeInTheDocument()
  const configured = await screen.findByRole('row', { name: /Web targets/ })
  expect(within(configured).getByRole('cell', { name: 'Example' })).toBeInTheDocument()
  expect(within(configured).getByRole('cell', { name: 'Configured for Web targets' })).toBeInTheDocument()
  expect(within(configured).getByRole('cell', { name: 'Production' })).toBeInTheDocument()

  const deploymentTargets = screen.getByRole('row', { name: /Deployment targets/ })
  expect(within(deploymentTargets).getByRole('cell', { name: 'Deployment target' })).toBeInTheDocument()
  expect(within(deploymentTargets).getByRole('cell', { name: 'Auto-deploy' })).toBeInTheDocument()
})

it('toggles a trigger from the row actions menu without a confirmation dialog', async () => {
  vi.mocked(getProjectTriggers)
    .mockResolvedValueOnce({ totalCount: 1, items: [trigger] })
    .mockResolvedValueOnce({ totalCount: 1, items: [{ ...trigger, revision: 3, isDisabled: true, lastOutcome: 'Disabled on server' }] })
  vi.mocked(changeProjectTrigger).mockResolvedValueOnce({
    id: 31, revision: 3, executionUserId: 8, isDisabled: true, isDeleted: false,
  })
  renderPage()

  fireEvent.click(await screen.findByRole('button', { name: 'Actions for Web targets' }))
  expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }))

  expect(screen.queryByRole('dialog')).toBeNull()
  await waitFor(() => expect(changeProjectTrigger).toHaveBeenCalledWith('disable', {
    projectId: 17, spaceId: 1, triggerId: 31, expectedRevision: 2,
  }))
  await waitFor(() => expect(getProjectTriggers).toHaveBeenCalledTimes(2))
  expect(await screen.findByText('Disabled')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Actions for Web targets' }))
  expect(await screen.findByRole('menuitem', { name: 'Enable' })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument()
})

it('filters by name across list pages and restores the unfiltered list when cleared', async () => {
  const firstBatch = Array.from({ length: 100 }, (_, index) => ({
    ...trigger, id: index + 1, name: `Web targets ${index + 1}`, description: 'Deploys to production',
  }))
  const pageOne = { totalCount: 101, items: firstBatch.slice(0, 20) }
  vi.mocked(getProjectTriggers)
    .mockResolvedValueOnce(pageOne)
    .mockResolvedValueOnce({ totalCount: 101, items: firstBatch })
    .mockResolvedValueOnce({ totalCount: 101, items: [{ ...trigger, id: 101, name: 'Production workers' }] })
    .mockResolvedValueOnce({ totalCount: 101, items: firstBatch.slice(0, 50) })

  renderPage()
  expect(await screen.findByRole('link', { name: 'Web targets 1' })).toBeInTheDocument()
  const filter = screen.getByRole('searchbox', { name: 'Filter by name' })
  fireEvent.change(filter, { target: { value: '  PrOdUcT  ' } })

  expect(await screen.findByRole('link', { name: 'Production workers' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Web targets 1' })).toBeNull()
  expect(getProjectTriggers).toHaveBeenCalledWith(
    { projectId: 17, spaceId: 1, pageIndex: 2, pageSize: 100 }, expect.anything(),
  )

  fireEvent.change(filter, { target: { value: 'missing' } })
  expect(await screen.findByText('No triggers match this name.')).toBeInTheDocument()
  expect(getProjectTriggers).toHaveBeenCalledTimes(3)

  fireEvent.change(filter, { target: { value: 'Web targets' } })
  fireEvent.click(within(screen.getByTitle('Next Page')).getByRole('button'))
  expect(screen.getByRole('link', { name: 'Web targets 21' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Web targets 1' })).toBeNull()
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Page size' }))
  fireEvent.click(screen.getByText('50 / page', { selector: '.ant-select-item-option-content' }))
  expect(screen.getByRole('link', { name: 'Web targets 1' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Web targets 50' })).toBeInTheDocument()
  expect(getProjectTriggers).toHaveBeenCalledTimes(3)

  fireEvent.change(filter, { target: { value: '' } })
  expect(await screen.findByRole('link', { name: 'Web targets 1' })).toBeInTheDocument()
  expect(getProjectTriggers).toHaveBeenLastCalledWith(
    { projectId: 17, spaceId: 1, pageIndex: 1, pageSize: 50 }, expect.anything(),
  )
})

it('combines advanced filters and loads matches beyond the first API page', async () => {
  const rows = {
    totalCount: 101,
    items: [trigger, { ...trigger, id: 2, name: 'Other type', triggerType: 'Scheduled', isDisabled: true }],
  }
  const disabled = { ...trigger, id: 101, name: 'Disabled example', isDisabled: true }
  vi.mocked(getProjectTriggers)
    .mockResolvedValueOnce(rows)
    .mockResolvedValueOnce(rows)
    .mockResolvedValueOnce({ totalCount: 101, items: [disabled] })
    .mockResolvedValueOnce(rows)

  renderPage()
  await screen.findByRole('link', { name: 'Web targets' })
  fireEvent.click(screen.getByRole('button', { name: 'Show advanced filters' }))
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Filter by trigger type' }))
  fireEvent.click(await screen.findByText('Example trigger', { selector: '.ant-select-item-option-content' }))
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Filter by trigger status' }))
  fireEvent.click(await screen.findByText('Disabled', { selector: '.ant-select-item-option-content' }))
  expect(await screen.findByRole('link', { name: 'Disabled example' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Web targets' })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Other type' })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(await screen.findByRole('link', { name: 'Web targets' })).toBeInTheDocument()
})

it('uses project-scoped mine permissions for Create Trigger instead of only global permissions', async () => {
  render(
    <MemoryRouter initialEntries={['/Spaces-1/projects/web/triggers']}>
      <ProjectContext.Provider
        value={{
          project: { id: 17, spaceId: 1, slug: 'web', name: 'Web' } as never,
          projectGroup: null,
          mine: { projectId: 17, permissions: [{ permission: 'ProjectView', allEnvironments: true, environmentIds: [] }], asMember: [] },
          reloadMine: vi.fn(),
        }}
      >
        <Routes>
          <Route path="/:spaceId/projects/:projectName/triggers/*" element={<ProjectTriggers />} />
        </Routes>
      </ProjectContext.Provider>
    </MemoryRouter>,
  )

  expect(await screen.findByText(/No triggers configured\./)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Create Trigger' })).toBeNull()
})
