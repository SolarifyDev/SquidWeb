import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UnsavedChangesProvider, useUnsavedChangesGuard } from 'contexts/UnsavedChangesContext'
import { PUBLISH_PERMISSIONS } from 'pages/apps/appsModel'
import App from './App'

const getMyPermissions = vi.fn()
const getProjects = vi.fn()
const findApp = vi.fn()

vi.mock('pages/apis/permission', () => ({ getMyPermissions: () => getMyPermissions() }))
vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: async (projectId: number) => ({ projectId, permissions: [], asMember: [] }) }))
vi.mock('pages/apis/space', () => ({ getSpaces: async () => [{ id: 1, name: 'Default', slug: 'default' }, { id: 2, name: 'Second', slug: 'second' }] }))
vi.mock('pages/apis/project', async (importActual) => ({ ...(await importActual<object>()), getProjects: (...args: unknown[]) => getProjects(...args) }))
vi.mock('pages/apis/projectGroup', async (importActual) => ({ ...(await importActual<object>()), getProjectGroups: async () => ({ projectGroups: [] }) }))
vi.mock('pages/apis/apps', () => ({ findApp: (...args: unknown[]) => findApp(...args) }))
vi.mock('routes/prefetch', async (importActual) => ({ ...(await importActual<object>()), prefetchRoute: () => {}, prefetchDeployWorkspaceRoutes: () => () => {}, prefetchProjectSiblingRoutes: () => () => {} }))
vi.mock('./assistant/AssistantPanel', () => ({ default: () => null }))
vi.mock('./ProjectSearchPalette', () => ({ default: () => null }))
vi.mock('pages/apps', () => ({ default: () => null }))
vi.mock('pages/project', () => ({ default: () => null }))
vi.mock('pages/project-detail/Deployments', () => ({ default: () => null }))
vi.mock('../contexts/ThemeContext', () => ({ useTheme: () => ({ preference: 'light', setPreference: () => {} }) }))

const APPS_ONLY = [...PUBLISH_PERMISSIONS, 'ProjectView', 'DeploymentView', 'TaskView', 'SpaceView']
const VIEWER = ['ProjectView', 'ProcessView', 'ReleaseView', 'DeploymentView', 'EnvironmentView', 'VariableView', 'TaskView', 'LifecycleView', 'ChannelView', 'MachineView', 'FeedView']

// The server's built-in roles (BuiltInRoleSeeder), and what each saw before Apps existed.
const BEFORE = ['Deploy', 'Tasks', 'Settings']
const ROLES: Array<[string, string[], string[]]> = [
  ['System Administrator', ['AdministerSystem', 'SpaceView', 'UserView', 'TeamView', 'TaskView', 'TaskCreate', 'TaskCancel'], ['Apps', ...BEFORE]],
  ['Space Owner', [...APPS_ONLY, ...VIEWER, 'ProjectEdit', 'EnvironmentEdit', 'MachineCreate', 'AccountView', 'TeamView'], ['Apps', ...BEFORE]],
  ['Project Deployer', [...VIEWER, 'DeploymentCreate', 'AccountView', 'TaskCreate', 'TaskCancel', 'InterruptionView', 'InterruptionSubmit'], ['Apps', ...BEFORE]],
  ['Project Contributor', [...VIEWER, 'ProjectEdit', 'ProcessEdit', 'VariableEdit', 'ReleaseCreate', 'ChannelCreate', 'ChannelEdit', 'ChannelDelete'], ['Apps', ...BEFORE]],
  ['Project Viewer', VIEWER, ['Apps', ...BEFORE]],
  ['Environment Manager', ['EnvironmentView', 'EnvironmentCreate', 'EnvironmentEdit', 'EnvironmentDelete', 'MachineView', 'MachineCreate', 'MachineEdit', 'MachineDelete', 'AccountView', 'AccountCreate', 'AccountEdit', 'AccountDelete', 'TaskView', 'TaskCreate', 'TaskCancel'], BEFORE],
  ['System Service Account', ['MachineView', 'MachineCreate', 'MachineEdit'], BEFORE],
  ['Agent Publisher', ['FeedView', 'FeedEdit', 'ProjectView', 'ProjectCreate', 'ProcessView', 'ProcessEdit', 'VariableView', 'ReleaseView', 'ReleaseCreate', 'ReleaseEdit', 'DeploymentView', 'DeploymentCreate', 'EnvironmentView', 'MachineView', 'LifecycleView', 'TaskView'], ['Apps', ...BEFORE]],
]

