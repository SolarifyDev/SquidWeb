import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { InternalAxiosRequestConfig } from 'axios'
import { Link, MemoryRouter, Outlet, Route, Routes, useParams } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { SpaceContext } from 'contexts/SpaceContext'
import { copyRunbook, createRunbook, deleteRunbook, updateRunbook } from 'pages/apis/runbook'
import ProjectDetail from 'pages/project-detail'
import Projects from 'pages/project'
import { axiosInstance } from 'utils/request'
import RunbookDetailLayout from './RunbookDetailLayout'
import RunbooksListPage from './RunbooksListPage'
import { clearProjectLookupCache, resolveProjectByRouteName } from './shared'

vi.mock('contexts/PermissionContext', () => ({
  usePermissions: () => ({ hasPermission: () => true, loading: false }),
}))
vi.mock('./useRunbookProcessState', () => ({ useRunbookProcessState: () => ({}) }))

const defaultAdapter = axiosInstance.defaults.adapter
const runbooksPath = (space: number) => `/Spaces-${space}/projects/checkout/operations/runbooks`
const runbookPath = (space: number) => `${runbooksPath(space)}/9`
const project = (spaceId: number) => ({ id: 100 + spaceId, spaceId, name: 'Checkout', slug: 'checkout', projectGroupId: 5 })
const scopedRunbook = (spaceId: number) => ({
  id: 9, projectId: project(spaceId).id, spaceId, name: `Space ${spaceId} Runbook`, tags: [],
})

function SpaceRoute() {
  const { spaceId } = useParams()
  const id = Number(spaceId?.split('-')[1])
  return (
    <SpaceContext.Provider value={{ space: { id, slug: spaceId!, name: `Space ${id}` } }}>
      <Link to={runbookPath(1)}>Switch to Space 1</Link>
      <Link to={runbookPath(2)}>Switch to Space 2</Link>
      <Link to={runbooksPath(2)}>Runbooks in Space 2</Link>
      <Link to="/Spaces-2/projects">Projects in Space 2</Link>
      <Outlet />
    </SpaceContext.Provider>
  )
}

function response(config: InternalAxiosRequestConfig, data: unknown) {
  return { data: { code: 200, data }, status: 200, statusText: 'OK', headers: {}, config }
}

afterEach(() => {
  cleanup()
  clearProjectLookupCache()
  axiosInstance.defaults.adapter = defaultAdapter
  window.location.hash = ''
  window.localStorage.removeItem('CURRENT_SPACE_ID')
})

it('opens the Runbooks list from its own project navigation section between Settings and Project Variables', async () => {
  axiosInstance.defaults.adapter = async (config) => {
    if (config.url === '/v2/projects') return response(config, { totalCount: 1, items: [project(2)] })
    if (config.url === '/v2/project-groups') return response(config, { totalCount: 0, items: [] })
    if (config.url === '/v2/projects/102/my-permissions') return response(config, { projectId: 102, permissions: [], asMember: [] })
    if (config.url === '/v2/runbooks') return response(config, { totalCount: 1, items: [scopedRunbook(2)] })
    throw new Error(`Unexpected request: ${config.url}`)
  }

  render(
    <MemoryRouter initialEntries={['/Spaces-2/projects/checkout/deployments/settings']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName" element={<SpaceRoute />}>
          <Route element={<ProjectDetail />}>
            <Route path="deployments/settings" element={<p>Deployment Settings</p>} />
            <Route path="operations/runbooks" element={<RunbooksListPage />} />
          </Route>
        </Route>
      </Routes>
    </MemoryRouter>,
  )

  const navigation = within(screen.getByRole('navigation', { name: 'Project navigation' }))
  const runbooks = navigation.getByRole('link', { name: 'Runbooks' })
  const links = navigation.getAllByRole('link')
  const index = links.indexOf(runbooks)
  expect(links.slice(index - 1, index + 2).map((link) => link.textContent)).toEqual(['Settings', 'Runbooks', 'Project Variables'])
  expect(runbooks.parentElement?.previousElementSibling).toHaveAttribute('role', 'separator')
  expect(runbooks.parentElement?.nextElementSibling).toHaveAttribute('role', 'separator')
  expect(runbooks).toHaveAttribute('href', runbooksPath(2))

  fireEvent.click(runbooks)
  expect(await screen.findByRole('link', { name: 'Space 2 Runbook' })).toHaveAttribute('href', runbookPath(2))
  expect(runbooks).toHaveAttribute('aria-current', 'page')
})

it('finds the exact project on subsequent keyword results within the requested Space', async () => {
  const target = project(2)
  const similar = Array.from({ length: 100 }, (_, index) => ({
    ...target, id: 200 + index, slug: `checkout-${index}`, name: `Checkout ${index}`,
  }))
  const firstPage = [...similar, ...Array.from({ length: 400 }, (_, index) => ({
    ...target, id: 400 + index, slug: `project-${index}`, name: `Project ${index}`,
  }))]
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    expect(config.params.spaceId).toBe(2)
    expect(config.url).toBe('/v2/projects')
    if (!config.params.keyword) return response(config, { totalCount: 501, items: firstPage })
    return response(config, { totalCount: 101, items: config.params.skip === 0 ? similar : [target] })
  })
  axiosInstance.defaults.adapter = send

  await expect(resolveProjectByRouteName('checkout', 2)).resolves.toEqual(target)
  expect(send.mock.calls.map(([config]) => config.params)).toEqual([
    { skip: 0, take: 500, spaceId: 2 },
    { skip: 0, take: 100, spaceId: 2, keyword: 'checkout' },
    { skip: 100, take: 100, spaceId: 2, keyword: 'checkout' },
  ])
})

