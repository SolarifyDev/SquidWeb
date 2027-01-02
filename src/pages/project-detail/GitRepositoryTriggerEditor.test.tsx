import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, AxiosHeaders } from 'axios'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getDeploymentAccounts, type DeploymentAccountDto } from 'pages/apis/deploymentAccount'
import { getDeploymentProcess, getDeploymentStep, getDeploymentSteps, type DeploymentActionDto, type DeploymentStepDto } from 'pages/apis/deploymentProcess'
import { getLifecycles, type LifecycleDto } from 'pages/apis/lifecycle'
import { getProject, getProjects, type ProjectDto } from 'pages/apis/project'
import { changeProjectTrigger, createProjectTrigger, getProjectGitTriggerSources, getProjectTrigger, getProjectTriggerHistory, getProjectTriggers, getProjectTriggerTypes, updateProjectTrigger, type ProjectTriggerDetail } from 'pages/apis/projectTrigger'
import GitRepositoryTriggerEditor, { gitRepositoryCreateRelease, GitRepositoryTriggerSummary } from './GitRepositoryTriggerEditor'
import { formatTriggerLongDate } from './GitRepositoryTriggerHistory'
import { gitRepositorySourcesFromApi, isEngineSupportedGitUrl, isGitBranch, isGitRepositoryUrl, readGitRepositorySources } from './gitRepositoryTriggerModel'
import ProjectTriggers from './ProjectTriggers'

const { hasPermission } = vi.hoisted(() => ({ hasPermission: vi.fn<[permission: string], boolean>() }))
vi.mock('contexts/PermissionContext', () => ({
  usePermissions: () => ({ hasPermission, loading: false }),
}))
vi.mock('pages/apis/channel', () => ({ getChannels: vi.fn() }))
vi.mock('pages/apis/deploymentAccount', () => ({
  DeploymentAccountType: { UsernamePassword: 1, Token: 3 },
  getDeploymentAccounts: vi.fn(),
}))
vi.mock('pages/apis/deploymentProcess', () => ({
  getDeploymentProcess: vi.fn(),
  getDeploymentStep: vi.fn(),
  getDeploymentSteps: vi.fn(),
}))
vi.mock('pages/apis/lifecycle', () => ({ getLifecycles: vi.fn() }))
vi.mock('pages/apis/project', () => ({ getProject: vi.fn(), getProjects: vi.fn() }))
vi.mock('pages/apis/projectTrigger', () => ({
  changeProjectTrigger: vi.fn(),
  createProjectTrigger: vi.fn(),
  getProjectGitTriggerSources: vi.fn(),
  getProjectTrigger: vi.fn(),
  getProjectTriggerHistory: vi.fn(),
  getProjectTriggers: vi.fn(),
  getProjectTriggerTypes: vi.fn(),
  updateProjectTrigger: vi.fn(),
}))

const scope = { spaceId: 1, projectId: 17 }
const repository = { url: 'https://example.com/team/repo.git', branch: 'main', includePaths: [], excludePaths: [] }
const project = { id: 17, name: 'Web', slug: 'web', spaceId: 1, deploymentProcessId: 11, lifecycleId: 5 } as ProjectDto
const channel = {
  id: 4, name: 'Default', projectId: 17, spaceId: 1, lifecycleId: 5, isDefault: true,
  description: '', slug: 'default', versionRules: [],
} as ChannelDto
const lifecycle = {
  id: 5, name: 'Default lifecycle', slug: 'default', description: null, spaceId: 1, json: '',
  lastModifiedOn: null, lastModifiedBy: '',
  lifecycle: {
    id: 5, name: 'Default lifecycle', description: null, dataVersion: null, spaceId: 1, slug: 'default',
    releaseRetentionUnit: 0, releaseRetentionQuantity: 0, releaseRetentionKeepForever: false,
    tentacleRetentionUnit: 0, tentacleRetentionQuantity: 0, tentacleRetentionKeepForever: false,
  },
  phases: [
    { id: 1, lifecycleId: 5, name: 'TEST', sortOrder: 1, automaticDeploymentTargetIds: [], optionalDeploymentTargetIds: [], minimumEnvironmentsBeforePromotion: 0, isOptionalPhase: false, isPriorityPhase: false },
    { id: 2, lifecycleId: 5, name: 'PRD', sortOrder: 2, automaticDeploymentTargetIds: [], optionalDeploymentTargetIds: [], minimumEnvironmentsBeforePromotion: 0, isOptionalPhase: false, isPriorityPhase: false },
    { id: 3, lifecycleId: 5, name: 'UAT', sortOrder: 3, automaticDeploymentTargetIds: [], optionalDeploymentTargetIds: [], minimumEnvironmentsBeforePromotion: 0, isOptionalPhase: true, isPriorityPhase: false },
  ],
} as LifecycleDto
const trigger = {
  ...scope, ...gitRepositoryCreateRelease, id: 31, revision: 2, name: 'Original', description: '  untouched  ',
  isAvailable: true, isDisabled: false, executionUserId: 8,
  lastCheckedAt: null, lastOutcome: null, nextDueAt: null,
  createdDate: '', createdBy: 8, lastModifiedDate: '', lastModifiedBy: 8,
  configuration: { schemaVersion: 1, channelId: 4, repositories: [{ ...repository, includePaths: ['src/**'] }] },
} as ProjectTriggerDetail
const change = { id: 31, revision: 3, isDisabled: false, isDeleted: false, executionUserId: 8 }
const gitAccount = {
  id: 9, spaceId: 1, name: 'Git Credentials', slug: 'git-credentials', accountType: 1,
  description: null, environmentIds: [], credentials: null,
} as DeploymentAccountDto
const tokenAccount = {
  ...gitAccount, id: 10, name: 'API token', slug: 'api-token', accountType: 3,
} as DeploymentAccountDto
const scopedAccount = {
  ...gitAccount, id: 11, name: 'Prod only', slug: 'prod-only', environmentIds: [2],
} as DeploymentAccountDto

function action(id: number, name: string, url: string, branch: string): DeploymentActionDto {
  return {
    id, stepId: id, actionOrder: 1, name, actionType: 'Squid.Script', workerPoolId: null,
    isDisabled: false, isRequired: false, canBeUsedForProjectVersioning: false, createdAt: '',
    properties: [
      { id: id * 10, actionId: id, propertyName: 'Squid.Action.Git.RepositoryUrl', propertyValue: url },
      { id: id * 10 + 1, actionId: id, propertyName: 'Squid.Action.Git.Reference', propertyValue: branch },
    ],
    environments: [], excludedEnvironments: [], channels: [],
  }
}

