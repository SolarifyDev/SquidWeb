import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { deleteRelease, type ReleaseDto } from 'pages/apis/release'
import { ProjectContext } from './ProjectContext'
import ReleaseDetail from './ReleaseDetail'

const release: ReleaseDto = { id: 12, version: '1.2.3', channelId: 2, projectId: 3, spaceId: 4, assembled: '2026-01-01' }

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => false }) }))
vi.mock('pages/apis/release', () => ({ deleteRelease: vi.fn(), getRelease: vi.fn(async () => ({ ...release, deploymentCount: 0, canDelete: true, hasHiddenEnvironments: false })) }))
vi.mock('./DeploymentHistory', () => ({ default: () => null }))
vi.mock('./releaseDetailData', () => ({
  useReleasePage: () => ({ loading: false, data: { release, environments: [], progression: null } }),
  useReleasePackages: () => ({ packages: [], noteRequests: [] }),
  usePackageNotes: () => ({ notesByKey: new Map(), loading: false }),
  useVariableSnapshot: () => ({ visible: false }),
}))

afterEach(cleanup)

it('deletes the displayed release and replaces its detail route with the project releases list', async () => {
  vi.mocked(deleteRelease).mockResolvedValueOnce(undefined)
  const mine = { projectId: 3, permissions: [{ permission: 'ReleaseDelete', allEnvironments: true, environmentIds: [] }], asMember: [] }
  const router = createMemoryRouter([
    { path: '/:spaceId/projects/:projectName/releases/:version', element: <ReleaseDetail /> },
    { path: '/4/projects/demo/releases', element: <h1>Project releases</h1> },
  ], { initialEntries: ['/4/projects/demo/releases/1.2.3?releaseId=12'] })
  render(
    <ProjectContext.Provider value={{ project: null, projectGroup: null, mine }}>
      <RouterProvider router={router} />
    </ProjectContext.Provider>,
  )

  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Actions for release 1.2.3' })) })
  await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ })) })
  await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Delete$/ })) })

  expect(deleteRelease).toHaveBeenCalledWith({ releaseId: 12 })
  expect(await screen.findByRole('heading', { name: 'Project releases' })).toBeInTheDocument()
  expect(router.state.historyAction).toBe('REPLACE')
  expect(router.state.location.search).toBe('')
})
