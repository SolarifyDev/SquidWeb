import { afterEach, expect, it, vi } from 'vitest'
import { findProject } from 'pages/project-detail/ProjectContext'
import { fakeLocalStorage } from 'utils/fakeLocalStorage'
import { rememberHomeSide } from 'utils/homeSide'
import { prefetchProject, prefetchRoute } from 'routes'
import { pageLoaders, triggerPrefetch } from './prefetch'

vi.mock('pages/project-detail/ProjectContext', () => ({ findProject: vi.fn(async () => null) }))
vi.mock('./prefetch', async (importOriginal) => ({ ...(await importOriginal<typeof import('./prefetch')>()), triggerPrefetch: vi.fn() }))

const nameOf = (loader: unknown) => Object.entries(pageLoaders).find(([, value]) => value === loader)?.[0]

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  ['/Spaces-1/projects', ['Project']],
  ['/Spaces-1/projects?group=2#top', ['Project']],
  ['/Spaces-1/projects/import', ['ImportProjects']],
  ['/Spaces-1/projects/orders-api/deployments', ['ProjectDetail', 'Deployments']],
  ['/Spaces-1/projects/orders-api/deployments/7', ['ProjectDetail', 'ProjectTriggerRecord']],
  ['/Spaces-1/projects/orders-api/deployments/process/steps/3', ['ProjectDetail', 'Process']],
  ['/Spaces-1/projects/orders-api/operations/runbooks', ['ProjectDetail', 'RunbooksListPage']],
  ['/Spaces-1/projects/orders-api/operations/runbooks/5/process/steps/3', ['ProjectDetail', 'RunbookDetailLayout', 'RunbookProcessPage']],
  ['/Spaces-1/projects/orders-api/releases/1.0.0', ['ProjectDetail', 'ReleaseDetail']],
  ['/Spaces-1/projects/orders-api/releases/1.0.0/deployments/7', ['ProjectDetail', 'DeploymentDetail']],
  ['/Spaces-1/projects/orders-api/releases/by-id/42', ['ProjectDetail', 'ProjectTriggerRecord']],
  ['/Spaces-1/projects/orders-api/tasks', ['ProjectDetail', 'ProjectTasks']],
  ['/Spaces-1/projects/orders-api/tasks/8', ['ProjectDetail', 'ProjectTaskDetail']],
  ['/Spaces-1/projects/orders-api/triggers', ['ProjectDetail', 'ProjectTriggers']],
  ['/Spaces-1/projects/orders-api/triggers/31/edit', ['ProjectDetail', 'ProjectTriggers']],
  ['/Spaces-1/projects/orders-api/variables/preview', ['ProjectDetail', 'ProjectVariablePreview']],
  ['/Spaces-1/apps', ['Apps']],
  ['/Spaces-1/settings/teams', ['SettingsPage']],
  ['/tasks', ['Tasks']],
])('loads the code behind %s: %s', (path, pages) => {
  prefetchRoute(path)

  expect(vi.mocked(triggerPrefetch).mock.calls.map(([loader]) => nameOf(loader))).toEqual(pages)
})

it.each([
  ['/', ['Project']],
  ['/Spaces-1', ['Project']],
  ['/Spaces-1/projects/orders-api', ['ProjectDetail', 'ProjectDetail', 'Deployments']],
])('follows the redirect of %s', (path, pages) => {
  prefetchRoute(path)

  expect(vi.mocked(triggerPrefetch).mock.calls.map(([loader]) => nameOf(loader))).toEqual(pages)
})

it.each([
  ['deploy', ['Project']],
  ['apps', ['Apps']],
] as const)('loads the side of the space used last, %s, before the permissions are known', (side, pages) => {
  fakeLocalStorage()
  rememberHomeSide(7, side)
  prefetchRoute('/Spaces-7')

  expect(vi.mocked(triggerPrefetch).mock.calls.map(([loader]) => nameOf(loader))).toEqual(pages)
})

it.each([
  ['/Spaces-1/projects/orders-api', ['orders-api']],
  ['/Spaces-1/projects/orders-api/releases/1.0.0', ['orders-api']],
  ['/Spaces-1/projects/Orders%20API/variables', ['Orders API']],
  ['/Spaces-1/projects', []],
  ['/Spaces-1/projects/import', []],
  ['/Spaces-1/projects/project-groups/2', []],
])('looks up the project of %s: %j', (path, projects) => {
  prefetchProject(path)

  expect(vi.mocked(findProject).mock.calls).toEqual(projects.map((project) => [project]))
})