it('isolates same-name project lookups and Runbook details across Space switches', async () => {
  let finishOldDetail!: () => void
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    const spaceId = config.params.spaceId
    if (config.url === '/v2/projects') {
      // Even an overbroad response cannot make the two same-name projects interchangeable.
      return response(config, { totalCount: 2, items: [project(1), project(2)] })
    }
    if (config.url === '/v2/project-groups') {
      return response(config, { totalCount: 1, items: [{ id: 5, spaceId, name: `Group ${spaceId}` }] })
    }
    if (config.url === `/v2/projects/${project(spaceId).id}/my-permissions`) {
      return response(config, { projectId: project(spaceId).id, permissions: [], asMember: [] })
    }
    if (config.url === '/v2/runbooks/9') {
      if (spaceId === 1 && !finishOldDetail) {
        await new Promise<void>((resolve) => { finishOldDetail = resolve })
      }
      return response(config, scopedRunbook(spaceId))
    }
    throw new Error(`Unexpected request: ${config.url}`)
  })
  axiosInstance.defaults.adapter = send
  window.location.hash = '#/Spaces-1/projects/checkout'
  render(
    <MemoryRouter initialEntries={[runbookPath(1)]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName" element={<SpaceRoute />}>
          <Route element={<ProjectDetail />}>
            <Route path="operations/runbooks/:runbookId" element={<RunbookDetailLayout />}>
              <Route index element={<p>Runbook overview</p>} />
            </Route>
          </Route>
        </Route>
      </Routes>
    </MemoryRouter>,
  )

  await waitFor(() => expect(finishOldDetail).toBeTypeOf('function'))
  expect(screen.queryByText('Runbook Triggers')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('link', { name: 'Switch to Space 2' }))
  expect(await screen.findByRole('heading', { name: 'Space 2 Runbook' })).toBeInTheDocument()
  await waitFor(() => expect(screen.getByText('Group 2')).toBeInTheDocument())
  await act(async () => finishOldDetail())
  expect(screen.queryByText('Space 1 Runbook')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('link', { name: 'Switch to Space 1' }))
  expect(await screen.findByRole('heading', { name: 'Space 1 Runbook' })).toBeInTheDocument()
  expect(screen.queryByText('Space 2 Runbook')).not.toBeInTheDocument()

  const sent = send.mock.calls.map(([config]) => config)
  expect(sent.filter(({ url }) => url === '/v2/projects').map(({ params }) => params.spaceId)).toEqual([1, 1, 2, 2, 1])
  expect(sent.filter(({ url }) => url?.endsWith('/my-permissions')).map(({ url, params }) => [url, params.spaceId])).toEqual([
    ['/v2/projects/101/my-permissions', 1], ['/v2/projects/102/my-permissions', 2], ['/v2/projects/101/my-permissions', 1],
  ])
  const details = sent.filter(({ url }) => url === '/v2/runbooks/9')
  expect(details.map(({ params }) => params)).toEqual([
    { projectId: 101, spaceId: 1 }, { projectId: 102, spaceId: 2 }, { projectId: 101, spaceId: 1 },
  ])
  for (const config of sent) expect(config.headers.get('X-Space-Id')).toBe(String(config.params.spaceId))
})