const ONE_PROJECT = { count: 1, projects: [{ id: 7, spaceId: 1, name: 'Shop', slug: 'shop', projectGroupId: 1 }] }

function Where() {
  return <output aria-label="address">{useLocation().pathname}</output>
}

function open(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <><App /><Where /></> }], { initialEntries: [path] })
  return render(<RouterProvider router={router} />)
}

const arrivesAt = (path: string) => waitFor(() => expect(screen.getByLabelText('address').textContent).toBe(path))
const rail = () => within(screen.getByLabelText('Primary navigation')).getAllByRole('link').map((link) => link.getAttribute('aria-label') ?? link.textContent)

// The rail shows everything until the permissions are in, so a test has to look after that.
const permissionsAreIn = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

// The test environment has no storage of its own.
function memoryStorage() {
  const items = new Map<string, string>()

  return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value) }, removeItem: (key: string) => { items.delete(key) } }
}

beforeEach(() => {
  Object.defineProperty(window, 'localStorage', { value: memoryStorage(), configurable: true })
  localStorage.setItem('AUTH_TOKEN', 'test')
  localStorage.setItem('AUTH_USER', JSON.stringify({ id: 4, userName: 'mia', displayName: 'Mia' }))
  vi.clearAllMocks()
  getMyPermissions.mockResolvedValue({ userId: 4, permissions: VIEWER })
  getProjects.mockResolvedValue(ONE_PROJECT)
  findApp.mockResolvedValue(null)
})

describe('home', () => {
  it.each([
    ['a new install', 0, '/Spaces-1/apps'],
    ['an install with projects', 1, '/Spaces-1/projects'],
  ])('%s_OpensWhatFitsIt', async (_, count, path) => {
    getProjects.mockResolvedValue({ count, projects: [] })
    open('/')

    await arrivesAt(path)
  })

  it.each([
    ['apps', '/Spaces-1/apps', 1],
    ['projects', '/Spaces-1/projects', 0],
  ])('theSideUsedLast_%s_WinsOverWhatTheSpaceHolds', async (side, path, count) => {
    getProjects.mockResolvedValue({ count, projects: [] })
    const first = open(`/Spaces-1/${side}`)
    await screen.findByLabelText('address')
    first.unmount()
    open('/')

    await arrivesAt(path)
  })

  it('anotherPersonOnThisBrowser_StartsAfresh', async () => {
    open('/Spaces-1/apps').unmount()
    localStorage.setItem('AUTH_USER', JSON.stringify({ id: 5, userName: 'noa', displayName: 'Noa' }))
    open('/')

    await arrivesAt('/Spaces-1/projects')
  })

  it.each(['/Spaces-1/projects', '/Spaces-2/projects/shop/deployments'])('anExplicitLink_%s_WinsOverTheSideUsedLast', async (link) => {
    open('/Spaces-1/apps').unmount()
    open('/Spaces-2/apps').unmount()
    open(link)
    await waitFor(() => expect(rail()).toEqual(['Apps', ...BEFORE]))

    expect(screen.getByLabelText('address').textContent).toBe(link)
  })

  it('switchingToASpaceWithoutProjects_OpensItsApps', async () => {
    getProjects.mockImplementation(async (query: { spaceId?: number }) => (query.spaceId === 2 ? { count: 0, projects: [] } : ONE_PROJECT))
    open('/Spaces-1/projects')
    fireEvent.click(screen.getByRole('button', { name: 'Space switcher' }))
    fireEvent.click(await screen.findByText('Second'))

    await arrivesAt('/Spaces-2/apps')
  })

  it('waits for unsaved changes to be discarded before opening the next space’s home', async () => {
    function DirtyPage() {
      useUnsavedChangesGuard(true)
      return <App />
    }

    getProjects.mockResolvedValue({ count: 0, projects: [] })
    const router = createMemoryRouter([{
      path: '*',
      element: <UnsavedChangesProvider><DirtyPage /><Where /></UnsavedChangesProvider>,
    }], { initialEntries: ['/Spaces-1/projects'] })
    render(<RouterProvider router={router} />)

    fireEvent.click(screen.getByRole('button', { name: 'Space switcher' }))
    fireEvent.click(await screen.findByText('Second'))
    const discard = await screen.findByRole('button', { name: 'Leave and Discard' })
    expect(screen.getByLabelText('address').textContent).toBe('/Spaces-1/projects')
    fireEvent.click(discard)
    await arrivesAt('/Spaces-2/apps')
  })

  it.each([
    ['their permissions cannot be read', () => getMyPermissions.mockRejectedValue(new Error('down'))],
    ['they may not see apps', () => getMyPermissions.mockResolvedValue({ permissions: ['MachineView'] })],
    ['the projects cannot be read', () => getProjects.mockRejectedValue(new Error('down'))],
  ])('when_%s_TodaysHomeStays', async (_, arrange) => {
    getProjects.mockResolvedValue({ count: 0, projects: [] })
    arrange()
    open('/')

    await arrivesAt('/Spaces-1/projects')
  })

  it('someoneWhoOnlyPublishesApps_OpensApps', async () => {
    getMyPermissions.mockResolvedValue({ permissions: APPS_ONLY })
    open('/')

    await arrivesAt('/Spaces-1/apps')
  })
})

