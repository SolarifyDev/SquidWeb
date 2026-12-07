import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import type { RunbookDto, RunbookRunDto, RunbookRunStatusDto } from 'pages/apis/runbook'
import { getDeploymentSteps } from 'pages/apis/deploymentProcess'
import { AUTH_USER_KEY, clearAuthSession, setAuthSession } from 'utils/auth'
import { axiosInstance, get, post } from 'utils/request'
import RunbookDetailLayout from './RunbookDetailLayout'
import { RunbookAuditPage, RunbookRunDetailPage } from './RunbookHistoryPages'
import RunbookRunsPage from './RunbookRunsPage'
import RunbookOverviewPage from './RunbookOverviewPage'
import RunbookSettingsPage from './RunbookSettingsPage'
import { RunbookRunPage } from './RunbookWorkflowPage'

const { hasPermission } = vi.hoisted(() => ({ hasPermission: vi.fn(() => true) }))

vi.mock('utils/request', async (importOriginal) => ({
  ...await importOriginal<typeof import('utils/request')>(),
  get: vi.fn(),
}))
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

const task = (state: string, errorMessage?: string) => ({
  id: 42, name: 'Runbook', description: 'Run Runbook Backup database version 3',
  state, spaceId: 1, projectId: 7, environmentId: 2, errorMessage,
})
const logPage = (message?: string, sequenceNumber = 1, hasMore = false) => ({
  items: message ? [{ id: sequenceNumber, sequenceNumber, messageText: message }] : [],
  nextAfterSequenceNumber: message ? sequenceNumber : null,
  hasMore,
})

