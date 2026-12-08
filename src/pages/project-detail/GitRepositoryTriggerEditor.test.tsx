import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, AxiosHeaders } from 'axios'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getDeploymentAccounts, type DeploymentAccountDto } from 'pages/apis/deploymentAccount'
import { createProjectTrigger, getProjectTrigger, updateProjectTrigger, type ProjectTriggerDetail } from 'pages/apis/projectTrigger'
import GitRepositoryTriggerEditor, { gitRepositoryCreateRelease, GitRepositoryTriggerSummary } from './GitRepositoryTriggerEditor'
import { isGitBranch, isGitRepositoryUrl } from './gitRepositoryTriggerModel'

const permissions = vi.hoisted(() => new Set(['ChannelView', 'AccountView']))
vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: (permission: string) => permissions.has(permission) }) }))
vi.mock('pages/apis/channel', () => ({ getChannels: vi.fn() }))
vi.mock('pages/apis/deploymentAccount', () => ({ getDeploymentAccounts: vi.fn() }))
vi.mock('pages/apis/projectTrigger', () => ({ createProjectTrigger: vi.fn(), getProjectTrigger: vi.fn(), updateProjectTrigger: vi.fn() }))
const scope = { spaceId: 1, projectId: 17 }
const repository = { url: 'https://example.com/team/repo.git', branch: 'main', includePaths: [], excludePaths: [] }
const trigger = {
  ...scope, ...gitRepositoryCreateRelease, id: 31, revision: 2, name: 'Original', description: '  untouched  ',
  isAvailable: true, isDisabled: false, executionUserId: 8,
  lastCheckedAt: null, lastOutcome: null, nextDueAt: null,
  createdDate: '', createdBy: 8, lastModifiedDate: '', lastModifiedBy: 8,
  configuration: { schemaVersion: 1, channelId: 4, repositories: [{ ...repository, accountId: 7 }] },
} as ProjectTriggerDetail
const channel = { ...scope, id: 4, name: 'Default channel', isDefault: true } as ChannelDto
const account = { id: 7, spaceId: 1, name: 'Git account', accountType: 1, environmentIds: [] } as unknown as DeploymentAccountDto
const change = { id: 31, revision: 3, isDisabled: false, isDeleted: false, executionUserId: 8 }
function requestError(status: number, data: Record<string, unknown>) {
  return new AxiosError('Request failed', undefined, undefined, undefined, {
    config: { headers: new AxiosHeaders() }, data, headers: {}, status, statusText: 'Error',
  })
}
function renderEditor(existing?: ProjectTriggerDetail) {
  const onSaved = vi.fn()
  render(<MemoryRouter><GitRepositoryTriggerEditor scope={scope} trigger={existing} cancelPath="/triggers" onNotFound={vi.fn()} onSaved={onSaved} /></MemoryRouter>)
  return onSaved
}
async function fillCreate() {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Git release  ' } })
  fireEvent.change(screen.getByLabelText('Repository 1 URL'), { target: { value: repository.url } })
  fireEvent.change(screen.getByLabelText('Repository 1 branch'), { target: { value: repository.branch } })
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Channel' })).not.toBeDisabled())
}
function save(edit = false) { fireEvent.click(screen.getByRole('button', { name: edit ? 'Save changes' : 'Create Trigger' })) }

beforeEach(() => {
  vi.resetAllMocks()
  permissions.clear()
  permissions.add('ChannelView')
  permissions.add('AccountView')
  vi.mocked(getChannels).mockResolvedValue({ count: 1, channels: [channel] })
  vi.mocked(getDeploymentAccounts).mockResolvedValue({ count: 1, deploymentAccounts: [account] })
  vi.mocked(createProjectTrigger).mockResolvedValue(change)
  vi.mocked(updateProjectTrigger).mockResolvedValue(change)
})

it('creates with the default channel, exact configuration, trimmed name, raw description and creation-only disabled flag', async () => {
  const onSaved = renderEditor()
  await fillCreate()
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: '  preserve this\n  ' } })
  fireEvent.click(screen.getByRole('switch', { name: 'Create as disabled' }))
  save()
  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith({
    ...scope, ...gitRepositoryCreateRelease, name: 'Git release', description: '  preserve this\n  ', isDisabled: true,
    configuration: { schemaVersion: 1, channelId: 4, repositories: [repository] },
  }))
  expect(onSaved).toHaveBeenCalledWith(change)
  expect(getChannels).toHaveBeenCalledWith({ ...scope, pageIndex: 1, pageSize: 100 }, expect.objectContaining({ silentLoading: true }))
  expect(getDeploymentAccounts).toHaveBeenCalledWith({ spaceId: 1, pageIndex: 1, pageSize: 100 }, expect.objectContaining({ silentLoading: true }))
  expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/triggers')
})