describe('rail', () => {
  it.each(ROLES)('%s_KeepsEveryEntryItHad', async (_, permissions, entries) => {
    getMyPermissions.mockResolvedValue({ permissions })
    open('/Spaces-1/projects')

    await permissionsAreIn()

    expect(rail()).toEqual(entries)
  })

  it('someoneWhoOnlyPublishesApps_SeesOnlyApps', async () => {
    getMyPermissions.mockResolvedValue({ permissions: APPS_ONLY })
    open('/Spaces-1/apps')

    await waitFor(() => expect(rail()).toEqual(['Apps']))
  })

  it.each(['ProcessView', 'EnvironmentView', 'MachineCreate', 'TaskCancel', 'TeamView'])('onePermissionMore_%s_BringsEveryEntryBack', async (extra) => {
    getMyPermissions.mockResolvedValue({ permissions: [...APPS_ONLY, extra] })
    open('/Spaces-1/apps')
    await permissionsAreIn()

    expect(rail()).toEqual(['Apps', ...BEFORE])
  })
})

describe('project page', () => {
  it('aProjectThatIsAnApp_LinksToItsPageUnderApps', async () => {
    findApp.mockResolvedValue({ projectId: 7 })
    open('/Spaces-1/projects/shop/deployments')

    expect(await screen.findByRole('link', { name: 'View in Apps' })).toHaveAttribute('href', '/Spaces-1/apps/7')
  })

  it('aProjectThatIsNoApp_HasNoLink', async () => {
    open('/Spaces-1/projects/shop/deployments')
    await waitFor(() => expect(findApp).toHaveBeenCalledWith(7))

    expect(screen.queryByRole('link', { name: 'View in Apps' })).toBeNull()
  })

  it('someoneWhoMayNotOpenApps_HasNoLink_AndNothingIsAsked', async () => {
    findApp.mockResolvedValue({ projectId: 7 })
    getMyPermissions.mockResolvedValue({ permissions: VIEWER.filter((permission) => permission !== 'MachineView') })
    open('/Spaces-1/projects/shop/deployments')
    await waitFor(() => expect(rail()).toEqual(BEFORE))
    await screen.findByRole('heading', { name: 'Shop' })

    expect(findApp).not.toHaveBeenCalled()
    expect(screen.queryByRole('link', { name: 'View in Apps' })).toBeNull()
  })
})