function openPage(path: string, detail: RunbookDto | (() => RunbookDto) = runbook, {
  environments = [{ id: 1, name: 'Development' }, { id: 2, name: 'Staging' }],
  readTask = () => task('Pending'),
  readRun = () => runStatus('Pending'),
  readLogs = (_after?: number) => logPage(),
  history = [] as RunbookRunStatusDto[],
} = {}) {
  vi.mocked(get).mockImplementation(async (url, config) => {
    if (url === '/runbooks/detail/9') return typeof detail === 'function' ? detail() : detail
    if (url === '/events/list') return { events: [{
      id: 5, category: 2, messageTemplate: 'Updated this Runbook', username: 'operator', occurred: '2026-12-01T12:00:00Z',
      referencesJson: '{}',
    }], hasMore: false, nextCursor: null }
    if (url === '/runbooks/eligible-environments/9') return { environments }
    if (url === '/v2/environments') {
      const { skip, take } = config?.params
      return { totalCount: environments.length, items: environments.slice(skip, skip + take) }
    }
    if (url === '/runbooks/runs/list/9') {
      const { pageIndex, pageSize } = config?.params
      return { count: history.length, runs: history.slice((pageIndex - 1) * pageSize, pageIndex * pageSize) }
    }
    if (url === '/tasks/42') return readTask()
    if (url === '/tasks/42/logs') return readLogs(config?.params?.afterSequenceNumber)
    if (url === '/runbooks/runs/21') return readRun()
    if (url === '/runbooks/runs/21/logs') return readLogs(config?.params?.afterSequenceNumber)
    throw new Error(`Unexpected GET ${url}`)
  })
  vi.mocked(getDeploymentSteps).mockResolvedValue({
    count: 1,
    steps: [{ id: 1, name: 'Create backup', stepOrder: 1 }],
  } as Awaited<ReturnType<typeof getDeploymentSteps>>)

  return render(
    <MemoryRouter initialEntries={[`${base}9/${path}`]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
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
    </MemoryRouter>,
  )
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
    const send = vi.spyOn(axiosInstance, 'post').mockResolvedValue({
      data: { code: 200, data: { ...runbook, allowedEnvironmentIds: [2] } }, status: 200,
    })
    openPage('settings')
    fireEvent.click(await screen.findByRole('button', { name: /^Environments/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Run in specific environments' }))
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Allowed environments' }))
    fireEvent.click(await screen.findByText('Staging'))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(get).toHaveBeenCalledWith('/v2/environments', expect.objectContaining({
      params: { skip: 0, take: 100, spaceId: 1 },
    }))
    await waitFor(() => expect(send).toHaveBeenCalledWith('/runbooks/update', expect.objectContaining({
      Runbook: expect.objectContaining({ AllowedEnvironmentIds: [2] }),
    }), undefined))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled())
  })

  it('hides local-only settings and cannot save an unchanged settings form', async () => {
    const send = vi.spyOn(axiosInstance, 'post')
    openPage('settings')
    const save = await screen.findByRole('button', { name: 'Save' })
    expect(screen.queryByText(/Multi-tenancy|Deployment Target Status|Default Failure Mode|Retention Policy|Force Package Download|Fail Target Discovery/)).not.toBeInTheDocument()
    expect(save).toBeDisabled()
    fireEvent.click(save)
    expect(send).not.toHaveBeenCalled()
  })

  it('loads persisted audit history scoped to the Runbook document and project', async () => {
    openPage('audit')
    expect(await screen.findByText('Updated this Runbook')).toBeInTheDocument()
    expect(get).toHaveBeenCalledWith('/events/list', { params: {
      spaceId: 1, projectId: 7, documentType: 'Runbook', documentId: 9, beforeId: undefined,
    } })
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
    expect(get).not.toHaveBeenCalledWith('/runbooks/eligible-environments/9', expect.anything())
  })

  it('requires RunbookRun permission even with edit permission', async () => {
    hasPermission.mockImplementation((permission?: string) => permission !== 'RunbookRun')
    openPage('run', published)
    expect(await screen.findByText(/RunbookRun permission is required/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Run Now' })).toBeDisabled()
    expect(get).not.toHaveBeenCalledWith('/runbooks/eligible-environments/9', expect.anything())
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
    expect(get).toHaveBeenCalledWith('/runbooks/eligible-environments/9', { params: { projectId: 7, spaceId: 1 } })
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
    expect(send).toHaveBeenCalledWith('/runbooks/run', {
      id: 9, projectId: 7, spaceId: 1, environmentId: 2, expectedSnapshotId: 11, idempotencyKey: expect.any(String),
    }, undefined)
    expect(trigger).toBeDisabled()

    await act(async () => acceptRun({ data: { code: 202, data: accepted }, status: 202 }))
    expect(screen.getByRole('heading', { name: 'Run Backup database' })).toBeInTheDocument()
    expect(screen.getByText('Queued')).toBeInTheDocument()
    expect(screen.getByText('Staging')).toBeInTheDocument()
    expect(screen.getByText('3', { exact: true })).toBeInTheDocument()
    expect(screen.getByText(/Run #21/)).toBeInTheDocument()
    expect(get).toHaveBeenCalledWith('/runbooks/runs/21', { silentLoading: true })
    expect(get).not.toHaveBeenCalledWith('/tasks/42', expect.anything())

    await act(async () => vi.advanceTimersByTimeAsync(3000))
    expect(screen.getByText('Succeeded')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Task Log' }))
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
    expect(first.url).toBe('/runbooks/run')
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
        const response = { data: { validationCode: 'runbook.snapshot_changed', msg: 'Published version changed.' },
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

  it('loads a failed run and pinned version from a direct link and paginates its output', async () => {
    const readLogs = vi.fn((after?: number) => after
      ? logPage('Permission denied', 2)
      : logPage('Opening backup folder', 1, true))
    openPage('runs/by-id/21', { ...published, name: 'Renamed backup' }, {
      readRun: () => runStatus('Failed', 'Script exited with code 1'),
      readLogs,
    })
    expect(await screen.findByText('Failed')).toBeInTheDocument()
    expect(screen.getByText('Script exited with code 1')).toBeInTheDocument()
    expect(screen.getByText('3', { exact: true })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Task Log' }))
    expect(await screen.findByText('Opening backup folder')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Load more logs' }))
    expect(await screen.findByText('Permission denied')).toBeInTheDocument()
    expect(screen.getByText('Opening backup folder')).toBeInTheDocument()
    expect(readLogs).toHaveBeenNthCalledWith(2, 1)
    expect(screen.queryByRole('button', { name: /cancel|resume|retry run/i })).not.toBeInTheDocument()
  })

  it('does not read logs if the run belongs to a different Runbook', async () => {
    openPage('runs/by-id/21', published, { readRun: () => ({ ...runStatus('Success'), runbookId: 10 }) })

    expect(await screen.findByText('This Runbook run is not available.')).toBeInTheDocument()
    expect(get).not.toHaveBeenCalledWith('/runbooks/runs/21/logs', expect.anything())
  })

  it('keeps existing task-ID links working', async () => {
    openPage('runs/42', published, {
      readTask: () => task('Success'),
      readLogs: () => logPage('Legacy task output'),
    })

    fireEvent.click(await screen.findByRole('tab', { name: 'Task Log' }))
    expect(screen.getByText('Legacy task output')).toBeInTheDocument()
    expect(get).toHaveBeenCalledWith('/tasks/42', { silentLoading: true })
  })
})

it('shows saved runs in Overview and Runs, using run IDs for detail links', async () => {
  openPage('', published, {
    history: [
      { ...runStatus('Success'), environmentName: 'TEST' },
      { ...runStatus('Success'), id: 20, taskId: 41, environmentName: 'TEST' },
    ],
  })
  expect(await screen.findByText('Success · Version 3 · TEST')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Run details' })).toHaveAttribute('href', `${base}9/runs/by-id/21`)
  fireEvent.click(screen.getByRole('link', { name: 'Runs' }))
  expect(await screen.findByText('TEST · Task #42')).toBeInTheDocument()
  expect(screen.getByText('TEST · Task #41')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /needs approval/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('option', { name: /needs approval/i })).not.toBeInTheDocument()
  expect(get).not.toHaveBeenCalledWith('/tasks', expect.anything())
})

it('searches and filters runs across the full history, including records after 100', async () => {
  const history = Array.from({ length: 101 }, (_, index) => ({
    ...runStatus(index === 100 ? 'Failed' : 'Success'), id: index + 1, taskId: 1001 + index,
    environmentName: index === 100 ? 'Cold storage' : 'Staging',
  }))
  openPage('runs', published, { history })
  const historyQueries = () => vi.mocked(get).mock.calls.filter(([url]) => url === '/runbooks/runs/list/9')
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
  fireEvent.change(screen.getByRole('combobox', { name: 'Environment' }), { target: { value: 'Cold storage' } })
  fireEvent.change(screen.getByRole('combobox', { name: 'Filter by task state' }), { target: { value: 'failed' } })
  expect(screen.getByText('Cold storage · Task #1101')).toBeInTheDocument()
  expect(screen.queryByText('Staging · Task #1001')).not.toBeInTheDocument()

  expect(historyQueries()).toEqual([request(1, 50), request(3, 50), request(1, 100), request(2, 100), request(1, 100)])
})