function step(id: number, name: string, actionName: string, url: string, branch: string): DeploymentStepDto {
  return {
    id, processId: 11, stepOrder: id, name, stepType: 'Action', condition: 'Success',
    startTrigger: 'StartWithPrevious', packageRequirement: 'LetOctopusDecide', isDisabled: false, isRequired: false,
    createdAt: '', properties: [], actions: [action(id, actionName, url, branch)],
  }
}

const primaryStep = step(3, 'Deploy web', 'Run script', repository.url, 'main')
const secondaryStep = step(4, 'Apply config', 'Apply manifests', 'https://example.com/team/config.git', 'release/2026.12')

function requestError(status: number, data: Record<string, unknown>) {
  return new AxiosError('Request failed', undefined, undefined, undefined, {
    config: { headers: new AxiosHeaders() }, data, headers: {}, status, statusText: 'Error',
  })
}

function renderEditor(existing?: ProjectTriggerDetail) {
  const onSaved = vi.fn()
  const onNotFound = vi.fn()
  render(
    <MemoryRouter>
      <GitRepositoryTriggerEditor
        scope={scope}
        trigger={existing}
        projectLifecycleId={5}
        cancelPath="/triggers"
        onNotFound={onNotFound}
        onSaved={onSaved}
      />
    </MemoryRouter>,
  )
  return { onSaved, onNotFound }
}