it('keeps late project summaries from the previous Space off the project list', async () => {
  let finishOldList!: () => void
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    const spaceId = config.params.spaceId
    expect(config.url).toBe('/v2/project-summaries')
    if (spaceId === 1) await new Promise<void>((resolve) => { finishOldList = resolve })
    return response(config, {
      groups: [{ id: 5, name: `Summary Group ${spaceId}`, projects: [project(spaceId)], environmentIds: [] }],
      environments: [], items: [],
    })
  })
  axiosInstance.defaults.adapter = send
  window.location.hash = '#/Spaces-1/projects'
  render(
    <MemoryRouter initialEntries={['/Spaces-1/projects']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/:spaceId/projects" element={<SpaceRoute />}>
          <Route index element={<Projects />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )

  await waitFor(() => expect(finishOldList).toBeTypeOf('function'))
  fireEvent.click(screen.getByRole('link', { name: 'Projects in Space 2' }))
  expect(await screen.findByText('Summary Group 2')).toBeInTheDocument()
  await act(async () => finishOldList())
  expect(screen.queryByText('Summary Group 1')).not.toBeInTheDocument()
  const sent = send.mock.calls.map(([config]) => config)
  expect(sent.map(({ params }) => params.spaceId)).toEqual([1, 2])
  for (const config of sent) expect(config.headers.get('X-Space-Id')).toBe(String(config.params.spaceId))
})

it.each(['success', 'error'])('ignores an old Runbook list request that finishes with %s after switching Spaces', async (outcome) => {
  let finishOldList!: () => void
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => {
    const { spaceId } = config.params
    if (config.url === '/v2/projects') return response(config, { totalCount: 2, items: [project(1), project(2)] })
    expect(config.url).toBe('/v2/runbooks')
    if (spaceId === 1) {
      await new Promise<void>((resolve, reject) => {
        finishOldList = () => outcome === 'success' ? resolve() : reject(new Error('Previous Space could not be loaded'))
      })
    }
    return response(config, { totalCount: 1, items: [scopedRunbook(spaceId)] })
  })
  axiosInstance.defaults.adapter = send
  window.location.hash = '#/Spaces-1/projects/checkout'
  render(
    <MemoryRouter initialEntries={[runbooksPath(1)]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName" element={<SpaceRoute />}>
          <Route path="operations/runbooks" element={<RunbooksListPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )

  await waitFor(() => expect(finishOldList).toBeTypeOf('function'))
  fireEvent.click(screen.getByRole('link', { name: 'Runbooks in Space 2' }))
  expect(await screen.findByRole('link', { name: 'Space 2 Runbook' })).toHaveAttribute('href', runbookPath(2))
  await act(async () => finishOldList())
  expect(screen.getByRole('link', { name: 'Space 2 Runbook' })).toHaveAttribute('href', runbookPath(2))
  expect(screen.queryByRole('link', { name: 'Space 1 Runbook' })).not.toBeInTheDocument()
  expect(screen.queryByText('Failed to load Runbooks.')).not.toBeInTheDocument()
  const lists = send.mock.calls.map(([config]) => config).filter(({ url }) => url === '/v2/runbooks')
  expect(lists.map(({ params, headers }) => [params.projectId, params.spaceId, headers.get('X-Space-Id')])).toEqual([
    [101, 1, '1'], [102, 2, '2'],
  ])
})

it('sends one explicit Space ID on Runbook writes even when the current route points elsewhere', async () => {
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => response(config, {}))
  axiosInstance.defaults.adapter = send
  window.location.hash = '#/Spaces-1/projects/checkout'
  const context = { projectId: 102, spaceId: 2 }
  await createRunbook({ ...context, name: 'Backup', tags: ['Ops', ' ops ', 'Daily'] })
  await updateRunbook({ ...context, id: 9, name: 'Backup' })
  await copyRunbook({ ...context, sourceRunbookId: 9 })
  await deleteRunbook({ ...context, id: 9 })

  expect(send.mock.calls.map(([config]) => `${String(config.method).toUpperCase()} ${config.url}`)).toEqual([
    'POST /v2/runbooks', 'PUT /v2/runbooks/9', 'POST /v2/runbooks/9/copies', 'DELETE /v2/runbooks/9',
  ])
  for (const [config] of send.mock.calls.slice(0, 3)) {
    const body = JSON.parse(config.data)
    expect(Object.keys(body).filter((name) => name.toLowerCase() === 'spaceid')).toEqual(['spaceId'])
    expect(body.spaceId).toBe(2)
    expect(config.headers.get('X-Space-Id')).toBe('2')
  }
  const deleteConfig = send.mock.calls[3][0]
  expect(deleteConfig.params).toEqual({ projectId: 102, spaceId: 2 })
  expect(deleteConfig.headers.get('X-Space-Id')).toBe('2')
  expect(JSON.parse(send.mock.calls[0][0].data).runbook).toMatchObject({
    spaceId: 2,
    projectId: 102,
    name: 'Backup',
    tags: ['Ops', 'Daily'],
  })
})
