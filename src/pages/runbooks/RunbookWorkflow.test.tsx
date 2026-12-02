import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunbookDto, RunbookRunDto, RunbookRunStatusDto } from 'pages/apis/runbook'
import { getDeploymentSteps } from 'pages/apis/deploymentProcess'
import { axiosInstance, get, post } from 'utils/request'
import RunbookDetailLayout from './RunbookDetailLayout'
import { RunbookRunDetailPage } from './RunbookHistoryPages'
import RunbookRunsPage from './RunbookRunsPage'
import RunbookOverviewPage from './RunbookOverviewPage'
import RunbookSettingsPage from './RunbookSettingsPage'
import { RunbookPublishPage, RunbookRunPage } from './RunbookWorkflowPage'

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
const published: RunbookDto = {
  ...runbook,
  publishedSnapshotId: 11,
  publishedSnapshot: { id: 11, runbookId: 9, version: 4, publishedAt: '', publishedBy: 1 },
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

function openPage(path: string, detail: RunbookDto = runbook, {
  environments = [{ id: 1, name: 'Development' }, { id: 2, name: 'Staging' }],
  readTask = () => task('Pending'),
  readRun = () => runStatus('Pending'),
  readLogs = (_after?: number) => logPage(),
  history = [] as RunbookRunStatusDto[],
} = {}) {
  vi.mocked(get).mockImplementation(async (url, config) => {
    if (url === '/runbooks/detail/9') return detail
    if (url === '/runbooks/eligible-environments/9') return { environments }
    if (url === '/environments/list') return { count: environments.length, environments }
    if (url === '/runbooks/runs/list/9') return { count: history.length, runs: history }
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
          <Route path="publish" element={<RunbookPublishPage />} />
          <Route path="run" element={<RunbookRunPage />} />
          <Route path="runs" element={<RunbookRunsPage />} />
          <Route path="runs/preview/:previewId" element={<RunbookRunDetailPage />} />
          <Route path="runs/by-id/:runId" element={<RunbookRunDetailPage />} />
          <Route path="runs/:taskId" element={<RunbookRunDetailPage />} />
          <Route path="settings" element={<RunbookSettingsPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  hasPermission.mockReset()
  hasPermission.mockReturnValue(true)
})

describe('Runbook UI preview routes', () => {
  it('keeps preview publication separate from an executable version', async () => {
    openPage('process')
    fireEvent.click(await screen.findByRole('link', { name: 'Preview publication' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Snapshot name' }), { target: { value: 'Backup v1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(await screen.findByText('Preview snapshot')).toBeInTheDocument()

    expect(screen.queryByRole('link', { name: 'Run Now' })).not.toBeInTheDocument()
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
    expect(get).toHaveBeenCalledWith('/environments/list', {
      params: { pageIndex: 1, pageSize: 1000, spaceId: 1 },
    })
    await waitFor(() => expect(send).toHaveBeenCalledWith('/runbooks/update', expect.objectContaining({
      Runbook: expect.objectContaining({ AllowedEnvironmentIds: [2] }),
    }), undefined))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled())
  })

  it('saves the preview failure mode locally without updating the Runbook', async () => {
    const send = vi.spyOn(axiosInstance, 'post')
    openPage('settings')
    fireEvent.click(await screen.findByRole('button', { name: /^Default Failure Mode/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Use guided failure mode' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled())
    fireEvent.click(screen.getByRole('link', { name: 'Process' }))
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Default Failure Mode/ }))
    expect(screen.getByRole('radio', { name: 'Use guided failure mode' })).toBeChecked()
    expect(send).not.toHaveBeenCalled()
  })
})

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

  it('retries the same submission with the same idempotency key', async () => {
    const send = vi.spyOn(axiosInstance, 'post')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({ data: { code: 202, data: accepted }, status: 202 })
    openPage('run', published)
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Environment' }))
    fireEvent.click(await screen.findByText('Staging'))
    const submit = screen.getByRole('button', { name: 'Run Now' })
    fireEvent.click(submit)
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
    await screen.findByRole('heading', { name: 'Run Backup database' })
  })

  it('requests cancellation by Runbook run ID and renders the server state', async () => {
    const readRun = vi.fn().mockReturnValueOnce(runStatus('Executing')).mockReturnValue(runStatus('Cancelled'))
    const send = vi.spyOn(axiosInstance, 'post').mockResolvedValue({ data: { code: 200 }, status: 200 })
    openPage('runs/by-id/21', published, { readRun })
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }))
    const confirmation = await screen.findByText('Cancel this Runbook run?')
    fireEvent.click(confirmation.closest('.ant-popconfirm-inner-content')!.querySelector('button:last-child')!)
    await waitFor(() => expect(send).toHaveBeenCalledWith('/v2/runbooks/runs/21/cancellation', {}, { params: { spaceId: 1 } }))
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
  expect(get).not.toHaveBeenCalledWith('/tasks', expect.anything())
})