function renderTriggerDetail(path = '31') {
  return render(
    <MemoryRouter initialEntries={[`/Spaces-1/projects/web/triggers/${path}`]}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName/triggers/*" element={<ProjectTriggers />} />
      </Routes>
    </MemoryRouter>,
  )
}

function expandAll() {
  const expand = screen.queryByRole('button', { name: 'Expand all' })
  if (expand) fireEvent.click(expand)
}

async function selectDefaultChannel() {
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Channel' })).not.toBeDisabled())
}

async function addPrimarySource() {
  const search = screen.getByRole('textbox', { name: 'Search by step or repository' })
  fireEvent.change(search, { target: { value: 'Run script' } })
  fireEvent.click(await screen.findByRole('checkbox', { name: 'repo (main)' }))
}

beforeEach(() => {
  vi.resetAllMocks()
  hasPermission.mockImplementation((permission) => ['ProjectEdit', 'ReleaseCreate', 'FeedView', 'ReleaseView'].includes(permission))
  vi.mocked(getProjectGitTriggerSources).mockRejectedValue(requestError(404, { msg: 'Route unavailable' }))
  vi.mocked(getProject).mockResolvedValue(project)
  vi.mocked(getProjects).mockResolvedValue({ count: 1, projects: [project] })
  vi.mocked(getProjectTriggers).mockResolvedValue({ totalCount: 0, items: [] })
  vi.mocked(getChannels).mockResolvedValue({ count: 1, channels: [channel] })
  vi.mocked(getDeploymentAccounts).mockResolvedValue({
    count: 3, deploymentAccounts: [gitAccount, tokenAccount, scopedAccount],
  })
  vi.mocked(getDeploymentSteps).mockResolvedValue({ count: 2, steps: [primaryStep, secondaryStep] })
  vi.mocked(getDeploymentStep).mockResolvedValue(primaryStep)
  vi.mocked(getDeploymentProcess).mockResolvedValue({ id: 11, steps: [] } as unknown as Awaited<ReturnType<typeof getDeploymentProcess>>)
  vi.mocked(getLifecycles).mockResolvedValue({ count: 1, lifecycles: [lifecycle] } as Awaited<ReturnType<typeof getLifecycles>>)
  vi.mocked(createProjectTrigger).mockResolvedValue(change)
  vi.mocked(updateProjectTrigger).mockResolvedValue(change)
  vi.mocked(getProjectTriggerHistory).mockResolvedValue({ totalCount: 0, items: [] })
})

it('opens the Git editor when both CreateRelease trigger types are available', async () => {
  vi.mocked(getProjectTriggerTypes).mockResolvedValue([
    { triggerType: 'ExternalFeed', actionType: 'CreateRelease' },
    gitRepositoryCreateRelease,
  ])
  renderTriggerDetail('new')

  fireEvent.click(await screen.findByRole('radio', { name: 'External feed' }))
  expect(screen.getByRole('link', { name: /Configure trigger/ })).toHaveAttribute('href', '/Spaces-1/projects/web/triggers/new/external-feed')
  fireEvent.click(screen.getByRole('radio', { name: 'Git repository' }))
  fireEvent.click(screen.getByRole('link', { name: /Configure trigger/ }))
  expect(await screen.findByRole('heading', { name: 'Create Git Repository Trigger' })).toBeInTheDocument()
})

it('uses the saved revision for a second inline save and exposes the trigger actions', async () => {
  let saved = trigger
  vi.mocked(getProjectTrigger).mockImplementation(async () => saved)
  vi.mocked(updateProjectTrigger).mockImplementation(async (command) => {
    expect(command.expectedRevision).toBe(saved.revision)
    saved = { ...saved, ...command, revision: saved.revision + 1 }
    return { ...change, revision: saved.revision }
  })
  vi.mocked(changeProjectTrigger).mockResolvedValue({ ...change, revision: 5, isDeleted: true })
  renderTriggerDetail()

  for (const name of ['First save', 'Second save']) {
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: name } })
    expect(screen.getByText('Unsaved')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
    expect(screen.queryByText('Unsaved')).toBeNull()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  }

  expect(updateProjectTrigger).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
  expect(await screen.findByRole('menuitem', { name: 'Disable' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(changeProjectTrigger).toHaveBeenCalledWith('delete', { ...scope, triggerId: 31, expectedRevision: 4 }))
  expect(await screen.findByText(/No triggers configured\./)).toBeInTheDocument()
})

it('keeps the Git draft when disabling is cancelled', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValue(trigger)
  renderTriggerDetail()
  const name = await screen.findByLabelText('Name')
  fireEvent.change(name, { target: { value: 'Unsaved Git changes' } })
  fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Disable' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Keep editing' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(name).toHaveValue('Unsaved Git changes')
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  expect(changeProjectTrigger).not.toHaveBeenCalled()
})

it.each([
  { page: 'editable', canEdit: true },
  { page: 'read-only', canEdit: false },
])('shows the latest run and the last release by ID on the $page detail page', async ({ canEdit }) => {
  hasPermission.mockImplementation((permission) => permission === 'ReleaseView' || (canEdit && ['ProjectEdit', 'ReleaseCreate', 'FeedView'].includes(permission)))
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...trigger, lastReleaseId: 42, lastReleaseVersion: null })
  vi.mocked(getProjectTriggerHistory).mockResolvedValue({
    totalCount: 1,
    items: [{
      ...gitRepositoryCreateRelease,
      id: 54, triggerId: 31, revision: 2, executionUserId: 8,
      observedAt: '2026-12-08T01:00:00Z', completedAt: '2026-12-08T01:00:30Z',
      status: 'Skipped', reason: null, attempts: 1,
      environmentId: null, machineId: null, baselineDeploymentId: null,
      releaseId: null, deploymentId: null, taskId: null,
      gitBranch: 'main', gitCommit: 'a1b2c3d4e5f6',
    }],
  })
  renderTriggerDetail()

  expect(await screen.findByText('a1b2c3d')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Release #42 on/ })).toHaveAttribute('href', '/Spaces-1/projects/web/releases/by-id/42')
  expect(screen.queryByRole('region', { name: 'Run history' })).not.toBeInTheDocument()
  expect(getProjectTriggerHistory).toHaveBeenCalledTimes(1)
})

it.each(['editable', 'read-only'])('shows a failed check alongside the previous successful run on the %s detail page', async (page) => {
  if (page === 'read-only') hasPermission.mockImplementation((permission) => permission === 'ReleaseView')
  const lastCheckedAt = '2026-12-08T02:00:00Z'
  vi.mocked(getProjectTrigger).mockResolvedValue({
    ...trigger, lastCheckedAt, lastOutcome: 'Repository authentication failed.', lastReleaseId: 42,
  })
  vi.mocked(getProjectTriggerHistory).mockResolvedValue({
    totalCount: 1,
    items: [{
      ...gitRepositoryCreateRelease,
      id: 54, triggerId: 31, revision: 2, executionUserId: 8,
      observedAt: '2026-12-08T01:00:00Z', completedAt: '2026-12-08T01:00:30Z',
      status: 'ReleaseCreated', reason: null, attempts: 1,
      environmentId: null, machineId: null, baselineDeploymentId: null,
      releaseId: 42, deploymentId: null, taskId: null,
    }],
  })
  renderTriggerDetail()

  expect(await screen.findByText('Release created')).toBeInTheDocument()
  expect(screen.getByText(`Last checked ${formatTriggerLongDate(lastCheckedAt)}`)).toHaveTextContent('Repository authentication failed.')
})

it('uses the canonical Git trigger sources API instead of scanning deployment steps', async () => {
  vi.mocked(getProjectGitTriggerSources).mockResolvedValue({
    totalCount: 1,
    items: [{
      repositoryUrl: 'https://example.com/team/api.git',
      defaultBranch: 'release/2026.12',
      isAvailable: true,
      unavailableReason: null,
      stepIds: [45],
      stepNames: ['Deploy api'],
      actionNames: ['Run script'],
    }],
  })
  renderEditor()

  expect(await screen.findByRole('checkbox', { name: 'api (release/2026.12)' })).toBeInTheDocument()
  expect(screen.getByText('Deploy api')).toBeInTheDocument()
  expect(getDeploymentSteps).not.toHaveBeenCalled()
})

it('sends the debounced search keyword to the git trigger sources API', async () => {
  const apiSource = {
    repositoryUrl: 'https://example.com/team/api.git',
    defaultBranch: 'main',
    isAvailable: true,
    unavailableReason: null,
    stepNames: ['Deploy api'],
  }
  const repoSource = {
    repositoryUrl: repository.url,
    defaultBranch: 'main',
    isAvailable: true,
    unavailableReason: null,
    stepNames: ['Deploy web'],
  }
  vi.mocked(getProjectGitTriggerSources).mockImplementation(async ({ keyword }) => ({
    totalCount: keyword ? 1 : 501,
    items: keyword ? [apiSource] : [repoSource, apiSource],
  }))
  renderEditor()
  expandAll()
  await selectDefaultChannel()
  await screen.findByRole('checkbox', { name: 'repo (main)' })
  fireEvent.click(screen.getByRole('checkbox', { name: 'repo (main)' }))

  fireEvent.change(screen.getByRole('textbox', { name: 'Search by step or repository' }), {
    target: { value: 'api' },
  })

  await waitFor(() => expect(getProjectGitTriggerSources).toHaveBeenLastCalledWith(
    expect.objectContaining({ projectId: 17, keyword: 'api' }),
    expect.anything(),
  ))
  expect(await screen.findByRole('checkbox', { name: 'api (main)' })).toBeInTheDocument()
  expect(screen.queryByRole('checkbox', { name: 'repo (main)' })).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('textbox', { name: 'Search by step or repository' }), { target: { value: 'Deploy web' } })
  expect(await screen.findByRole('checkbox', { name: 'repo (main)' })).toBeChecked()
  expect(screen.getByText('Deploy web')).toBeInTheDocument()
})

it.each([403, 500])('shows Git source API error %i without scanning the deployment process', async (status) => {
  vi.mocked(getProjectGitTriggerSources).mockRejectedValue(requestError(status, { msg: 'Source request failed' }))
  renderEditor()

  expect(await screen.findByText('Source request failed')).toBeInTheDocument()
  expect(getDeploymentSteps).not.toHaveBeenCalled()
})

it('starts with every section expanded and can collapse them', async () => {
  renderEditor()

  expect(screen.getByRole('button', { name: 'Collapse Name' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByLabelText('Name')).toBeVisible()
  await selectDefaultChannel()

  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
  expect(screen.getByRole('button', { name: 'Expand Name' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByText('Please enter a name for your release trigger')).toBeInTheDocument()
})

it('collapses and expands the history panels with the Git trigger detail form', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...trigger, lastReleaseId: 42, lastReleaseVersion: '1.0.1' })
  renderTriggerDetail()

  expect(await screen.findByRole('link', { name: /Release 1\.0\.1 on/ })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
  expect(screen.getByRole('button', { name: 'Expand Name' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Expand Last Trigger Execution' })).toBeInTheDocument()
  const releaseToggle = screen.getByRole('button', { name: 'Expand Last Release Created' })
  expect(screen.queryByRole('link', { name: /Release 1\.0\.1 on/ })).not.toBeInTheDocument()

  fireEvent.click(releaseToggle)
  expect(screen.getByRole('link', { name: /Release 1\.0\.1 on/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Expand Last Trigger Execution' })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
  expect(screen.getByRole('button', { name: 'Collapse Name' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Collapse Last Trigger Execution' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Collapse Last Release Created' })).toBeInTheDocument()
  expect(getProjectTriggerHistory).toHaveBeenCalledTimes(1)
})

it('creates a trigger from a searched deployment-process repository', async () => {
  const { onSaved } = renderEditor()
  expandAll()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Git release  ' } })
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: '  preserve this\n  ' } })
  await selectDefaultChannel()
  await addPrimarySource()

  expect(screen.getByText('Deploy web')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Add file path filters/ })).toBeInTheDocument()

  const save = screen.getByRole('button', { name: 'Create Trigger' })
  await waitFor(() => expect(save).not.toBeDisabled())
  fireEvent.click(save)

  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith({
    ...scope,
    ...gitRepositoryCreateRelease,
    name: 'Git release',
    description: '  preserve this\n  ',
    isDisabled: false,
    configuration: {
      schemaVersion: 1,
      channelId: 4,
      repositories: [{ ...repository, includePaths: [], excludePaths: [] }],
    },
  }))
  expect(onSaved).toHaveBeenCalledWith(change)
  expect(getProject).toHaveBeenCalledWith(17)
  expect(getDeploymentSteps).toHaveBeenCalledWith({ processId: 11, pageIndex: 1, pageSize: 100 })
  expect(getChannels).toHaveBeenCalledWith({ projectId: 17, pageIndex: 1, pageSize: 100 }, expect.objectContaining({ silentLoading: true }))
})

it('adds file path filters and submits them with the selected repository', async () => {
  renderEditor()
  expandAll()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Filtered release' } })
  await selectDefaultChannel()
  await addPrimarySource()

  fireEvent.click(screen.getByRole('button', { name: /Add file path filters/ }))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Include'), { target: { value: 'src/**\nscripts/**' } })
  fireEvent.change(within(dialog).getByLabelText('Exclude'), { target: { value: 'docs/**' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

  expect(screen.getByRole('button', { name: /Edit file path filters/ })).toBeInTheDocument()
  expect(screen.getAllByText(/src\/\*\*, scripts\/\*\*/).length).toBeGreaterThan(0)
  expect(screen.getAllByText(/docs\/\*\*/).length).toBeGreaterThan(0)

  fireEvent.click(screen.getByRole('button', { name: /Edit file path filters/ }))
  const reopened = screen.getByRole('dialog')
  expect(within(reopened).getByLabelText('Include')).toHaveValue('src/**\nscripts/**')
  expect(within(reopened).getByLabelText('Exclude')).toHaveValue('docs/**')
  fireEvent.click(within(reopened).getByRole('button', { name: 'Cancel' }))

  const save = screen.getByRole('button', { name: 'Create Trigger' })
  await waitFor(() => expect(save).not.toBeDisabled())
  fireEvent.click(save)

  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: expect.objectContaining({
      repositories: [expect.objectContaining({ includePaths: ['src/**', 'scripts/**'], excludePaths: ['docs/**'] })],
    }),
  })))
})

