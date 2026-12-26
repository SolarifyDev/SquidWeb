import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, Link, Route, RouterProvider, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import type { RunbookDto, RunbookRunDto, RunbookRunStatusDto } from 'pages/apis/runbook'
import { getDeploymentSteps } from 'pages/apis/deploymentProcess'
import { AUTH_USER_KEY, clearAuthSession, setAuthSession } from 'utils/auth'
import { apiV2, axiosInstance } from 'utils/request'
import RunbookDetailLayout from './RunbookDetailLayout'
import { RunbookAuditPage, RunbookRunDetailPage } from './RunbookHistoryPages'
import RunbookRunsPage from './RunbookRunsPage'
import RunbookOverviewPage from './RunbookOverviewPage'
import RunbookSettingsPage from './RunbookSettingsPage'
import { RunbookRunPage } from './RunbookWorkflowPage'

const { hasPermission, realApiV2Get } = vi.hoisted(() => ({
  hasPermission: vi.fn((_permission?: string) => true),
  realApiV2Get: { current: null as ((url: string, config?: any) => Promise<any>) | null },
}))

vi.mock('utils/request', async (importOriginal) => {
  const original = await importOriginal<typeof import('utils/request')>()
  realApiV2Get.current = original.apiV2.get
  return {
    ...original,
    apiV2: {
      ...original.apiV2,
      get: vi.fn(),
    },
  }
})
vi.mock('pages/apis/deploymentProcess', () => ({ getDeploymentSteps: vi.fn() }))
vi.mock('contexts/PermissionContext', () => ({
  usePermissions: () => ({ hasPermission, loading: false }),
}))
vi.mock('./useProjectRunbookContext', () => {
  const project = { id: 7, spaceId: 1, name: 'Checkout', slug: 'checkout' }
  return { useProjectRunbookContext: () => ({ project, spaceId: 'Spaces-1', projectName: 'checkout', loading: false }) }
})

const runbook = {
  id: 9, projectId: 7, spaceId: 1, name: 'Backup database',
  description: '', tags: [], processId: 101, variableSetId: 102,
  createdDate: '', createdBy: 1, lastModifiedDate: '', lastModifiedBy: 1,
} satisfies RunbookDto

const base = '/Spaces-1/projects/checkout/operations/runbooks/'
const defaultAdapter = axiosInstance.defaults.adapter
const published: RunbookDto = {
  ...runbook,
  publishedSnapshotId: 11,
  publishedSnapshot: { id: 11, runbookId: 9, version: 4, publishedAt: '', publishedBy: 1 },
}
const republished: RunbookDto = {
  ...published,
  publishedSnapshotId: 12,
  publishedSnapshot: { id: 12, runbookId: 9, version: 5, publishedAt: '', publishedBy: 1 },
}
const accepted: RunbookRunDto = {
  id: 21, taskId: 42, runbookId: 9, snapshotId: 10, snapshotVersion: 3,
  environmentId: 2, projectId: 7, spaceId: 1, initiatedBy: 1, state: 'Pending', createdDate: '',
}

const runStatus = (state: string, errorMessage: string | null = null): RunbookRunStatusDto => ({
  ...accepted, state, errorMessage, startTime: null, completedTime: null,
})

const logPage = (message?: string, sequenceNumber = 1, hasMore = false, category = 0, occurredAt = '2026-12-07T09:00:05Z') => ({
  items: message ? [{ id: sequenceNumber, sequenceNumber, messageText: message, category, occurredAt }] : [],
  nextAfterSequenceNumber: message ? sequenceNumber : null,
  hasMore,
})

function openPage(path: string, detail: RunbookDto | (() => RunbookDto) = runbook, {
  environments = [{ id: 1, name: 'Development' }, { id: 2, name: 'Staging' }],
  readRun = () => runStatus('Pending'),
  readLogs = (_after?: number) => logPage(),
  history = [] as RunbookRunStatusDto[],
  initialEntries = [`${base}9/${path}`],
  initialIndex = 0,
  extraLink = null as React.ReactNode,
} = {}) {
  vi.mocked(apiV2.get).mockImplementation(async (url, config) => {
    if (url === '/v2/runbooks/9') return typeof detail === 'function' ? detail() : detail
    if (url === '/v2/runbooks/10') return { ...runbook, id: 10, name: 'Cloned backup' }
    if (url === '/v2/runbooks/10/runs') return { totalCount: 0, items: [] }
    if (url === '/v2/runbooks/9/eligible-environments') return { environments }
    if (url === '/v2/environments') {
      const { skip, take } = config?.params
      return { totalCount: environments.length, items: environments.slice(skip, skip + take) }
    }
    if (url === '/v2/runbooks/9/runs') {
      const { pageIndex, pageSize } = config?.params
      return { totalCount: history.length, items: history.slice((pageIndex - 1) * pageSize, pageIndex * pageSize) }
    }
    if (url === '/v2/runbooks/runs/21') return readRun()
    if (url === '/v2/runbooks/runs/21/logs') return readLogs(config?.params?.afterSequenceNumber)
    if (url === '/v2/events' && realApiV2Get.current) return realApiV2Get.current(url, config)
    throw new Error(`Unexpected GET ${url}`)
  })
  vi.mocked(getDeploymentSteps).mockResolvedValue({
    count: 1,
    steps: [{ id: 1, name: 'Create backup', stepOrder: 1 }],
  } as Awaited<ReturnType<typeof getDeploymentSteps>>)

  const router = createMemoryRouter([{ path: '*', element: (
    <>
      {extraLink}
      <Routes>
        <Route path={`${base}:runbookId`} element={<RunbookDetailLayout />}>
          <Route index element={<RunbookOverviewPage />} />
          <Route path="process" element={<h2>Process editor</h2>} />
          <Route path="run" element={<RunbookRunPage />} />
          <Route path="runs" element={<RunbookRunsPage />} />
          <Route path="runs/by-id/:runId" element={<RunbookRunDetailPage />} />
          <Route path="runs/:taskId" element={<RunbookRunDetailPage />} />
          <Route path="settings" element={<RunbookSettingsPage />} />
          <Route path="audit" element={<RunbookAuditPage />} />
        </Route>
      </Routes>
    </>
  ) }], { initialEntries, initialIndex })
  return { router, ...render(<RouterProvider router={router} />) }
}

async function editName() {
  fireEvent.click(await screen.findByRole('button', { name: /^Name/ }))
  const name = screen.getByPlaceholderText('Runbook name')
  fireEvent.change(name, { target: { value: 'Unsaved backup name' } })
  expect(await screen.findByText('Unsaved')).toBeInTheDocument()
  return name
}

