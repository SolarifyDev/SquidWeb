import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProjectDetail from './index'
import ProjectAccessPage from './ProjectAccessPage'

const mine = vi.fn()

vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: (...args: unknown[]) => mine(...args) }))
vi.mock('pages/project-access/ProjectAccess', () => ({ ProjectAccess: ({ projectName, decides }: { projectName: string; decides: string }) => <div>Access of {projectName}, {decides}</div> }))
vi.mock('./AppPageLink', () => ({ AppPageLink: () => null }))
vi.mock('./ProjectContext', async (importActual) => ({ ...(await importActual<typeof import('./ProjectContext')>()), findProject: () => Promise.resolve({ id: 7, name: 'Shop', slug: 'shop', projectGroupId: 1 }) }))
vi.mock('pages/apis/projectGroup', () => ({ getProjectGroups: () => Promise.resolve({ count: 0, projectGroups: [] }) }))

const holding = (...permissions: string[]) => ({ projectId: 7, permissions: permissions.map((permission) => ({ permission, allEnvironments: true, environmentIds: [] })), asMember: [] })

const open = () => render(
  <MemoryRouter initialEntries={['/Spaces-3/projects/shop/access']}>
    <Routes><Route path="/:spaceId/projects/:projectName" element={<ProjectDetail />}><Route path="access" element={<ProjectAccessPage />} /></Route></Routes>
  </MemoryRouter>,
)

beforeEach(() => { vi.clearAllMocks() })

describe('Access of a project', () => {
  it('isInTheNavigation_OfWhoeverDecides', async () => {
    mine.mockResolvedValue(holding('ProjectView', 'ProjectAccessEdit'))
    open()

    expect(await screen.findByText('Access of Shop, everywhere')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Access' })).toHaveAttribute('href', '/Spaces-3/projects/shop/access')
  })

  it('isNotThere_ForAnybodyElse_AlsoByItsAddress', async () => {
    mine.mockResolvedValue(holding('ProjectView', 'ProjectEdit'))
    open()

    expect(await screen.findByText('You do not decide who gets into this project')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Project Settings' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Access' })).toBeNull()
  })
})