it('rejects more than 100 patterns in a repository path filter', async () => {
  renderEditor()
  expandAll()
  await selectDefaultChannel()
  await addPrimarySource()

  fireEvent.click(screen.getByRole('button', { name: /Add file path filters/ }))
  const dialog = screen.getByRole('dialog')
  const paths = Array.from({ length: 101 }, (_, index) => 'src/' + index + '/**')
  fireEvent.change(within(dialog).getByLabelText('Include'), { target: { value: paths.join('\n') } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

  expect(within(dialog).getByText('Each repository supports up to 100 include and 100 exclude path patterns.')).toBeInTheDocument()
  expect(createProjectTrigger).not.toHaveBeenCalled()
})

it('submits a branch override and a private-repository credential', async () => {
  renderEditor()
  expandAll()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Private release' } })
  await selectDefaultChannel()
  await addPrimarySource()

  fireEvent.change(screen.getByLabelText('Branch for repo'), { target: { value: 'release/1.0' } })
  expect(screen.getByText('release/1.0')).toBeInTheDocument()

  const credential = screen.getByRole('combobox', { name: 'Credential for repo' })
  fireEvent.mouseDown(credential)
  fireEvent.click(await screen.findByText('Git Credentials', { selector: '.ant-select-item-option-content' }))
  expect(screen.getByText(/Private repository access is denied by default/)).toBeInTheDocument()
  expect(await screen.findByText('GitSource:CredentialOrigins:9')).toBeInTheDocument()

  const save = screen.getByRole('button', { name: 'Create Trigger' })
  await waitFor(() => expect(save).not.toBeDisabled())
  fireEvent.click(save)

  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: expect.objectContaining({
      repositories: [expect.objectContaining({
        url: repository.url,
        branch: 'release/1.0',
        accountId: 9,
      })],
    }),
  })))
})

it('offers and saves a Token credential while hiding environment-restricted accounts', async () => {
  renderEditor()
  expandAll()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Release with a token' } })
  await selectDefaultChannel()
  await addPrimarySource()

  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Credential for repo' }))

  expect(await screen.findByRole('option', { name: 'Git Credentials' })).toBeInTheDocument()
  expect(screen.getByRole('option', { name: 'API token' })).toBeInTheDocument()
  expect(screen.queryByRole('option', { name: 'Prod only' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByText('API token', { selector: '.ant-select-item-option-content' }))

  const save = screen.getByRole('button', { name: 'Create Trigger' })
  await waitFor(() => expect(save).not.toBeDisabled())
  fireEvent.click(save)

  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: expect.objectContaining({
      repositories: [expect.objectContaining({ accountId: 10 })],
    }),
  })))
})

