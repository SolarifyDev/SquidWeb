import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PermissionProvider } from 'contexts/PermissionContext'
import { clearAuthSession, setAuthSession } from 'utils/auth'
import { axiosInstance } from 'utils/request'
import RunbookCreatePage from './RunbookCreatePage'
import RunbookDetailLayout from './RunbookDetailLayout'
import RunbookProcessPage from './RunbookProcessPage'
import RunbooksListPage from './RunbooksListPage'
import { clearProjectLookupCache } from './shared'

vi.mock('./useProjectRunbookContext', () => ({
  useProjectRunbookContext: () => ({
    project: { id: 7, spaceId: 1 }, spaceId: 'Spaces-1', projectName: 'checkout', loading: false,
  }),
}))

const base = '/Spaces-1/projects/checkout/operations/runbooks'
const defaultAdapter = axiosInstance.defaults.adapter
const runbook = { id: 1, name: 'Backup database', tags: [], publishedSnapshotId: 11 }

function HistoryBack() {
  const navigate = useNavigate()
  return <button onClick={() => navigate(-1)}>Browser Back</button>
}

function openPage(path = base, previousPath?: string) {
  render(
    <PermissionProvider>
      <MemoryRouter initialEntries={previousPath ? [previousPath, path] : [path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        {previousPath && <HistoryBack />}
        <Routes>
          <Route path={base} element={<RunbooksListPage />} />
          <Route path={`${base}/create`} element={<RunbookCreatePage />} />
          <Route path="/:spaceId/projects/:projectName/operations/runbooks/:runbookId" element={<RunbookDetailLayout />}>
            <Route path="process" element={<RunbookProcessPage />} />
            <Route path="process/*" element={<RunbookProcessPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </PermissionProvider>,
  )
}

function response(config: InternalAxiosRequestConfig, data: unknown) {
  return { data: { code: 200, data }, status: 200, statusText: 'OK', headers: {}, config }
}

function rejectRequest(config: InternalAxiosRequestConfig, status: number): never {
  throw new AxiosError('Request failed', undefined, config, undefined,
    { data: {}, status, statusText: '', headers: {}, config })
}

beforeEach(() => setAuthSession('test-token', { id: 1, userName: 'operator', displayName: 'Operator' }))

afterEach(() => {
  cleanup()
  axiosInstance.defaults.adapter = defaultAdapter
  clearAuthSession()
  clearProjectLookupCache()
})

it('keeps Add Runbook visible while permission is unknown and blocks the list on confirmed denial', async () => {
  let completePermissions!: () => void
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    if (config.url !== '/v2/users/me/permissions') throw new Error(`Unexpected request ${config.url}`)
    await new Promise<void>((resolve) => { completePermissions = resolve })
    return response(config, { permissions: [] })
  })
  axiosInstance.defaults.adapter = send
  openPage()

  expect(screen.getByText('Checking Runbook permissions…')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add Runbook' })).toBeDisabled()
  expect(screen.queryByText(/RunbookView is required/)).not.toBeInTheDocument()
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
  await act(async () => completePermissions())

  expect(await screen.findByText(/RunbookView is required/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Add Runbook' })).not.toBeInTheDocument()
  expect(screen.queryByText('Failed to load Runbooks.')).not.toBeInTheDocument()
  expect(send.mock.calls.map(([config]) => config.url)).toEqual(['/v2/users/me/permissions'])
})

it('uses the scoped list after the permission lookup fails and restores actions when permissions retry succeeds', async () => {
  let lookups = 0
  axiosInstance.defaults.adapter = async (config) => {
    if (config.url === '/v2/users/me/permissions') {
      if (++lookups === 1) rejectRequest(config, 503)
      return response(config, { permissions: ['RunbookView', 'RunbookEdit', 'RunbookRun'] })
    }
    expect(config.url).toBe('/v2/runbooks')
    expect(config.params).toMatchObject({ projectId: 7, spaceId: 1 })
    return response(config, { totalCount: 1, items: [runbook] })
  }
  openPage()

  expect(await screen.findByRole('link', { name: 'Backup database' })).toBeInTheDocument()
  expect(screen.getByText('Unable to confirm Runbook permissions.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add Runbook' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Run Now' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Retry permission check' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Run Now' })).toBeEnabled())
  expect(screen.getByRole('button', { name: 'Add Runbook' })).toBeEnabled()
})

it.each([
  [403, 'RunbookView is required to view Runbooks in this project.'],
  [503, 'Failed to load Runbooks.'],
])('distinguishes a scoped list HTTP %i after the permission lookup fails', async (status, message) => {
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    if (config.url === '/v2/users/me/permissions') rejectRequest(config, 503)
    expect(config.url).toBe('/v2/runbooks')
    return rejectRequest(config, status)
  })
  axiosInstance.defaults.adapter = send
  openPage()

  expect(await screen.findByText(message)).toBeInTheDocument()
  expect(send.mock.calls.map(([config]) => config.url)).toEqual(['/v2/users/me/permissions', '/v2/runbooks'])
  expect(screen.queryByText('No Runbooks yet')).not.toBeInTheDocument()
})

it('shows a retryable permission error on direct create without claiming RunbookEdit was denied', async () => {
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => rejectRequest(config, 503))
  axiosInstance.defaults.adapter = send
  openPage(`${base}/create`)

  expect(await screen.findByText('Unable to confirm Runbook permissions.')).toBeInTheDocument()
  expect(screen.queryByText(/RunbookEdit is required/)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  expect(send.mock.calls.map(([config]) => config.url)).toEqual(['/v2/users/me/permissions'])
})

it('keeps the Runbook process readable and disables step changes for a viewer', async () => {
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    switch (config.url) {
      case '/v2/users/me/permissions': return response(config, { permissions: ['RunbookView'] })
      case '/v2/projects': return response(config, { totalCount: 1, items: [{ id: 7, spaceId: 1, slug: 'checkout' }] })
      case '/v2/runbooks/1': return response(config, { ...runbook, projectId: 7, spaceId: 1, processId: 10 })
      case '/deployment-steps/list': return response(config, { count: 1, steps: [{
        id: 8, name: 'Back up application', stepOrder: 1, properties: [], actions: [{
          id: 'script-1', name: 'Backup script', actionType: 'Squid.Script', properties: [
            { propertyName: 'Squid.Action.Script.ScriptBody', propertyValue: 'echo backup-complete' },
          ],
        }],
      }] })
      default: throw new Error(`Unexpected request ${config.url}`)
    }
  })
  axiosInstance.defaults.adapter = send
  openPage(`${base}/1/process/steps?actionId=script-1`)

  expect(await screen.findByRole('heading', { name: 'Back up application' })).toBeInTheDocument()
  expect(screen.getByText('Backup script')).toBeInTheDocument()
  expect(screen.getByText('echo backup-complete').closest('.cm-content')).toHaveAttribute('contenteditable', 'false')
  expect(screen.getByDisplayValue('Back up application')).toBeDisabled()
  expect(screen.getAllByRole('radio').every((radio) => (radio as HTMLInputElement).disabled)).toBe(true)
  expect(screen.getAllByRole('checkbox').every((checkbox) => (checkbox as HTMLInputElement).disabled)).toBe(true)
  expect(screen.getByRole('button', { name: 'Add Step' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Step options' })).toBeDisabled()
  expect(send.mock.calls.every(([config]) => config.method === 'get')).toBe(true)
})

it.each(['HTTP 403', 'business 403'])('keeps a loaded Runbook readable after a scoped edit denial (%s)', async (kind) => {
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    switch (config.url) {
      case '/v2/users/me/permissions': return response(config, { permissions: ['RunbookView', 'RunbookEdit'] })
      case '/v2/runbooks/1': return response(config, { ...runbook, projectId: 7, spaceId: 1 })
      case '/v2/runbooks/1/runs': return response(config, { totalCount: 0, items: [] })
      case '/v2/runbooks/1/copies':
        if (kind === 'HTTP 403') rejectRequest(config, 403)
        return { ...response(config, undefined), data: { code: 403, msg: 'Edit denied in this project.' } }
      default: throw new Error(`Unexpected request ${config.url}`)
    }
  })
  axiosInstance.defaults.adapter = send
  openPage(`${base}/1`)

  fireEvent.click(await screen.findByRole('button', { name: 'Runbook actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Clone' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Copy' }))

  expect(await screen.findByText('You do not have permission to edit this Runbook.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Process' })).toBeInTheDocument()
  expect(screen.queryByText('Failed to load Runbook.')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Runbook actions' }))
  expect(await screen.findByRole('menuitem', { name: 'Audit Trail' })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: 'Delete Runbook' })).not.toBeInTheDocument()
  expect(send.mock.calls.filter(([config]) => config.method === 'post').map(([config]) => config.url)).toEqual(['/v2/runbooks/1/copies'])
})

it('keeps a copy conflict in the dialog and disables deleting the published Runbook', async () => {
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    switch (config.url) {
      case '/v2/users/me/permissions': return response(config, { permissions: ['RunbookView', 'RunbookEdit'] })
      case '/v2/runbooks/1': return response(config, { ...runbook, projectId: 7, spaceId: 1 })
      case '/v2/runbooks/1/runs': return response(config, { totalCount: 0, items: [] })
      case '/v2/runbooks/1/copies': return { ...response(config, undefined), data: { code: 409, msg: 'Name is already in use.' } }
      default: throw new Error(`Unexpected request ${config.url}`)
    }
  })
  axiosInstance.defaults.adapter = send
  openPage(`${base}/1`)

  fireEvent.click(await screen.findByRole('button', { name: 'Runbook actions' }))
  expect(await screen.findByRole('menuitem', { name: 'Delete unavailable (published Runbook)' })).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(screen.getByRole('menuitem', { name: 'Clone' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Copy Runbook' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Copy' }))
  expect(await dialog.findByText('Name is already in use.')).toBeInTheDocument()
  expect(dialog.getByRole('textbox', { name: 'Runbook copy name' })).toHaveValue('Backup database (copy)')
  fireEvent.change(dialog.getByRole('textbox', { name: 'Runbook copy name' }), { target: { value: 'Another copy' } })
  expect(dialog.queryByText('Name is already in use.')).not.toBeInTheDocument()
  expect(await dialog.findByRole('button', { name: 'Copy' })).toBeEnabled()
})

it('shows scoped Runbook environments and returns from the editor to the process overview', async () => {
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    switch (config.url) {
      case '/v2/users/me/permissions': return response(config, { permissions: ['RunbookView', 'RunbookEdit'] })
      case '/v2/runbooks/1': return response(config, { ...runbook, projectId: 7, spaceId: 1, processId: 10 })
      case '/deployment-steps/list': return response(config, { count: 1, steps: [{
        id: 8, name: 'Back up application', stepOrder: 1, properties: [], actions: [{
          id: 'script-1', name: 'Backup script', actionType: 'Squid.Script', properties: [], environments: [91, 92],
        }],
      }] })
      case '/v2/environments':
        expect(config.params.spaceId).toBe(1)
        return response(config, { totalCount: 1, items: [{ id: 91, name: 'Staging', spaceId: 1 }] })
      default: throw new Error(`Unexpected request ${config.url}`)
    }
  })
  axiosInstance.defaults.adapter = send
  openPage(`${base}/1/process`)

  const step = await screen.findByRole('button', { name: /Back up application/ })
  expect(within(step).getByText('Runs only in')).toBeInTheDocument()
  expect(await within(step).findByText('Staging')).toBeInTheDocument()
  expect(within(step).getByText('Environment #92')).toBeInTheDocument()
  fireEvent.click(step)
  fireEvent.click(await screen.findByRole('button', { name: 'Draft Process' }))
  expect(await screen.findByRole('button', { name: /Back up application/ })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Add Step' }))
  expect(await screen.findByRole('heading', { name: 'Choose a step' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Kubernetes' })).not.toBeInTheDocument()
  expect(screen.getByText('Run a Script', { exact: true })).toBeInTheDocument()
})

it.each(['Process tab', 'Browser Back'])('returns from a saved step to the process overview via %s', async (navigation) => {
  axiosInstance.defaults.adapter = async (config) => {
    switch (config.url) {
      case '/v2/users/me/permissions': return response(config, { permissions: ['RunbookView'] })
      case '/v2/runbooks/1': return response(config, { ...runbook, projectId: 7, spaceId: 1, processId: 10 })
      case '/deployment-steps/list': return response(config, { count: 1, steps: [{
        id: 8, name: 'Back up application', stepOrder: 1, properties: [], actions: [{
          id: 'script-1', name: 'Backup script', actionType: 'Squid.Script', properties: [],
        }],
      }] })
      default: throw new Error(`Unexpected request ${config.url}`)
    }
  }
  const overview = `${base}/1/process`
  openPage(`${overview}/steps?actionId=script-1`, overview)
  expect(await screen.findByRole('heading', { name: 'Back up application' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Back up application.*Runs for any environment/ })).not.toBeInTheDocument()

  fireEvent.click(navigation === 'Browser Back' ? screen.getByRole('button', { name: 'Browser Back' })
    : screen.getByRole('link', { name: 'Process' }))

  expect(await screen.findByRole('button', { name: /Back up application.*Runs for any environment/ })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Back up application' })).not.toBeInTheDocument()
})

it('resolves the environment name in the overview after saving the first scoped step', async () => {
  const step = {
    id: 8, name: 'Back up application', stepOrder: 1, isRequired: true,
    properties: [{ propertyName: 'Squid.Action.TargetRoles', propertyValue: 'linux' }],
    actions: [{
      id: 'script-1', name: 'Backup script', actionType: 'Squid.Script', isRequired: true,
      properties: [
        { propertyName: 'Squid.Action.Script.Syntax', propertyValue: 'Bash' },
        { propertyName: 'Squid.Action.Script.ScriptBody', propertyValue: 'echo backup' },
      ],
    }],
  }
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    switch (config.url) {
      case '/v2/users/me/permissions': return response(config, { permissions: ['RunbookView', 'RunbookEdit'] })
      case '/v2/runbooks/1': return response(config, { ...runbook, projectId: 7, spaceId: 1, processId: 10 })
      case '/deployment-steps/list': return response(config, { count: 1, steps: [step] })
      case '/v2/target-tags': return response(config, { totalCount: 0, items: [] })
      case '/v2/environments': return response(config, { totalCount: 1, items: [{ id: 91, name: 'Staging', spaceId: 1 }] })
      case '/deployment-steps/update': return response(config, JSON.parse(config.data).step)
      default: throw new Error(`Unexpected request ${config.url}`)
    }
  })
  axiosInstance.defaults.adapter = send
  openPage(`${base}/1/process`)
  expect(await screen.findByText('Runs for any environment')).toBeInTheDocument()
  expect(send.mock.calls.some(([config]) => config.url === '/v2/environments')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: /Back up application.*Runs for any environment/ }))
  fireEvent.click(await screen.findByRole('button', { name: /^Conditions\b/ }))
  fireEvent.click(await screen.findByRole('button', { name: /^Environments\b/ }))
  fireEvent.click(await screen.findByRole('radio', { name: 'Run only for specific environments' }))
  const picker = screen.getByText('Select environments', { exact: true }).closest('.ant-select') as HTMLElement
  fireEvent.mouseDown(within(picker).getByRole('combobox'))
  fireEvent.click(await screen.findByText('Staging', { exact: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(send.mock.calls.find(([config]) => config.url === '/deployment-steps/update'))
    .toBeDefined())
  const update = send.mock.calls.find(([config]) => config.url === '/deployment-steps/update')![0]
  expect(JSON.parse(update.data)).toMatchObject({ runbookId: 1, step: { actions: [{ environments: [91] }] } })
  await screen.findByText('Step updated')
  fireEvent.click(screen.getByRole('button', { name: 'Draft Process' }))
  expect(await screen.findByRole('button', { name: /Back up application.*Runs only in Staging/ })).toBeInTheDocument()
}, 15_000)

it('paginates Runbooks and searches descriptions and tags beyond the API’s first 100 records', async () => {
  const records = Array.from({ length: 101 }, (_, index) => ({ ...runbook, id: index + 1, name: `Runbook ${index + 1}`,
    description: index === 100 ? 'Archive expired logs' : '', tags: index === 100 ? ['cold storage'] : [] }))
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    if (config.url === '/v2/users/me/permissions') return response(config, { permissions: ['RunbookView'] })
    expect(config.url).toBe('/v2/runbooks')
    const { pageIndex, pageSize } = config.params
    return response(config, { totalCount: records.length, items: records.slice((pageIndex - 1) * pageSize, pageIndex * pageSize) })
  })
  axiosInstance.defaults.adapter = send
  openPage()

  expect(await screen.findByRole('link', { name: 'Runbook 1' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Runbook 101' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Add Runbook' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Run Now' })).not.toBeInTheDocument()
  expect(screen.getByText('1–30 of 101')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  expect(screen.getByRole('link', { name: 'Runbook 31' })).toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search Runbooks' }), { target: { value: 'expired logs' } })
  expect(screen.getByRole('link', { name: 'Runbook 101' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Runbook 31' })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }))
  const tagFilter = screen.getByRole('combobox', { name: 'Filter Runbooks by tags' })
  fireEvent.mouseDown(tagFilter)
  expect(await screen.findByRole('option', { name: 'cold storage' })).toBeInTheDocument()
  fireEvent.keyDown(tagFilter, { key: 'Enter', keyCode: 13, which: 13 })
  expect(screen.getByRole('link', { name: 'Runbook 101' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Runbook 1' })).not.toBeInTheDocument()
  expect(send.mock.calls.map(([config]) => config).filter(({ url }) => url === '/v2/runbooks')
    .map(({ params }) => [params.pageIndex, params.pageSize])).toEqual([[1, 100], [2, 100], [1, 100]])
}, 15_000)

it('creates a Runbook in a modal from the list, shows validation errors, and navigates on success', async () => {
  let attempt = 0
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    switch (config.url) {
      case '/v2/users/me/permissions': return response(config, { permissions: ['RunbookView', 'RunbookEdit'] })
      case '/v2/runbooks':
        if (config.method === 'get') return response(config, { totalCount: 0, items: [] })
        attempt += 1
        if (attempt === 1) {
          return { ...response(config, undefined), data: { code: 409, msg: 'A Runbook with this name already exists.', errorKind: 'runbook.name_conflict', fieldErrors: [{ field: 'Runbook.Name', message: 'A Runbook with this name already exists.' }] } }
        }
        return response(config, { ...runbook, id: 42, projectId: 7, spaceId: 1, name: 'Rotate TLS cert' })
      case '/v2/runbooks/42': return response(config, { ...runbook, id: 42, projectId: 7, spaceId: 1, name: 'Rotate TLS cert' })
      case '/v2/runbooks/42/runs': return response(config, { totalCount: 0, items: [] })
      default: throw new Error(`Unexpected request ${config.url}`)
    }
  })
  axiosInstance.defaults.adapter = send
  openPage()

  expect(await screen.findByText('No Runbooks yet')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Add Runbook' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Add New Runbook' }))
  fireEvent.click(dialog.getByRole('button', { name: 'Create Runbook' }))
  expect(dialog.getAllByText('Runbook name is required.').length).toBeGreaterThan(0)

  fireEvent.change(dialog.getByRole('textbox', { name: 'Name' }), { target: { value: 'Rotate TLS cert' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Create Runbook' }))
  expect((await dialog.findAllByText('A Runbook with this name already exists.')).length).toBeGreaterThan(0)

  fireEvent.click(dialog.getByRole('button', { name: 'Create Runbook' }))
  expect(await screen.findByRole('heading', { name: 'Rotate TLS cert' })).toBeInTheDocument()
  expect(screen.queryByRole('dialog', { name: 'Add New Runbook' })).not.toBeInTheDocument()
})

it('deletes an unpublished Runbook via confirmation modal and keeps errors inside the modal', async () => {
  const unpublished = { ...runbook, projectId: 7, spaceId: 1, publishedSnapshotId: null }
  let attempts = 0
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    switch (config.url) {
      case '/v2/users/me/permissions': return response(config, { permissions: ['RunbookView', 'RunbookEdit'] })
      case '/v2/runbooks/1':
        if (config.method === 'delete') {
          attempts += 1
          if (attempts === 1) return { ...response(config, undefined), data: { code: 409, msg: 'Runbook has active runs.' } }
          return response(config, { id: 1 })
        }
        return response(config, unpublished)
      case '/v2/runbooks/1/runs': return response(config, { totalCount: 0, items: [] })
      case '/v2/runbooks': return response(config, { totalCount: 0, items: [] })
      default: throw new Error(`Unexpected request ${config.url}`)
    }
  })
  axiosInstance.defaults.adapter = send
  openPage(`${base}/1`)

  fireEvent.click(await screen.findByRole('button', { name: 'Runbook actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete Runbook' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'Delete Backup database?' }))
  const deleteButton = dialog.getByRole('button', { name: 'Delete' })
  expect(deleteButton).toBeDisabled()

  fireEvent.change(dialog.getByRole('textbox', { name: 'Confirm Runbook name' }), { target: { value: 'Backup database' } })
  expect(deleteButton).toBeEnabled()
  fireEvent.click(deleteButton)
  expect(await dialog.findByText('Runbook has active runs.')).toBeInTheDocument()
  expect(screen.queryByText('Failed to load Runbook.')).not.toBeInTheDocument()

  fireEvent.click(deleteButton)
  expect(await screen.findByText('No Runbooks yet')).toBeInTheDocument()
})