async function answerLeavePrompt(choice: 'Stay' | 'Discard changes') {
  const dialog = await screen.findByRole('dialog', { name: 'Discard unsaved changes?' })
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: choice }))
  })
}

function signIn(id: number) {
  setAuthSession(`test-token-${id}`, { id, userName: `operator-${id}`, displayName: `Operator ${id}` })
}

beforeEach(() => signIn(1))

afterEach(() => {
  cleanup()
  clearAuthSession()
  axiosInstance.defaults.adapter = defaultAdapter
  sessionStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  hasPermission.mockReset()
  hasPermission.mockReturnValue(true)
})

describe('Server-backed Runbook options', () => {
  it('exposes real publication, not preview publication, scheduling, or Script Modules', async () => {
    openPage('process')
    expect(await screen.findByRole('button', { name: 'Publish draft…' })).toBeInTheDocument()
    expect(screen.queryByText('Preview publication')).not.toBeInTheDocument()
    expect(screen.queryByText('Script Modules')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Run Now' })).not.toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'Overview' })) })
    expect(screen.queryByText('Scheduled Triggers')).not.toBeInTheDocument()
  })

  it('saves an environment restriction with real space environment IDs', async () => {
    const send = vi.spyOn(axiosInstance, 'put').mockResolvedValue({
      data: { code: 200, data: { ...runbook, allowedEnvironmentIds: [2] } }, status: 200,
    })
    openPage('settings')
    fireEvent.click(await screen.findByRole('button', { name: /^Environments/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Run in specific environments' }))
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Allowed environments' }))
    fireEvent.click(await screen.findByText('Staging'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(apiV2.get).toHaveBeenCalledWith('/v2/environments', expect.objectContaining({
      params: { skip: 0, take: 100, spaceId: 1 },
    }))
    await waitFor(() => expect(send).toHaveBeenCalledWith('/v2/runbooks/9', expect.objectContaining({
      runbook: expect.objectContaining({ allowedEnvironmentIds: [2] }),
    }), undefined))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled())
  })

  it.each([published, runbook])('uses the published snapshot returned by a metadata update (previous ID: $publishedSnapshotId)', async (previous) => {
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => config.url === '/v2/runbooks/9/runs' ? respondToRun(config) : ({
      config, status: 200, statusText: 'OK', headers: {},
      data: { code: 200, data: { ...runbook, name: 'Renamed backup', publishedSnapshotId: 12 } },
    }))
    axiosInstance.defaults.adapter = send
    openPage('settings', previous)
    fireEvent.click(await screen.findByRole('button', { name: /^Name/ }))
    fireEvent.change(screen.getByPlaceholderText('Runbook name'), { target: { value: 'Renamed backup' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('heading', { name: 'Renamed backup' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
    expect(await screen.findByText('Published', { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByText('Published version 4')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Run Now' }))
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    await screen.findByText(/Run #21/)
    const request = send.mock.calls.find(([config]) => config.url === '/v2/runbooks/9/runs')![0]
    expect(JSON.parse(request.data)).toMatchObject({ expectedSnapshotId: 12, environmentId: 2 })
  })

  it.each([published, { ...runbook, publishedSnapshotId: null }])('keeps a newer publication when an earlier settings response arrives late (previous ID: $publishedSnapshotId)', async (previous) => {
    let finishSettings!: () => void
    axiosInstance.defaults.adapter = async (config) => {
      if (config.url === '/v2/runbooks/9' && config.method === 'put') {
        await new Promise<void>((resolve) => { finishSettings = resolve })
        return { config, status: 200, statusText: 'OK', headers: {},
          data: { code: 200, data: { ...previous, name: 'Renamed backup', publishedSnapshot: null } } }
      }
      return { config, status: 200, statusText: 'OK', headers: {}, data: { code: 200, data: republished.publishedSnapshot } }
    }
    openPage('settings', previous)
    fireEvent.click(await screen.findByRole('button', { name: /^Name/ }))
    fireEvent.change(screen.getByPlaceholderText('Runbook name'), { target: { value: 'Renamed backup' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(finishSettings).toBeTypeOf('function'))
    fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Publish draft…' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Publish Runbook draft?' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText('Published version 5')).toBeInTheDocument()

    await act(async () => finishSettings())

    expect(await screen.findByRole('heading', { name: 'Renamed backup' })).toBeInTheDocument()
    expect(screen.getByText('Published version 5')).toBeInTheDocument()
  })

  it.each([200, 403])('keeps metadata editable when an environment update is denied (HTTP %s)', async (status) => {
    const detail = { ...runbook, allowedEnvironmentIds: [1] }
    const message = 'Runbook edit permission does not cover the requested environment changes.'
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
      expect(config.url).toBe('/v2/runbooks/9')
      expect(config.method).toBe('put')
      const { runbook: input } = JSON.parse(config.data)
      const response = { config, status: 200, statusText: 'OK', headers: {}, data: {} }
      if (input.allowedEnvironmentIds !== undefined) {
        const denial = { ...response, status, data: { code: 403, msg: message, missingPermission: 'RunbookEdit' } }
        if (status === 403) throw new AxiosError('Forbidden', 'ERR_BAD_REQUEST', config, undefined, denial)
        return denial
      }
      return { ...response, data: { code: 200, data: { ...detail, name: input.name, description: input.description } } }
    })
    axiosInstance.defaults.adapter = send
    openPage('settings', detail)
    fireEvent.click(await screen.findByRole('button', { name: 'Expand all' }))
    const name = screen.getByPlaceholderText('Runbook name')
    const description = screen.getByRole('textbox', { name: 'Description' })
    const environments = screen.getByRole('combobox', { name: 'Allowed environments' })
    fireEvent.change(name, { target: { value: 'Nightly backup' } })
    fireEvent.change(description, { target: { value: 'Backs up the database every night.' } })
    fireEvent.mouseDown(environments)
    fireEvent.click(await screen.findByText('Staging'))
    fireEvent.keyDown(environments, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Run in specific environments' })).toBeDisabled()
    expect(environments).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /^Environments/ }))
    expect(screen.getByRole('button', { name: /Environments 1 selected/ })).toBeInTheDocument()
    expect(name).toBeEnabled()
    expect(name).toHaveValue('Nightly backup')
    expect(description).toBeEnabled()
    expect(description).toHaveValue('Backs up the database every night.')
    expect(send).toHaveBeenCalledTimes(1)
    expect(JSON.parse(send.mock.calls[0][0].data).runbook.allowedEnvironmentIds).toEqual([1, 2])

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('heading', { name: 'Nightly backup' })).toBeInTheDocument()
    const savedMetadata = JSON.parse(send.mock.calls[1][0].data).runbook
    expect(savedMetadata).toMatchObject({ name: 'Nightly backup', description: 'Backs up the database every night.' })
    expect(savedMetadata).not.toHaveProperty('allowedEnvironmentIds')
    expect(screen.getByText(message)).toBeInTheDocument()
  })

  it.each([
    { msg: 'Invalid environment.', validationField: 'AllowedEnvironmentIds' },
    { msg: 'Some settings are invalid.', fieldErrors: [
      { field: 'Runbook.Description', message: 'Revise the description.' },
      { field: 'Runbook.AllowedEnvironmentIds[0]', message: 'Invalid environment.' },
    ] },
  ])('shows environment validation in the whitelist section', async (error) => {
    axiosInstance.defaults.adapter = async (config) => ({
      config, status: 200, statusText: 'OK', headers: {}, data: { code: 400, ...error },
    })
    openPage('settings', { ...runbook, allowedEnvironmentIds: [1] })
    fireEvent.click(await screen.findByRole('button', { name: /^Environments/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Run in any environment (default)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    const scope = screen.getByRole('button', { name: /^Environments/ }).closest('section')!
    expect(await within(scope).findByText('Invalid environment.')).toBeInTheDocument()
    expect(within(scope).getByText('Invalid')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Run in specific environments' })).toBeEnabled()
    if (error.fieldErrors) {
      const description = screen.getByRole('button', { name: /^Description/ }).closest('section')!
      expect(within(description).getByText('Revise the description.')).toBeInTheDocument()
    }
  })

  it('distinguishes a missing name from an invalid name regardless of the API message', async () => {
    axiosInstance.defaults.adapter = async (config) => ({
      config, status: 200, statusText: 'OK', headers: {},
      data: { code: 400, validationField: 'Name', msg: 'A unique name is required.' },
    })
    openPage('settings')
    const name = await editName()
    const header = screen.getByRole('button', { name: /^Name/ })
    fireEvent.change(name, { target: { value: ' ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(header).toHaveTextContent('Required')
    fireEvent.change(name, { target: { value: 'Another backup' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('A unique name is required.')).toBeInTheDocument()
    expect(header).toHaveTextContent('Invalid')
  })

  it('keeps the general permission warning for a rejected metadata-only update', async () => {
    const message = 'RunbookEdit permission is required in this project.'
    axiosInstance.defaults.adapter = async (config) => {
      expect(JSON.parse(config.data).runbook).not.toHaveProperty('allowedEnvironmentIds')
      return { config, status: 200, statusText: 'OK', headers: {}, data: { code: 403, msg: message } }
    }
    openPage('settings')
    fireEvent.click(await screen.findByRole('button', { name: /^Name/ }))
    const name = screen.getByPlaceholderText('Runbook name')
    fireEvent.change(name, { target: { value: 'Nightly backup' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(name).toBeDisabled()
    expect(screen.getByText('RunbookEdit is required to change settings.')).toBeInTheDocument()
  })

  it.each([
    { status: 200, body: { validationCode: 'runbook.unsupported_draft', validationField: 'ProcessId',
      msg: 'Add at least one enabled inline Bash script.' } },
    { status: 400, body: { msg: 'Invalid publication request.',
      fieldErrors: [{ field: 'ProjectId', message: 'Project Id must be greater than zero.' }] } },
  ])('renders publication errors from the API response (HTTP $status)', async ({ status, body }) => {
    axiosInstance.defaults.adapter = async (config) => {
      expect(config.url).toBe('/v2/runbooks/9/publications')
      const response = { config, status, statusText: status === 200 ? 'OK' : 'Bad Request', headers: {}, data: { code: 400, ...body } }
      if (status === 400) throw new AxiosError('Bad Request', 'ERR_BAD_REQUEST', config, undefined, response)
      return response
    }
    openPage('process', published)
    fireEvent.click(await screen.findByRole('button', { name: 'Publish draft…' }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Publish Runbook draft?' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Publish' }))

    expect(await dialog.findByText(body.msg)).toBeInTheDocument()
    if (body.fieldErrors) expect(dialog.getByText(body.fieldErrors[0].message)).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Publish' })).toBeEnabled()
    expect(screen.getByText('Published version 4')).toBeInTheDocument()
  })

  it('hides local-only settings and cannot save an unchanged settings form', async () => {
    const send = vi.spyOn(axiosInstance, 'put')
    openPage('settings')
    const save = await screen.findByRole('button', { name: 'Save' })
    expect(screen.queryByText(/Multi-tenancy|Deployment Target Status|Default Failure Mode|Retention Policy|Force Package Download|Fail Target Discovery/)).not.toBeInTheDocument()
    expect(save).toBeDisabled()
    fireEvent.click(save)
    expect(send).not.toHaveBeenCalled()
  })

  it('warns before browser unload and blocks in-app tab switching when settings have unsaved changes', async () => {
    openPage('settings')
    const nameInput = await editName()

    const unloadEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(unloadEvent)
    expect(unloadEvent.defaultPrevented).toBe(true)

    fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
    expect(await screen.findByText('You have unsaved changes. Are you sure you want to leave this page?')).toBeInTheDocument()
    await answerLeavePrompt('Stay')
    expect(nameInput).toHaveValue('Unsaved backup name')
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')

    fireEvent.click(screen.getByRole('link', { name: 'Process' }))
    await answerLeavePrompt('Discard changes')
    expect(await screen.findByRole('heading', { name: 'Process editor' })).toBeInTheDocument()
  })

  it.each([-1, 1])('can stay or resume history navigation by %i with unsaved settings', async (delta) => {
    const entries = [`${base}9/process`, `${base}9/settings`, `${base}9/runs`]
    const { router } = openPage('settings', runbook, { initialEntries: entries, initialIndex: 1 })
    const name = await editName()
    await act(() => router.navigate(delta))
    await answerLeavePrompt('Stay')
    expect(router.state.location.pathname).toBe(entries[1])
    expect(name).toHaveValue('Unsaved backup name')

    await act(() => router.navigate(delta))
    await answerLeavePrompt('Discard changes')
    await waitFor(() => expect(router.state.location.pathname).toBe(entries[1 + delta]))
    expect(router.state.historyAction).toBe('POP')
  })

  it('resumes the original Link with replace, state, search and hash after discarding', async () => {
    const state = { from: 'settings' }
    const { router } = openPage('settings', runbook, {
      extraLink: <Link to={`${base}9/process?step=1#script`} replace state={state}>Edit script</Link>,
    })
    await editName()
    fireEvent.click(screen.getByRole('link', { name: 'Edit script' }))
    await answerLeavePrompt('Discard changes')
    expect(await screen.findByRole('heading', { name: 'Process editor' })).toBeInTheDocument()
    expect(router.state.historyAction).toBe('REPLACE')
    expect(router.state.location).toMatchObject({ state, search: '?step=1', hash: '#script' })
  })

  it('blocks programmatic navigation until the user confirms', async () => {
    const { router } = openPage('settings')
    await editName()
    await act(() => router.navigate(`${base}9/process`, { state: { step: 2 } }))
    expect(router.state.location.pathname).toBe(`${base}9/settings`)
    await answerLeavePrompt('Discard changes')
    expect(router.state.location).toMatchObject({ pathname: `${base}9/process`, state: { step: 2 } })
    expect(router.state.historyAction).toBe('PUSH')
  })

  it.each(['Clone', 'Delete Runbook'])('allows staying before %s can change server data', async (action) => {
    const send = vi.fn().mockRejectedValue(new Error('Unexpected mutation'))
    axiosInstance.defaults.adapter = send
    openPage('settings')
    const name = await editName()
    fireEvent.click(screen.getByRole('button', { name: 'Runbook actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: action }))
    await answerLeavePrompt('Stay')
    expect(name).toHaveValue('Unsaved backup name')
    expect(screen.queryByLabelText('Runbook copy name')).toBeNull()
    expect(screen.queryByLabelText('Confirm Runbook name')).toBeNull()
    expect(send).not.toHaveBeenCalled()
  })

  it('confirms discard once before cloning and opens the new Runbook', async () => {
    const copy = vi.spyOn(axiosInstance, 'post').mockResolvedValue({
      status: 200, data: { code: 200, data: { ...runbook, id: 10, name: 'Cloned backup' } },
    })
    const { router } = openPage('settings')
    await editName()
    fireEvent.click(screen.getByRole('button', { name: 'Runbook actions' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Clone' }))
    await answerLeavePrompt('Discard changes')
    expect(copy).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`${base}10`))
    expect(copy).toHaveBeenCalledOnce()
    expect(screen.queryByText('Discard unsaved changes?')).toBeNull()
  })

  it('loads persisted audit history scoped to the Runbook document and project', async () => {
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => ({
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: {
        code: 200,
        data: {
          totalCount: 1,
          items: [{
            id: 5, category: 2, messageTemplate: 'Updated this Runbook', username: 'operator', occurred: '2026-12-01T12:00:00Z',
            referencesJson: '{}',
          }],
        },
      },
    }))
    axiosInstance.defaults.adapter = send
    openPage('audit')
    expect(await screen.findByText('Updated this Runbook')).toBeInTheDocument()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      url: '/v2/events',
      params: expect.objectContaining({
        spaceId: 1, projectId: 7, documentType: 'Runbook', documentId: 9, skip: 0, take: 30,
      }),
    }))
  })
})

async function selectStaging() {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Environment' }))
  fireEvent.click(await screen.findByText('Staging'))
}

function respondToRun(config: InternalAxiosRequestConfig) {
  return { data: { code: 202, data: accepted }, status: 202, statusText: 'Accepted', headers: {}, config }
}

describe('Run Now', () => {
  it('blocks direct access to unpublished Runbooks without querying environments', async () => {
    openPage('run')
    expect(await screen.findByText('Publish this Runbook before it can be run.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run Now' })).toBeDisabled()
    expect(apiV2.get).not.toHaveBeenCalledWith('/v2/runbooks/9/eligible-environments', expect.anything())
  })

  it('requires RunbookRun permission even with edit permission', async () => {
    hasPermission.mockImplementation((permission?: string) => permission !== 'RunbookRun')
    openPage('run', published)
    expect(await screen.findByText(/RunbookRun permission is required/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run Now' })).toBeDisabled()
    expect(apiV2.get).not.toHaveBeenCalledWith('/v2/runbooks/9/eligible-environments', expect.anything())
  })

  it('does not allow submitting without eligible environments', async () => {
    openPage('run', published, { environments: [] })
    expect(await screen.findByText(/No eligible environments/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run Now' })).toBeDisabled()
  })

  it('submits one environment once, accepts 202, and polls the linked run until success', async () => {
    const readRun = vi.fn().mockReturnValueOnce(runStatus('Pending')).mockReturnValue(runStatus('Success'))
    const readLogs = vi.fn().mockReturnValueOnce(logPage()).mockReturnValue(logPage('Backup completed'))
    let acceptRun!: (response: { data: { code: number; data: RunbookRunDto }; status: number }) => void
    const send = vi.spyOn(axiosInstance, 'post').mockReturnValue(new Promise((resolve) => { acceptRun = resolve }))
    openPage('', published, { readRun, readLogs })
    fireEvent.click(await screen.findByRole('link', { name: 'Run Now' }))
    const environment = await screen.findByRole('combobox', { name: 'Environment' })
    expect(apiV2.get).toHaveBeenCalledWith('/v2/runbooks/9/eligible-environments', { params: { projectId: 7, spaceId: 1 } })
    const trigger = screen.getByRole('button', { name: 'Run Now' })
    expect(trigger).toBeDisabled()
    expect(screen.queryByText('Current draft')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show advanced' })).not.toBeInTheDocument()

    fireEvent.mouseDown(environment)
    fireEvent.click(await screen.findByText('Staging'))
    vi.useFakeTimers()
    fireEvent.submit(trigger.closest('form')!)
    fireEvent.submit(trigger.closest('form')!)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('/v2/runbooks/9/runs', {
      id: 9, projectId: 7, spaceId: 1, environmentId: 2, expectedSnapshotId: 11, idempotencyKey: expect.any(String),
    }, undefined)
    expect(trigger).toBeDisabled()

    await act(async () => acceptRun({ data: { code: 202, data: accepted }, status: 202 }))
    expect(screen.getByRole('heading', { name: 'Run Backup database' })).toBeInTheDocument()
    expect(screen.getByText('Queued')).toBeInTheDocument()
    expect(screen.getByText('Staging')).toBeInTheDocument()
    expect(screen.getByText('3', { exact: true })).toBeInTheDocument()
    expect(screen.getByText(/Run #21/)).toBeInTheDocument()
    expect(apiV2.get).toHaveBeenCalledWith('/v2/runbooks/runs/21', expect.objectContaining({ params: { spaceId: 1 }, silentLoading: true }))
    expect(apiV2.get).not.toHaveBeenCalledWith('/tasks/42', expect.anything())

    await act(async () => vi.advanceTimersByTimeAsync(3000))
    expect(screen.getByText('Succeeded')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Live Output' }))
    expect(screen.getByText('Backup completed')).toBeInTheDocument()
    await act(async () => vi.advanceTimersByTimeAsync(6000))
    expect(readRun).toHaveBeenCalledTimes(2)
  })

  it('retries a timed-out submission with the same serialized payload and idempotency key', async () => {
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => respondToRun(config))
      .mockImplementationOnce(async (config) => { throw new AxiosError('Request timed out', 'ECONNABORTED', config) })
    axiosInstance.defaults.adapter = send
    openPage('run', published)
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry submission' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    const [first, retry] = send.mock.calls.map(([config]) => config)
    expect(first.url).toBe('/v2/runbooks/9/runs')
    expect(retry.url).toBe(first.url)
    expect(JSON.parse(first.data)).toEqual({
      id: 9, projectId: 7, spaceId: 1, environmentId: 2, expectedSnapshotId: 11, idempotencyKey: expect.any(String),
    })
    expect(retry.data).toBe(first.data)
    await screen.findByRole('heading', { name: 'Run Backup database' })
  })

  it('requires confirmation and uses a new key even after returning to an uncertain run', async () => {
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => respondToRun(config))
      .mockImplementationOnce(async (config) => { throw new AxiosError('Request timed out', 'ECONNABORTED', config) })
    axiosInstance.defaults.adapter = send
    const view = openPage('run', published)
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    expect(await screen.findByRole('button', { name: 'Retry submission' })).toBeInTheDocument()
    view.unmount()
    openPage('run', published)
    await selectStaging()
    expect(screen.getByRole('button', { name: 'Retry submission' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    expect(send).toHaveBeenCalledTimes(1)
    fireEvent.click(await screen.findByRole('button', { name: 'Start new run' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    const [first, next] = send.mock.calls.map(([config]) => JSON.parse(config.data))
    expect(next).toEqual({ ...first, idempotencyKey: expect.any(String) })
    expect(next.idempotencyKey).not.toBe(first.idempotencyKey)
  })

  it('recovers the original submission after a page reload with a newer published version', async () => {
    const interrupted = vi.fn((config: InternalAxiosRequestConfig) => new Promise<ReturnType<typeof respondToRun>>((_, reject) => {
      finishOriginal = () => reject(new AxiosError('Response lost', 'ERR_NETWORK', config))
    }))
    let finishOriginal!: () => void
    axiosInstance.defaults.adapter = interrupted
    const firstPage = openPage('run', published)
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    await waitFor(() => expect(interrupted).toHaveBeenCalledTimes(1))
    const original = interrupted.mock.calls[0][0].data
    firstPage.unmount()
    await act(async () => finishOriginal())

    const send = vi.fn(async (config: InternalAxiosRequestConfig) => respondToRun(config))
    axiosInstance.defaults.adapter = send
    openPage('run', republished, { environments: [{ id: 3, name: 'Production' }] })
    expect(await screen.findByText('Version 5')).toBeInTheDocument()
    expect(screen.getByText('Version 4 · Staging')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run Now' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Retry submission' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
    expect(send.mock.calls[0][0].data).toBe(original)
    expect(JSON.parse(original)).toMatchObject({ expectedSnapshotId: 11, environmentId: 2 })
    expect(await screen.findByText(/Run #21/)).toBeInTheDocument()
    expect(sessionStorage.length).toBe(0)
  })

  it('uses the new snapshot and a fresh key when the user confirms a new execution', async () => {
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => respondToRun(config))
      .mockImplementationOnce(async (config) => { throw new AxiosError('Request timed out', 'ECONNABORTED', config) })
    axiosInstance.defaults.adapter = send
    const previous = openPage('run', published)
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    await screen.findByRole('button', { name: 'Retry submission' })
    previous.unmount()

    const current = openPage('run', republished)
    await selectStaging()
    expect(screen.getByText('Version 4 · Staging')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    expect(send).toHaveBeenCalledTimes(1)
    fireEvent.click(await screen.findByRole('button', { name: 'Start new run' }))
    expect(await screen.findByText(/Run #21/)).toBeInTheDocument()
    const [original, next] = send.mock.calls.map(([config]) => JSON.parse(config.data))
    expect(next).toEqual({ ...original, expectedSnapshotId: 12, idempotencyKey: expect.any(String) })
    expect(next.idempotencyKey).not.toBe(original.idempotencyKey)

    current.unmount()
    openPage('run', republished)
    expect(await screen.findByText('Version 4 · Staging')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Retry submission' })).toHaveLength(1)
  })

  it('isolates pending submissions when the signed-in user changes', async () => {
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => respondToRun(config))
      .mockImplementationOnce(async (config) => { throw new AxiosError('Request timed out', 'ECONNABORTED', config) })
    axiosInstance.defaults.adapter = send
    const page = openPage('run', published)
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    const oldRetry = await screen.findByRole('button', { name: 'Retry submission' })

    signIn(2)
    fireEvent.click(oldRetry)
    expect(send).toHaveBeenCalledTimes(1)
    fireEvent(window, new StorageEvent('storage', { key: AUTH_USER_KEY }))
    expect(screen.queryByRole('button', { name: 'Retry submission' })).not.toBeInTheDocument()
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    expect(await screen.findByText(/Run #21/)).toBeInTheDocument()

    const [first, second] = send.mock.calls.map(([config]) => config)
    expect(first.headers.get('Authorization')).toBe('Bearer test-token-1')
    expect(second.headers.get('Authorization')).toBe('Bearer test-token-2')
    expect(JSON.parse(second.data).idempotencyKey).not.toBe(JSON.parse(first.data).idempotencyKey)
    page.unmount()
    signIn(1)
    openPage('run', republished)
    expect(await screen.findByText('Version 4 · Staging')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry submission' })).toBeInTheDocument()
  })

  it('refreshes a changed snapshot without submitting until the user confirms the new version', async () => {
    let detail = published
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => respondToRun(config))
      .mockImplementationOnce(async (config) => {
        const response = { data: { code: 409, errorKind: 'runbook.snapshot_changed', msg: 'Published version changed.' },
          status: 409, statusText: 'Conflict', headers: {}, config }
        throw new AxiosError('Conflict', 'ERR_BAD_REQUEST', config, undefined, response)
      })
    axiosInstance.defaults.adapter = send
    openPage('run', () => detail)
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    const refresh = await screen.findByRole('button', { name: 'Refresh published version' })
    expect(screen.getByRole('button', { name: 'Run Now' })).toBeDisabled()
    detail = { ...published, publishedSnapshotId: 12, publishedSnapshot: { ...published.publishedSnapshot!, id: 12, version: 5 } }
    fireEvent.click(refresh)
    expect(await screen.findByText('Version 5')).toBeInTheDocument()
    expect(send).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Run Now' })).toBeDisabled()
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    const [first, next] = send.mock.calls.map(([config]) => JSON.parse(config.data))
    expect(next.expectedSnapshotId).toBe(12)
    expect(next.idempotencyKey).not.toBe(first.idempotencyKey)
  })

  it('requests cancellation by Runbook run ID and renders the server state', async () => {
    const readRun = vi.fn().mockReturnValueOnce(runStatus('Executing')).mockReturnValue(runStatus('Cancelled'))
    const send = vi.spyOn(axiosInstance, 'post').mockResolvedValue({ data: { code: 200 }, status: 200 })
    openPage('runs/by-id/21', published, { readRun })
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }))
    const confirmation = await screen.findByText('Cancel this Runbook run?')
    fireEvent.click(confirmation.closest('.ant-popconfirm-inner-content')!.querySelector('button:last-child')!)
    await waitFor(() => expect(send).toHaveBeenCalledWith('/v2/runbooks/runs/21/cancellation', {}, {
      params: { spaceId: 1 }, skipSpaceIdInjection: true,
    }))
    expect(await screen.findByText('Cancelled')).toBeInTheDocument()
  })

  it('shows cancellation failure and hides Cancel run without RunbookRun permission', async () => {
    const readRun = vi.fn().mockReturnValue(runStatus('Executing'))
    vi.spyOn(axiosInstance, 'post').mockRejectedValueOnce({
      response: { status: 500, data: { msg: 'Cancellation request failed.' } },
    })
    openPage('runs/by-id/21', published, { readRun })
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }))
    const confirmation = await screen.findByText('Cancel this Runbook run?')
    fireEvent.click(confirmation.closest('.ant-popconfirm-inner-content')!.querySelector('button:last-child')!)
    expect(await screen.findByText('Cancellation request failed.')).toBeInTheDocument()

    cleanup()
    hasPermission.mockImplementation((permission) => permission !== 'RunbookRun')
    openPage('runs/by-id/21', published, { readRun })
    expect(await screen.findByText(/Run #21/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel run' })).not.toBeInTheDocument()
  })

  it('keeps the form open and displays the backend rejection', async () => {
    const send = vi.spyOn(axiosInstance, 'post').mockRejectedValue({
      response: { data: { msg: 'Staging is no longer eligible.' } },
    })
    openPage('run', published)
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Environment' }))
    fireEvent.click(await screen.findByText('Staging'))
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    expect(await screen.findByText('Staging is no longer eligible.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run Now' })).toBeEnabled()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('keeps submission and in-page retry working without randomUUID when storage is available', async () => {
    const getRandomValues = crypto.getRandomValues.bind(crypto)
    vi.stubGlobal('crypto', { getRandomValues })
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => respondToRun(config))
      .mockRejectedValueOnce(new AxiosError('Request timed out', 'ECONNABORTED'))
    axiosInstance.defaults.adapter = send

    openPage('run', published)
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry submission' }))
    await screen.findByText(/Run #21/)
    const [first, retry] = send.mock.calls.map(([config]) => JSON.parse(config.data))
    expect(first.idempotencyKey).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
    expect(retry).toEqual(first)
  })

  it('blocks submission when session storage writes fail, including after reload', async () => {
    const write = vi.fn(() => {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError')
    })
    vi.spyOn(window, 'sessionStorage', 'get').mockReturnValue({
      length: 0, key: () => null, getItem: () => null, setItem: write, removeItem: vi.fn(), clear: vi.fn(),
    })
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => respondToRun(config))
    axiosInstance.defaults.adapter = send

    for (let visit = 0; visit < 2; visit += 1) {
      const page = openPage('run', published)
      await selectStaging()
      const runNow = screen.getByRole('button', { name: 'Run Now' })
      fireEvent.click(runNow)
      expect(await screen.findByText('New runs are disabled because browser session storage is unavailable.')).toBeInTheDocument()
      expect(runNow).toBeDisabled()
      expect(screen.getByRole('link', { name: 'View run history' })).toHaveAttribute('href', `${base}9/runs`)
      expect(screen.queryByRole('button', { name: 'Retry submission' })).not.toBeInTheDocument()
      expect(send).not.toHaveBeenCalled()
      page.unmount()
    }
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('blocks a fresh execution after the server accepts a run, its response is lost and storage is blocked on reload', async () => {
    const executions = new Map<string, string>()
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
      const { idempotencyKey } = JSON.parse(config.data)
      if (executions.has(idempotencyKey)) return respondToRun(config)
      executions.set(idempotencyKey, config.data)
      throw new AxiosError('Response lost', 'ERR_NETWORK', config)
    })
    axiosInstance.defaults.adapter = send
    const firstPage = openPage('run', published)
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))
    await screen.findByRole('button', { name: 'Retry submission' })
    expect(executions.size).toBe(1)
    firstPage.unmount()

    const storage = vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('Storage blocked', 'SecurityError')
    })
    try {
      const blockedPage = openPage('run', published)
      await selectStaging()
      expect(screen.getByText('New runs are disabled because browser session storage is unavailable.')).toBeInTheDocument()
      const runNow = screen.getByRole('button', { name: 'Run Now' })
      expect(runNow).toBeDisabled()
      fireEvent.submit(runNow.closest('form')!)
      expect(send).toHaveBeenCalledTimes(1)
      blockedPage.unmount()
    } finally {
      storage.mockRestore()
    }

    openPage('run', published)
    fireEvent.click(await screen.findByRole('button', { name: 'Retry submission' }))
    await screen.findByText(/Run #21/)
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1][0].data).toBe(send.mock.calls[0][0].data)
    expect(executions.size).toBe(1)
  })

  it('clears the idempotency key and opens the failed run when submission returns 503 with data.id', async () => {
    const failedRun: RunbookRunDto = { ...accepted, id: 21, state: 'Failed' }
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
      const response = {
        data: { code: 503, msg: 'Worker dispatch failed', data: failedRun },
        status: 503,
        statusText: 'Service Unavailable',
        headers: {},
        config,
      }
      throw new AxiosError('Service Unavailable', 'ERR_BAD_RESPONSE', config, undefined, response)
    })
    axiosInstance.defaults.adapter = send
    openPage('run', published, { readRun: () => runStatus('Failed', 'Worker dispatch failed') })
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))

    expect(await screen.findByText(/Run #21/)).toBeInTheDocument()
    expect(await screen.findByText('Worker dispatch failed')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Run Backup database' })).toBeInTheDocument()
    expect(sessionStorage.length).toBe(0)
  })

  it('clears the idempotency key when a retry returns 503 with data.id, but keeps it when 503 has no run id', async () => {
    const failedRun: RunbookRunDto = { ...accepted, id: 21, state: 'Failed' }
    const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
      const response = {
        data: { code: 503, msg: 'Worker dispatch failed', data: failedRun },
        status: 503,
        statusText: 'Service Unavailable',
        headers: {},
        config,
      }
      throw new AxiosError('Service Unavailable', 'ERR_BAD_RESPONSE', config, undefined, response)
    })
      .mockImplementationOnce(async (config) => {
        const response = {
          data: { code: 503, msg: 'Gateway temporarily unavailable', data: null },
          status: 503,
          statusText: 'Service Unavailable',
          headers: {},
          config,
        }
        throw new AxiosError('Service Unavailable', 'ERR_BAD_RESPONSE', config, undefined, response)
      })
    axiosInstance.defaults.adapter = send
    openPage('run', published, { readRun: () => runStatus('Failed', 'Worker dispatch failed') })
    await selectStaging()
    fireEvent.click(screen.getByRole('button', { name: 'Run Now' }))

    const retry = await screen.findByRole('button', { name: 'Retry submission' })
    expect(sessionStorage.length).toBe(1)
    fireEvent.click(retry)

    expect(await screen.findByText(/Run #21/)).toBeInTheDocument()
    expect(await screen.findByText('Worker dispatch failed')).toBeInTheDocument()
    expect(sessionStorage.length).toBe(0)
  })

  it('loads a failed run and pinned version from a direct link and automatically loads all log pages', async () => {
    const readLogs = vi.fn((after?: number) => after
      ? logPage('Permission denied', 2, false, 2)
      : logPage('Opening backup folder', 1, true))
    openPage('runs/by-id/21', { ...published, name: 'Renamed backup' }, {
      readRun: () => runStatus('Failed', 'Script exited with code 1'),
      readLogs,
    })
    expect(await screen.findByText('Failed')).toBeInTheDocument()
    expect(screen.getByText('Script exited with code 1')).toBeInTheDocument()
    expect(screen.getByText('3', { exact: true })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Live Output' }))
    expect((await screen.findByText('Opening backup folder')).closest('.overflow-y-auto')).toHaveClass('h-full', 'min-h-0')
    const errorLogLine = (await screen.findByText('Permission denied')).closest('.sq-task-line')
    expect(errorLogLine).toHaveAttribute('data-category', 'Error')
    expect(errorLogLine).toHaveAttribute('data-has-time', 'true')
    expect(screen.queryByRole('button', { name: 'Load more logs' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Issues 1' }))
    expect(screen.queryByText('Opening backup folder')).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter logs' }), { target: { value: 'other output' } })
    expect(screen.getByText('No logs match these filters.')).toBeInTheDocument()
    expect(readLogs).toHaveBeenNthCalledWith(2, 1)
    expect(screen.queryByRole('button', { name: /cancel|resume|retry run/i })).not.toBeInTheDocument()
  })

  it('loads all remaining log pages before copying or downloading logs', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    let calls = 0
    const readLogs = vi.fn((after?: number) => {
      calls += 1
      if (calls === 1) return logPage('Line 1', 1, true)
      if (calls === 2) throw { response: { status: 502, data: { msg: 'Temporary glitch' } } }
      if (after === 1) return logPage('Line 2', 2, true)
      return logPage('Final error line', 3, false, 2)
    })
    openPage('runs/by-id/21', published, {
      readRun: () => runStatus('Failed', 'Script exited with code 1'),
      readLogs,
    })
    fireEvent.click(await screen.findByRole('tab', { name: 'Live Output' }))
    expect(await screen.findByText('Line 1')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Load more logs' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).toContain('Line 1')
    expect(writeText.mock.calls[0][0]).toContain('Line 2')
    expect(writeText.mock.calls[0][0]).toContain('Final error line')
    expect(screen.getByText('Final error line')).toBeInTheDocument()
    expect(screen.queryByText('Temporary glitch')).not.toBeInTheDocument()
  })

  it('keeps the failed run summary visible when log loading returns 404', async () => {
    openPage('runs/by-id/21', published, {
      readRun: () => runStatus('Failed', 'Worker dispatch failed'),
      readLogs: () => { throw { response: { status: 404, data: { msg: 'Task logs not found.' } } } },
    })

    expect(await screen.findByText('Failed')).toBeInTheDocument()
    expect(screen.getByText('Worker dispatch failed')).toBeInTheDocument()
    expect(screen.getByText('Task logs not found.')).toBeInTheDocument()
  })

  it('aborts log export without copying truncated logs if unmounted while draining pages', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    let calls = 0
    let resolvePage2!: (value: ReturnType<typeof logPage>) => void
    const readLogs = vi.fn(() => {
      calls += 1
      if (calls === 1) return logPage('Line 1', 1, true)
      if (calls === 2) throw { response: { status: 502, data: { msg: 'Temporary glitch' } } }
      return new Promise<ReturnType<typeof logPage>>((resolve) => { resolvePage2 = resolve })
    })
    const view = openPage('runs/by-id/21', published, {
      readRun: () => runStatus('Failed', 'Script exited with code 1'),
      readLogs: readLogs as unknown as (after?: number) => ReturnType<typeof logPage>,
    })
    fireEvent.click(await screen.findByRole('tab', { name: 'Live Output' }))
    expect(await screen.findByText('Line 1')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Load more logs' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(resolvePage2).toBeTypeOf('function'))
    view.unmount()
    await act(async () => resolvePage2(logPage('Line 2', 2, false)))
    expect(writeText).not.toHaveBeenCalled()
  })

  it('does not read logs if the run belongs to a different Runbook', async () => {
    openPage('runs/by-id/21', published, { readRun: () => ({ ...runStatus('Success'), runbookId: 10 }) })

    expect(await screen.findByText('This Runbook run is not available.')).toBeInTheDocument()
    expect(apiV2.get).not.toHaveBeenCalledWith('/v2/runbooks/runs/21/logs', expect.anything())
  })

  it('resolves existing task-ID links across pages after a Runbook rename', async () => {
    const history = Array.from({ length: 100 }, (_, index) => ({ ...runStatus('Success'), id: 1000 + index, taskId: 1000 + index }))
    history.push(runStatus('Success'))
    openPage('runs/42', { ...published, name: 'Renamed backup' }, {
      history,
      readRun: () => runStatus('Success'),
      readLogs: () => logPage('Legacy task output'),
    })

    fireEvent.click(await screen.findByRole('tab', { name: 'Live Output' }))
    expect(await screen.findByText('Legacy task output')).toBeInTheDocument()
    expect(apiV2.get).toHaveBeenCalledWith('/v2/runbooks/9/runs', expect.objectContaining({
      params: { projectId: 7, spaceId: 1, pageIndex: 2, pageSize: 100 },
    }))
    expect(apiV2.get).not.toHaveBeenCalledWith('/tasks/42', expect.anything())
  })

  it('never loads generic task logs when the scoped Runbook history has no matching task', async () => {
    const unrelatedRun = { ...runStatus('Success'), runbookId: 13 }
    openPage('runs/42', published, { history: [unrelatedRun] })
    expect(await screen.findByText('This Runbook run is not available.')).toBeInTheDocument()
    expect(vi.mocked(apiV2.get).mock.calls.some(([url]) => url.startsWith('/tasks/') || url.endsWith('/logs'))).toBe(false)
  })

  it('keeps logs and resumes polling from the previous cursor after a transient failure', async () => {
    vi.useFakeTimers()
    const readLogs = vi.fn()
      .mockReturnValueOnce(logPage('First log line'))
      .mockImplementationOnce(() => { throw { response: { status: 502, data: { msg: 'Temporarily unavailable' } } } })
      .mockReturnValueOnce(logPage('Second log line', 2))
    const readRun = vi.fn().mockReturnValueOnce(runStatus('Executing'))
      .mockReturnValueOnce(runStatus('Executing')).mockReturnValue(runStatus('Success'))
    await act(async () => { openPage('runs/by-id/21', published, { readLogs, readRun }) })
    fireEvent.click(screen.getByRole('tab', { name: 'Live Output' }))
    expect(screen.getByText('First log line')).toBeInTheDocument()
    expect(document.querySelector('time[datetime="2026-12-07T09:00:05Z"]')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Following' }))
    expect(screen.getByRole('button', { name: 'Follow' })).toHaveAttribute('aria-pressed', 'false')

    await act(async () => vi.advanceTimersByTimeAsync(3000))
    expect(screen.getByText('Temporarily unavailable')).toBeInTheDocument()
    expect(screen.getByText('First log line')).toBeInTheDocument()

    await act(async () => vi.advanceTimersByTimeAsync(3000))
    expect(screen.getByText('First log line')).toBeInTheDocument()
    expect(screen.getByText('Second log line')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Follow' })).not.toBeInTheDocument()
    expect(screen.queryByText('Temporarily unavailable')).not.toBeInTheDocument()
    expect(readLogs.mock.calls).toEqual([[undefined], [1], [1]])
  })
})

it('shows saved runs in Overview and Runs, using run IDs for detail links', async () => {
  openPage('', published, {
    history: [
      { ...runStatus('Success'), environmentName: 'TEST' },
      { ...runStatus('Success'), id: 20, taskId: 41, environmentName: 'TEST' },
    ],
  })
  const latestRun = await screen.findByRole('link', { name: 'Run details' })
  expect(latestRun).toHaveAttribute('href', `${base}9/runs/by-id/21`)
  expect(within(latestRun).getByText('Success')).toBeInTheDocument()
  expect(within(latestRun).getByText('Version 3 · TEST')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('link', { name: 'Runs' }))
  expect(await screen.findByText('TEST · Task #42')).toBeInTheDocument()
  expect(screen.getByText('TEST · Task #41')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /needs approval/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('option', { name: /needs approval/i })).not.toBeInTheDocument()
  expect(apiV2.get).not.toHaveBeenCalledWith('/tasks', expect.anything())
})

it('updates live duration and rechecks only the current unfiltered history page', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-07T09:00:10Z'))
  const activeRun = { ...runStatus('Executing'), startTime: '2026-12-07T09:00:00Z' }
  const history = [activeRun]
  await act(async () => { openPage('runs', published, { history }) })
  expect(screen.getByText('10s')).toBeInTheDocument()
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  expect(screen.getByText('11s')).toBeInTheDocument()

  history[0] = { ...activeRun, state: 'Success', completedTime: '2026-12-07T09:00:12Z' }
  await act(async () => vi.advanceTimersByTimeAsync(14000))
  expect(within(screen.getByRole('table')).getByText('Success')).toBeInTheDocument()
  expect(screen.getByText('12s')).toBeInTheDocument()
  expect(vi.mocked(apiV2.get).mock.calls.filter(([url]) => url === '/v2/runbooks/9/runs')
    .map(([, config]) => config?.params)).toEqual(Array(2).fill({ projectId: 7, spaceId: 1, pageIndex: 1, pageSize: 50 }))
})

it('searches and filters runs across the full history, including records after 100', async () => {
  const history = Array.from({ length: 101 }, (_, index) => ({
    ...runStatus(index === 100 ? 'Failed' : 'Success'), id: index + 1, taskId: 1001 + index,
    environmentName: index === 100 ? 'Cold storage' : 'Staging',
  }))
  openPage('runs', published, { history })
  const historyQueries = () => vi.mocked(apiV2.get).mock.calls.filter(([url]) => url === '/v2/runbooks/9/runs')
    .map(([, config]) => config?.params)
  const request = (pageIndex: number, pageSize: number) => ({ projectId: 7, spaceId: 1, pageIndex, pageSize })
  expect(await screen.findByText('Staging · Task #1001')).toBeInTheDocument()
  expect(screen.queryByText('Cold storage · Task #1101')).not.toBeInTheDocument()
  expect(historyQueries()).toEqual([request(1, 50)])
  fireEvent.click(screen.getByTitle('3'))
  expect(await screen.findByText('Cold storage · Task #1101')).toBeInTheDocument()
  fireEvent.click(screen.getByTitle('1'))
  expect(await screen.findByText('Staging · Task #1001')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Show advanced filters' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Task or snapshot' }), { target: { value: 'Task #1101' } })
  expect(await screen.findByText('Cold storage · Task #1101')).toBeInTheDocument()
  expect(screen.queryByText('Staging · Task #1001')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Environment' }))
  fireEvent.click(await screen.findByTitle('Cold storage'))
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Filter by task state' }))
  const failedOption = await waitFor(() => {
    const match = screen.getAllByTitle('Failed').find((element) => element.classList.contains('ant-select-item-option'))
    expect(match).toBeTruthy()
    return match!
  })
  fireEvent.click(failedOption)
  expect(screen.getByText('Cold storage · Task #1101')).toBeInTheDocument()
  expect(screen.queryByText('Staging · Task #1001')).not.toBeInTheDocument()

  expect(historyQueries()).toEqual([request(1, 50), request(3, 50), request(1, 100), request(2, 100), request(1, 100)])
})