it.each([
  ['/src/**', /must be relative to the repository root/],
  ['src/[a-z]/[!test].ts', /has an invalid character class/],
  ['src/[z-a].ts', /has an invalid character class/],
])('rejects invalid path pattern %s inside the filter dialog', async (pattern, error) => {
  renderEditor()
  expandAll()
  await selectDefaultChannel()
  await addPrimarySource()

  fireEvent.click(screen.getByRole('button', { name: /Add file path filters/ }))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Include'), { target: { value: pattern } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

  expect(screen.getByText(error)).toBeInTheDocument()
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})

it('shows the selected channel lifecycle preview and links to its editor', async () => {
  renderEditor()
  expandAll()
  await selectDefaultChannel()

  expect(await screen.findByText('Lifecycle preview')).toBeInTheDocument()
  expect(screen.getByText("Here's how releases created by this trigger will be deployed:")).toBeInTheDocument()
  for (const phase of ['TEST', 'PRD', 'UAT']) expect(screen.getByText(phase)).toBeInTheDocument()
  expect(screen.getByText('Optional')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Edit lifecycle/ })).toHaveAttribute('href', '/Spaces-1/lifecycles?lifecycleId=5')
})

it('lists every repository without a click, searches by step or repository and keeps selections across searches', async () => {
  renderEditor()
  expandAll()
  await selectDefaultChannel()

  const search = screen.getByRole('textbox', { name: 'Search by step or repository' })
  expect(search).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: 'Repository' })).toBeInTheDocument()
  expect(screen.getByRole('columnheader', { name: 'Step' })).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'repo (main)' })).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'config (release/2026.12)' })).toBeInTheDocument()

  fireEvent.change(search, { target: { value: 'manifests' } })
  expect(screen.queryByRole('checkbox', { name: 'repo (main)' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox', { name: 'config (release/2026.12)' }))
  expect(screen.getByRole('checkbox', { name: 'config (release/2026.12)' })).toBeChecked()

  fireEvent.change(search, { target: { value: 'Deploy web' } })
  expect(screen.getByRole('checkbox', { name: 'repo (main)' })).not.toBeChecked()
  fireEvent.click(screen.getByRole('checkbox', { name: 'repo (main)' }))
  expect(screen.getByRole('checkbox', { name: 'repo (main)' })).toBeChecked()

  fireEvent.change(search, { target: { value: 'nothing matches this' } })
  expect(screen.getByText('No repositories match “nothing matches this”.')).toBeInTheDocument()

  fireEvent.change(search, { target: { value: '' } })
  expect(screen.getByRole('checkbox', { name: 'repo (main)' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'config (release/2026.12)' })).toBeChecked()

  fireEvent.click(screen.getByRole('checkbox', { name: 'config (release/2026.12)' }))
  expect(screen.getByRole('checkbox', { name: 'repo (main)' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: 'config (release/2026.12)' })).not.toBeChecked()

  fireEvent.click(screen.getByRole('button', { name: 'Collapse Trigger sources' }))
  expect(screen.getByText('1 repository will be watched for new commits')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Expand Trigger sources' }))

  fireEvent.click(screen.getByRole('checkbox', { name: 'repo (main)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Trigger sources' }))
  expect(screen.getByText('No repositories selected')).toBeInTheDocument()
})

it('shows saved values and saves an edited name while keeping stored path filters', async () => {
  renderEditor(trigger)

  expect(screen.getByLabelText('Name')).toHaveValue('Original')
  expect(screen.getByLabelText('Description')).toHaveValue('  untouched  ')
  await waitFor(() => expect(screen.getByText('Default', { selector: '.ant-select-selection-item' })).toBeInTheDocument())
  expect(await screen.findByRole('checkbox', { name: 'repo (main)' })).toBeChecked()
  expect(screen.getByText('Deploy web')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Edit file path filters/ })).toBeInTheDocument()
  expect(screen.getByText(/Include:/)).toBeInTheDocument()
  expect(screen.queryByRole('switch')).not.toBeInTheDocument()

  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Renamed' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith({
    ...scope,
    ...gitRepositoryCreateRelease,
    triggerId: 31,
    expectedRevision: 2,
    name: 'Renamed',
    description: trigger.description,
    configuration: trigger.configuration,
  }))
})

it('saves edited path filters on an existing trigger', async () => {
  renderEditor(trigger)
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Pending draft' } })
  expect(await screen.findByRole('checkbox', { name: 'repo (main)' })).toBeChecked()

  fireEvent.click(screen.getByRole('button', { name: /Edit file path filters/ }))
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText('Include'), { target: { value: 'src/a,b/**\nscripts/**' } })
  fireEvent.change(within(dialog).getByLabelText('Exclude'), { target: { value: 'tests/**' } })
  fireEvent.keyDown(window, { key: 's', ctrlKey: true })
  expect(updateProjectTrigger).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))

  const save = screen.getAllByRole('button', { name: 'Save' })
    .find((button) => button.getAttribute('type') === 'submit')
  if (!save) throw new Error('Expected the trigger form to expose a Save button.')
  await waitFor(() => expect(save).not.toBeDisabled())
  fireEvent.click(save)

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    triggerId: 31,
    configuration: {
      schemaVersion: 1,
      channelId: 4,
      repositories: [{ ...repository, includePaths: ['src/a,b/**', 'scripts/**'], excludePaths: ['tests/**'] }],
    },
  })))
})

it('keeps an unchecked saved repository visible and searchable so it can be selected again', async () => {
  const stale = {
    ...trigger,
    configuration: {
      schemaVersion: 1,
      channelId: 4,
      repositories: [{ url: 'https://example.com/old/repo.git', branch: 'main', includePaths: ['src/**'], excludePaths: [] }],
    },
  }
  renderEditor(stale)

  expect(await screen.findByText('Not referenced by the deployment process')).toBeInTheDocument()
  const saved = (screen.getAllByRole('checkbox', { name: 'repo (main)' }) as HTMLInputElement[])
    .find((checkbox) => checkbox.checked)
  expect(saved).toBeTruthy()
  fireEvent.click(saved!)

  // The row must stay so the user can re-select it instead of it vanishing until a page reload.
  expect(screen.getByText('Not referenced by the deployment process')).toBeInTheDocument()
  const search = screen.getByRole('textbox', { name: 'Search by step or repository' })
  fireEvent.change(search, { target: { value: 'old' } })
  const unchecked = screen.getByRole('checkbox', { name: 'repo (main)' }) as HTMLInputElement
  expect(unchecked.checked).toBe(false)
  fireEvent.click(unchecked)
  expect(unchecked.checked).toBe(true)
})