it('shows saved values and preserves missing IDs without changing to default or anonymous', async () => {
  vi.mocked(getDeploymentAccounts).mockResolvedValue({ count: 0, deploymentAccounts: [] })
  const existing = { ...trigger, configuration: { ...trigger.configuration, channelId: 99 } }
  renderEditor(existing)
  expect(screen.getByLabelText('Name')).toHaveValue('Original')
  expect(screen.getByLabelText('Description')).toHaveValue('  untouched  ')
  expect(screen.getByLabelText('Repository 1 URL')).toHaveValue(repository.url)
  expect(screen.getByLabelText('Repository 1 branch')).toHaveValue('main')
  expect(screen.getByText('Channel #99')).toBeInTheDocument()
  expect(screen.getByText('Account #7')).toBeInTheDocument()
  expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Renamed' } })
  save(true)
  await waitFor(() => expect(updateProjectTrigger).toHaveBeenCalledWith({
    ...scope, ...gitRepositoryCreateRelease, triggerId: 31, expectedRevision: 2, name: 'Renamed',
    description: trigger.description, configuration: existing.configuration,
  }))
})

it('adds and removes multiple repositories and individual arbitrary include/exclude paths', async () => {
  renderEditor()
  await fillCreate()
  fireEvent.click(screen.getByRole('button', { name: 'Add repository' }))
  fireEvent.change(screen.getByLabelText('Repository 2 URL'), { target: { value: 'https://example.com/second.git' } })
  fireEvent.change(screen.getByLabelText('Repository 2 branch'), { target: { value: 'feature/new' } })
  fireEvent.click(screen.getAllByRole('button', { name: 'Add include paths' })[0])
  fireEvent.change(screen.getByLabelText('Repository 1 Include paths 1'), { target: { value: 'src/**/[custom]' } })
  fireEvent.click(screen.getAllByRole('button', { name: 'Add include paths' })[0])
  fireEvent.change(screen.getByLabelText('Repository 1 Include paths 2'), { target: { value: 'remove-me' } })
  fireEvent.click(screen.getByRole('button', { name: 'Remove repository 1 Include paths 2' }))
  fireEvent.click(screen.getAllByRole('button', { name: 'Add exclude paths' })[1])
  fireEvent.change(screen.getByLabelText('Repository 2 Exclude paths 1'), { target: { value: 'docs/**' } })
  save()
  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({ configuration: {
    schemaVersion: 1, channelId: 4, repositories: [
      { ...repository, includePaths: ['src/**/[custom]'] },
      { url: 'https://example.com/second.git', branch: 'feature/new', includePaths: [], excludePaths: ['docs/**'] },
    ],
  } })))
  fireEvent.click(screen.getByRole('button', { name: 'Remove repository 1' }))
  expect(screen.getByLabelText('Repository 1 URL')).toHaveValue('https://example.com/second.git')
})

it.each(['http://example.com/repo', 'https://user:password@example.com/repo', 'https://@example.com/repo', 'https://example.com/repo?', 'https://example.com/repo#', 'https:example.com/repo', 'https:///example.com/repo', 'https://example.com/a b'])('rejects unsafe or non-absolute repository URL %s', (url) => {
  expect(isGitRepositoryUrl(url)).toBe(false)
})
it.each(['', 'refs/heads/main', '-main', 'feature/*', 'foo?', 'foo[bar]', 'foo..bar', 'foo@{bar', '.hidden', 'foo/.hidden', 'main.lock', 'foo//bar', 'foo/', 'foo.', 'a b', '@', 'a\\b', 'a:b', 'a~b', 'a^b'])('rejects invalid or non-short branch %s', (branch) => {
  expect(isGitBranch(branch)).toBe(false)
})
it.each(['main', 'feature/new', 'release/v1.2', '分支', 'feature/@name'])('accepts explicit Git branch %s', (branch) => expect(isGitBranch(branch)).toBe(true))

