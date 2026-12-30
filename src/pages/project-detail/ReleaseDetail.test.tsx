import { cleanup, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import type { ReleaseDto } from 'pages/apis/release'
import { ProjectContext } from './ProjectContext'
import ReleaseDetail from './ReleaseDetail'

const release: ReleaseDto = { id: 12, version: '1.2.3', channelId: 2, projectId: 3, spaceId: 4, assembled: '2026-01-01' }

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => false }) }))
vi.mock('./DeploymentHistory', () => ({ default: () => null }))
vi.mock('./releaseDetailData', () => ({
  useReleasePage: () => ({ loading: false, data: { release, environments: [], progression: null } }),
  useReleasePackages: () => ({ packages: [], noteRequests: [] }),
  usePackageNotes: () => ({ notesByKey: new Map(), loading: false }),
  useVariableSnapshot: () => ({ visible: false }),
}))

afterEach(cleanup)

it('hides the delete action even with ReleaseDelete permission', () => {
  const mine = { projectId: 3, permissions: [{ permission: 'ReleaseDelete', allEnvironments: true, environmentIds: [] }], asMember: [] }
  const router = createMemoryRouter([
    { path: '/:spaceId/projects/:projectName/releases/:version', element: <ReleaseDetail /> },
  ], { initialEntries: ['/4/projects/demo/releases/1.2.3?releaseId=12'] })
  render(
    <ProjectContext.Provider value={{ project: null, projectGroup: null, mine }}>
      <RouterProvider router={router} />
    </ProjectContext.Provider>,
  )

  expect(screen.getByRole('heading', { name: 'Release 1.2.3' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Actions for release 1.2.3' })).not.toBeInTheDocument()
})