it('allows an invalid saved repository to be unselected', async () => {
  const invalid = {
    ...trigger,
    configuration: {
      schemaVersion: 1,
      channelId: 4,
      repositories: [{ url: 'http://example.com/legacy/repo.git', branch: 'main', includePaths: [], excludePaths: [] }],
    },
  }
  renderEditor(invalid)

  expect(await screen.findByText(/absolute HTTPS repository URLs/)).toBeInTheDocument()
  const checked = (screen.getAllByRole('checkbox', { name: 'repo (main)' }) as HTMLInputElement[])
    .find((checkbox) => checkbox.checked)
  expect(checked).toBeTruthy()
  expect(checked!.disabled).toBe(false)
  fireEvent.click(checked!)
  expect(checked!.checked).toBe(false)
})

it('treats a trailing slash as the same repository as the deployment-process source', async () => {
  vi.mocked(getProjectGitTriggerSources).mockResolvedValue({
    totalCount: 1,
    items: [{
      repositoryUrl: 'https://example.com/team/repo.git',
      defaultBranch: 'main',
      isAvailable: true,
      unavailableReason: null,
      stepNames: ['Deploy web'],
    }],
  })
  const withSlash = {
    ...trigger,
    configuration: {
      schemaVersion: 1,
      channelId: 4,
      repositories: [{ url: 'https://example.com/team/repo.git/', branch: 'main', includePaths: [], excludePaths: [] }],
    },
  }
  renderEditor(withSlash)

  await waitFor(() => expect(screen.getAllByRole('checkbox', { name: 'repo (main)' })).toHaveLength(1))
  expect(screen.getByRole('checkbox', { name: 'repo (main)' })).toBeChecked()
})

it('keeps only the search field when the deployment process has no Git repositories', async () => {
  vi.mocked(getDeploymentSteps).mockResolvedValue({ count: 0, steps: [] })
  renderEditor()
  expandAll()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Git release' } })

  expect(screen.getByLabelText('Search by step or repository')).toBeVisible()
  expect(screen.getByText('New commits pushed to the repositories you select will trigger release creation.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add repository manually' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Create Trigger' })).toBeDisabled()
})

it('disables deployment-process sources the Engine cannot watch', async () => {
  const sshStep = step(6, 'Deploy legacy', 'Run script', 'ssh://git@example.com/team/legacy.git', 'main')
  vi.mocked(getDeploymentSteps).mockResolvedValue({ count: 1, steps: [sshStep] })
  renderEditor()
  expandAll()
  await selectDefaultChannel()

  const checkbox = await screen.findByRole('checkbox', { name: 'legacy (main)' })
  expect(checkbox).toBeDisabled()
  expect(screen.getByText(/only watch absolute HTTPS/)).toBeInTheDocument()
})

it('retries failed channel and source requests', async () => {
  vi.mocked(getChannels).mockRejectedValueOnce(requestError(403, { msg: 'Denied' }))
  vi.mocked(getDeploymentSteps).mockRejectedValueOnce(new Error('Process unavailable'))
  renderEditor()
  expandAll()

  expect(await screen.findByText('Channel list unavailable')).toBeInTheDocument()
  expect(await screen.findByText('Git repository sources unavailable')).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: 'Channel' })).toBeDisabled()

  for (const retry of screen.getAllByRole('button', { name: 'Retry' })) fireEvent.click(retry)

  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Channel' })).not.toBeDisabled())
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Search by step or repository' })).toBeInTheDocument())
})

it('requires explicit recovery when both users changed repositories', async () => {
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(requestError(409, { msg: 'Revision conflict' }))
  vi.mocked(getProjectTrigger).mockResolvedValue({
    ...trigger, revision: 5, configuration: { schemaVersion: 1, channelId: 4, repositories: [repository, { ...repository, branch: 'server' }] },
  })
  renderEditor(trigger)
  fireEvent.change(await screen.findByLabelText('Branch for repo'), { target: { value: 'local' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const reload = await screen.findByRole('button', { name: /Discard local repository edits/ })
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  fireEvent.click(reload)
  expect(await screen.findByDisplayValue('server')).toBeInTheDocument()
  expect(updateProjectTrigger).toHaveBeenCalledTimes(1)
})

it('locks repository selection and path filters while a save is pending', async () => {
  vi.mocked(updateProjectTrigger).mockImplementationOnce(() => new Promise(() => {}))
  renderEditor(trigger)
  const checkbox = await screen.findByRole('checkbox', { name: 'repo (main)' })
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New name' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(checkbox).toBeDisabled())
  expect(screen.getByRole('button', { name: /Edit file path filters/ })).toBeDisabled()
})

it('keeps redacted and missing branch sources separate from main', () => {
  const unavailable = { repositoryUrl: repository.url, defaultBranch: null, isAvailable: false, unavailableReason: 'Branch required' }
  const sources = gitRepositorySourcesFromApi([
    unavailable, { ...unavailable, repositoryUrl: null, deploymentActionId: 42 },
    { ...unavailable, defaultBranch: 'main', isAvailable: true },
  ])
  expect(sources.map((source) => source.isSupported)).toEqual([false, false, true])
  expect(readGitRepositorySources([step(9, 'Deploy', 'Script', repository.url, '#{Branch}')])[0].isSupported).toBe(false)
})

it('keeps Git details read-only and blocks enabling without ReleaseCreate', async () => {
  hasPermission.mockImplementation((permission) => permission !== 'ReleaseCreate')
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...trigger, isDisabled: true })
  renderTriggerDetail()
  await screen.findByText('Last Trigger Execution')
  expect(screen.queryByLabelText('Name')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
  const enable = await screen.findByRole('menuitem', { name: /^Enable/ })
  expect(enable).toHaveAttribute('aria-disabled', 'true')
  expect(enable).toHaveTextContent('Enabling requires ReleaseCreate.')
})

it('allows editing and enabling Git triggers without FeedView', async () => {
  hasPermission.mockImplementation((permission) => permission !== 'FeedView')
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...trigger, isDisabled: true })
  renderTriggerDetail()
  expect(await screen.findByLabelText('Name')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Actions' }))
  const enable = await screen.findByRole('menuitem', { name: /^Enable/ })
  expect(enable).not.toHaveAttribute('aria-disabled', 'true')
})

it('reports baseline checks without a run and respects release permissions', async () => {
  hasPermission.mockReturnValue(false)
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...trigger, lastCheckedAt: '2026-12-08T01:00:00Z', lastOutcome: 'Git repository baseline recorded.' })
  renderTriggerDetail()
  expect(await screen.findByText('Git repository baseline recorded.', { selector: 'p > span' })).toBeInTheDocument()
  expect(screen.getByText(/Viewing releases requires/)).toBeInTheDocument()
})