it('validates names and source fields and opens collapsed sections', async () => {
  renderEditor()
  const section = screen.getByLabelText('Name').closest('details')
  section?.removeAttribute('open')
  save()
  await waitFor(() => expect(screen.getByText('Enter a name of 1–200 characters.')).toBeVisible())
  expect(section).toHaveAttribute('open')
  expect(await screen.findByText(/Enter an absolute HTTPS URL/)).toBeInTheDocument()
  expect(await screen.findByText(/Enter a valid short Git branch name/)).toBeInTheDocument()
  expect(createProjectTrigger).not.toHaveBeenCalled()
  await fillCreate()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'x'.repeat(201) } })
  save()
  expect(await screen.findByText('Enter a name of 1–200 characters.')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: `  ${'x'.repeat(200)}  ` } })
  save()
  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalled())
})

it('keeps draft fields after 409 and merges untouched fields from the latest revision', async () => {
  const latest = { ...trigger, revision: 5, description: 'server description', configuration: { schemaVersion: 1, channelId: 8, repositories: [{ ...repository, branch: 'server' }] } }
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(requestError(409, { msg: 'Revision conflict' }))
  vi.mocked(getProjectTrigger).mockResolvedValue(latest)
  renderEditor(trigger)
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My draft' } })
  save(true)
  expect(await screen.findByText(/Latest revision is 5/)).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('My draft')
  save(true)
  await waitFor(() => expect(updateProjectTrigger).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedRevision: 5, name: 'My draft', description: 'server description', configuration: latest.configuration,
  })))
})

it('replaces the entire changed repository list while preserving the latest channel and extra configuration on conflict', async () => {
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(requestError(409, { msg: 'Conflict' }))
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...trigger, revision: 7, configuration: { ...trigger.configuration, channelId: 8, extra: true } })
  renderEditor(trigger)
  fireEvent.change(screen.getByLabelText('Repository 1 branch'), { target: { value: 'draft' } })
  save(true)
  await screen.findByText(/Latest revision is 7/)
  save(true)
  await waitFor(() => expect(updateProjectTrigger).toHaveBeenLastCalledWith(expect.objectContaining({
    expectedRevision: 7, configuration: { ...trigger.configuration, channelId: 8, extra: true, repositories: [{ ...repository, accountId: 7, branch: 'draft' }] },
  })))
})

it.each([{ configuration: null }, { triggerType: 'Other' }, { actionType: 'Other' }])('blocks saving after latest configuration or type becomes unavailable: %j', async (patch) => {
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(requestError(409, { msg: 'Conflict' }))
  vi.mocked(getProjectTrigger).mockResolvedValue({ ...trigger, ...patch, revision: 5 })
  renderEditor(trigger)
  save(true)
  await screen.findByText(/no editable configuration/)
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
})

it('requires a successful latest revision read before retrying a conflicted save', async () => {
  vi.mocked(updateProjectTrigger).mockRejectedValueOnce(requestError(409, { msg: 'Conflict' }))
  vi.mocked(getProjectTrigger).mockRejectedValueOnce(new Error('Revision unavailable')).mockResolvedValue({ ...trigger, revision: 6 })
  renderEditor(trigger)
  save(true)
  expect(await screen.findByText('Revision unavailable')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Reload revision' }))
  await screen.findByText(/Latest revision is 6/)
  expect(screen.getByRole('button', { name: 'Save changes' })).not.toBeDisabled()
})

it('loads all pages and offers only channels and unrestricted username/password accounts in this space', async () => {
  vi.mocked(getChannels).mockResolvedValueOnce({ count: 2, channels: [{ ...channel, id: 20, spaceId: 2 }] }).mockResolvedValueOnce({ count: 2, channels: [channel] })
  vi.mocked(getDeploymentAccounts).mockResolvedValueOnce({ count: 5, deploymentAccounts: [
    { ...account, id: 8, name: 'Wrong type', accountType: 2 }, { ...account, id: 9, name: 'Restricted', environmentIds: [1] },
    { ...account, id: 10, name: 'Other space', spaceId: 2 },
  ] }).mockResolvedValueOnce({ count: 5, deploymentAccounts: [account, { ...account, id: 11, name: 'Second Git account' }] })
  renderEditor()
  await fillCreate()
  await waitFor(() => expect(getDeploymentAccounts).toHaveBeenCalledTimes(2))
  expect(getChannels).toHaveBeenLastCalledWith({ ...scope, pageIndex: 2, pageSize: 100 }, expect.anything())
  expect(getDeploymentAccounts).toHaveBeenLastCalledWith({ spaceId: 1, pageIndex: 2, pageSize: 100 }, expect.anything())
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Repository 1 account' }))
  expect(await screen.findByText('Git account')).toBeInTheDocument()
  expect(screen.getByText('Second Git account')).toBeInTheDocument()
  expect(screen.queryByText('Restricted')).not.toBeInTheDocument()
  expect(screen.queryByText('Wrong type')).not.toBeInTheDocument()
  expect(screen.queryByText('Other space')).not.toBeInTheDocument()
  fireEvent.click(screen.getByText('Second Git account'))
  save()
  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalledWith(expect.objectContaining({
    configuration: { schemaVersion: 1, channelId: 4, repositories: [{ ...repository, accountId: 11 }] },
  })))
})