it('keeps the draft after a 409 and saves against the reloaded revision', async () => {
  const latest = {
    ...trigger,
    revision: 5,
    description: 'server description',
    configuration: { schemaVersion: 1, channelId: 8, repositories: [{ ...repository, branch: 'server' }] },
  }
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(requestError(409, { msg: 'Revision conflict' }))
  vi.mocked(getProjectTrigger).mockResolvedValue(latest)
  renderEditor(trigger)

  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My draft' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText(/Latest revision is 5/)).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('My draft')

  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).not.toBeDisabled())
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(updateProjectTrigger).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedRevision: 5,
    name: 'My draft',
    description: 'server description',
    configuration: latest.configuration,
  })))
})

it.each([
  { page: 'create', existing: undefined },
  { page: 'detail', existing: trigger },
])('shows an editable description without formatting controls on the $page page', async ({ existing }) => {
  renderEditor(existing)
  await selectDefaultChannel()

  const description = screen.getByRole('textbox', { name: 'Description' })
  expect(description).toHaveValue(existing?.description ?? '')
  fireEvent.change(description, { target: { value: 'Updated description' } })
  expect(description).toHaveValue('Updated description')
  expect(screen.queryByRole('button', { name: /markdown controls/i })).not.toBeInTheDocument()
})

it('summarizes the selected channel, repositories and path filters', () => {
  const { container } = render(<GitRepositoryTriggerSummary configuration={{
    schemaVersion: 1,
    channelId: 4,
    repositories: [{ ...repository, includePaths: ['src/**'], excludePaths: ['docs/**'] }],
  }} />)
  const summary = within(container.querySelector('.ant-descriptions') as HTMLElement)
  expect(summary.getByText('Channel #4')).toBeInTheDocument()
  expect(summary.getByText(/https:\/\/example.com\/team\/repo.git — main/)).toBeInTheDocument()
  expect(summary.getByText('Include paths: src/**')).toBeInTheDocument()
  expect(summary.getByText('Exclude paths: docs/**')).toBeInTheDocument()
})

it('does not mark an untouched create page as dirty when the default channel loads', async () => {
  renderEditor()
  await waitFor(() => expect(screen.getByText('Default')).toBeInTheDocument())
  expect(screen.queryByText('Unsaved')).not.toBeInTheDocument()
})

it('trims path filters before validating leading slashes and deduplicating', async () => {
  renderEditor()
  await addPrimarySource()
  fireEvent.click(screen.getByRole('button', { name: /Add file path filters/ }))

  const include = screen.getByLabelText('Include')
  fireEvent.change(include, { target: { value: ' /src/**' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
  expect(await screen.findByText(/must be relative to the repository root/)).toBeInTheDocument()

  fireEvent.change(include, { target: { value: 'src/**\n src/** ' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('button', { name: /Edit file path filters/ })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Edit file path filters/ }))
  expect(within(screen.getByRole('dialog')).getByLabelText('Include')).toHaveValue('src/**')
})

it('does not fetch a deleted release when trigger.lastReleaseId is explicitly null', async () => {
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...trigger, lastReleaseId: null })
  vi.mocked(getProjectTriggerHistory).mockResolvedValue({
    totalCount: 1,
    items: [{
      ...gitRepositoryCreateRelease,
      id: 55, triggerId: 31, revision: 2, executionUserId: 8,
      observedAt: '2026-12-08T01:00:00Z', completedAt: '2026-12-08T01:00:30Z',
      status: 'ReleaseCreated', reason: null, attempts: 1,
      environmentId: null, machineId: null, baselineDeploymentId: null,
      releaseId: 99, deploymentId: null, taskId: null,
      gitBranch: 'main', gitCommit: 'a1b2c3d4e5f6',
    }],
  })
  renderTriggerDetail()

  expect(await screen.findByText('No release found in recent runs.')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Release/ })).not.toBeInTheDocument()
})

it('submits useDefaultReleaseVersioning when checked on Git Repository trigger create', async () => {
  renderEditor()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Imported git trigger' } })
  await selectDefaultChannel()
  await addPrimarySource()
  const createCheckbox = screen.getByRole('checkbox', { name: 'Use default Squid release versioning' })
  expect(createCheckbox).not.toBeChecked()
  fireEvent.click(createCheckbox)
  fireEvent.click(screen.getByRole('button', { name: 'Create Trigger' }))

  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: {
      schemaVersion: 1,
      channelId: 4,
      repositories: [{ ...repository, includePaths: [], excludePaths: [] }],
      useDefaultReleaseVersioning: true,
    },
  })))
})

it('echoes and preserves useDefaultReleaseVersioning when editing a Git Repository trigger', async () => {
  const existing = {
    ...trigger,
    configuration: {
      schemaVersion: 1,
      channelId: 4,
      repositories: [{ ...repository, includePaths: ['src/**'] }],
      useDefaultReleaseVersioning: true,
    },
  }
  renderEditor(existing)
  expect(screen.getByRole('checkbox', { name: 'Use default Squid release versioning' })).toBeChecked()

  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Renamed imported trigger' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    name: 'Renamed imported trigger',
    configuration: expect.objectContaining({ useDefaultReleaseVersioning: true }),
  })))
})

it('removes useDefaultReleaseVersioning when unchecked on a Git Repository trigger', async () => {
  const existing = {
    ...trigger,
    configuration: {
      schemaVersion: 1,
      channelId: 4,
      repositories: [{ ...repository, includePaths: ['src/**'] }],
      useDefaultReleaseVersioning: true,
    },
  }
  renderEditor(existing)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Use default Squid release versioning' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledTimes(1))
  expect('useDefaultReleaseVersioning' in vi.mocked(updateProjectTrigger).mock.calls[0][0].configuration).toBe(false)
})