it('exposes retry actions for failed auxiliary requests and blocks creating with an unloaded channel', async () => {
  vi.mocked(getChannels).mockRejectedValueOnce(requestError(403, { msg: 'Denied', missingPermission: 'ChannelView', suggestedRoles: ['Channel manager'] }))
  vi.mocked(getDeploymentAccounts).mockRejectedValueOnce(new Error('Accounts unavailable'))
  renderEditor()
  expect(await screen.findByText(/Denied Missing permission: ChannelView. Suggested roles: Channel manager./)).toBeInTheDocument()
  expect(await screen.findByText('Accounts unavailable')).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: 'Channel' })).toBeDisabled()
  expect(screen.getByRole('combobox', { name: 'Repository 1 account' })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Draft' } })
  fireEvent.change(screen.getByLabelText('Repository 1 URL'), { target: { value: repository.url } })
  fireEvent.change(screen.getByLabelText('Repository 1 branch'), { target: { value: 'main' } })
  save()
  expect(await screen.findByText('Select a channel.')).toBeInTheDocument()
  expect(createProjectTrigger).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Retry channels' }))
  fireEvent.click(screen.getByRole('button', { name: 'Retry accounts' }))
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Channel' })).not.toBeDisabled())
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Repository 1 account' })).not.toBeDisabled())
  save()
  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalled())
})

it('allows anonymous creation without AccountView and explains missing channel permission', async () => {
  permissions.delete('AccountView')
  renderEditor()
  await fillCreate()
  expect(screen.getByText(/Missing permission: AccountView/)).toBeInTheDocument()
  expect(getDeploymentAccounts).not.toHaveBeenCalled()
  save()
  await waitFor(() => expect(createProjectTrigger).toHaveBeenCalled())
})

it('does not request or select channels without ChannelView', async () => {
  permissions.delete('ChannelView')
  renderEditor()
  expect(screen.getByText(/Missing permission: ChannelView/)).toBeInTheDocument()
  expect(screen.getByRole('combobox', { name: 'Channel' })).toBeDisabled()
  expect(getChannels).not.toHaveBeenCalled()
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Repository 1 account' })).not.toBeDisabled())
})

it('limits the repository list to ten sources and keeps at least one', async () => {
  renderEditor()
  expect(screen.getByRole('button', { name: 'Remove repository 1' })).toBeDisabled()
  for (let index = 1; index < 10; index++) fireEvent.click(screen.getByRole('button', { name: 'Add repository' }))
  expect(screen.getByRole('button', { name: 'Add repository' })).toBeDisabled()
  expect(screen.getByLabelText('Repository 10 URL')).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Channel' })).not.toBeDisabled())
})

it('summarizes repository branches, IDs and path filters', () => {
  render(<GitRepositoryTriggerSummary configuration={{ ...trigger.configuration, repositories: [{ ...repository, accountId: 7, includePaths: ['src/**'], excludePaths: ['docs/**'] }] }} />)
  const summary = within(screen.getByText('Configuration').closest('.ant-descriptions') as HTMLElement)
  expect(summary.getByText('Channel #4')).toBeInTheDocument()
  expect(summary.getByText(/https:\/\/example.com\/team\/repo.git — main/)).toBeInTheDocument()
  expect(summary.getByText('Account #7')).toBeInTheDocument()
  expect(summary.getByText('Include paths: src/**')).toBeInTheDocument()
  expect(summary.getByText('Exclude paths: docs/**')).toBeInTheDocument()
})