it('extracts only valid Git sources from enabled deployment actions', () => {
  const disabled = { ...secondaryStep, isDisabled: true }
  const sources = readGitRepositorySources([primaryStep, disabled])
  expect(sources).toEqual([{
    id: `${repository.url}#main`,
    url: repository.url,
    branch: 'main',
    stepIds: [3],
    stepNames: ['Deploy web'],
    actionNames: ['Run script'],
    isSupported: true,
    unsupportedReason: null,
  }])
})

it('merges one repository referenced by several steps instead of repeating it', () => {
  const secondReference = step(5, 'Deploy worker', 'Run script', repository.url, 'main')
  secondReference.actions[0].properties = [
    { id: 50, actionId: 5, propertyName: 'Squid.Action.Git.RepositoryUrl', propertyValue: repository.url },
    { id: 51, actionId: 5, propertyName: 'Squid.Action.Git.Reference', propertyValue: 'main' },
  ]

  expect(readGitRepositorySources([primaryStep, secondReference])).toEqual([{
    id: `${repository.url}#main`,
    url: repository.url,
    branch: 'main',
    stepIds: [3, 5],
    stepNames: ['Deploy web', 'Deploy worker'],
    actionNames: ['Run script'],
    isSupported: true,
    unsupportedReason: null,
  }])
})

it('recognizes Git properties written under another namespace or a legacy short name', () => {
  const namespaced = step(6, 'Deploy api', 'Run script', repository.url, 'main')
  namespaced.actions[0].properties = [
    { id: 60, actionId: 6, propertyName: 'Octopus.Action.Git.RepositoryUrl', propertyValue: 'https://example.com/team/api.git' },
    { id: 61, actionId: 6, propertyName: 'Octopus.Action.Git.Reference', propertyValue: 'dev' },
  ]
  const legacy = step(7, 'Deploy worker', 'Run script', repository.url, 'main')
  legacy.actions[0].properties = [
    { id: 70, actionId: 7, propertyName: 'GitRepositoryUrl', propertyValue: 'git@example.com:team/worker.git' },
    { id: 71, actionId: 7, propertyName: 'GitReference', propertyValue: 'main' },
  ]

  expect(readGitRepositorySources([namespaced, legacy])).toEqual([
    {
      id: 'https://example.com/team/api.git#dev', url: 'https://example.com/team/api.git', branch: 'dev',
      stepIds: [6], stepNames: ['Deploy api'], actionNames: ['Run script'], isSupported: true, unsupportedReason: null,
    },
    {
      id: 'git@example.com:team/worker.git#main', url: 'git@example.com:team/worker.git', branch: 'main',
      stepIds: [7], stepNames: ['Deploy worker'], actionNames: ['Run script'], isSupported: false,
      unsupportedReason: 'Engine can only watch absolute HTTPS repository URLs. Change this step to use an HTTPS remote before selecting it.',
    },
  ])
})

it('falls back to step properties and accepts variable expressions', () => {
  const stepLevel = step(8, 'Deploy k8s', 'Apply manifests', repository.url, 'main')
  stepLevel.actions[0].properties = []
  stepLevel.properties = [
    { id: 80, stepId: 8, propertyName: 'Squid.Action.Git.RepositoryUrl', propertyValue: 'https://example.com/team/k8s.git' },
    { id: 81, stepId: 8, propertyName: 'Squid.Action.Git.Reference', propertyValue: 'main' },
  ]
  const variable = step(9, 'Deploy var', 'Run script', repository.url, 'main')
  variable.actions[0].properties = [
    { id: 90, actionId: 9, propertyName: 'Squid.Action.Git.RepositoryUrl', propertyValue: '#{Project.GitUrl}' },
  ]

  expect(readGitRepositorySources([stepLevel, variable])).toEqual([
    {
      id: 'https://example.com/team/k8s.git#main', url: 'https://example.com/team/k8s.git', branch: 'main',
      stepIds: [8], stepNames: ['Deploy k8s'], actionNames: ['Apply manifests'], isSupported: true, unsupportedReason: null,
    },
    {
      id: '#{Project.GitUrl}#', url: '#{Project.GitUrl}', branch: '',
      stepIds: [9], stepNames: ['Deploy var'], actionNames: ['Run script'], isSupported: false,
      unsupportedReason: 'This step uses a variable expression. Replace it with an absolute HTTPS URL before selecting it.',
    },
  ])
})

it.each(['https://user:password@example.com/repo', 'https://@example.com/repo', 'http://user:pass@example.com/repo', 'https://example.com/repo?', 'https://example.com/repo#', 'https:example.com/repo', 'https:///example.com/repo', 'https://example.com/a b', 'not-a-url'])('rejects unsafe or non-absolute repository URL %s', (url) => {
  expect(isGitRepositoryUrl(url)).toBe(false)
})
it.each(['https://example.com/team/repo.git', 'http://gitlab.internal/team/repo.git', 'ssh://git@example.com/team/repo.git', 'git@example.com:team/repo.git'])('accepts repository URL %s', (url) => {
  expect(isGitRepositoryUrl(url)).toBe(true)
})
it.each(['https://example.com/team/repo.git', 'https://gitlab.internal/team/repo.git'])('accepts Engine HTTPS repository URL %s', (url) => {
  expect(isEngineSupportedGitUrl(url)).toBe(true)
})
it.each([
  'http://gitlab.internal/team/repo.git', 'ssh://git@example.com/team/repo.git', 'git@example.com:team/repo.git',
  'https://user:password@example.com/repo.git', 'https://example.com/repo.git?ref=main', 'https://example.com/repo.git#main',
  '#{Project.GitUrl}', 'not-a-url',
])('rejects URL the Engine cannot watch %s', (url) => {
  expect(isEngineSupportedGitUrl(url)).toBe(false)
})
it.each(['', 'refs/heads/main', '-main', 'feature/*', 'foo?', 'foo[bar]', 'foo..bar', 'foo@{bar', '.hidden', 'foo/.hidden', 'main.lock', 'foo//bar', 'foo/', 'foo.', 'a b', '@', 'a\\b', 'a:b', 'a~b', 'a^b'])('rejects invalid or non-short branch %s', (branch) => {
  expect(isGitBranch(branch)).toBe(false)
})
it.each(['main', 'feature/new', 'release/v1.2', '分支', 'feature/@name'])('accepts explicit Git branch %s', (branch) => expect(isGitBranch(branch)).toBe(true))
