import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ProjectDetail from './index'
import ProjectAccessPage from './ProjectAccessPage'

const mine = vi.fn()
const find = vi.fn()

vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: (...args: unknown[]) => mine(...args) }))
vi.mock('pages/project-access/ProjectAccess', () => ({ ProjectAccess: ({ projectName, decides, shared, onChanged }: { projectName: string; decides: string; shared?: { text: string } | null; onChanged: () => void }) => <><button type="button" onClick={onChanged}>Access of {projectName}, {decides}</button>{shared?.text}</> }))
vi.mock('pages/project-access/ShareProject', () => ({ ShareButton: ({ projectId, projectName, decides, onShared }: { projectId: number; projectName: string; decides: string; onShared: (change: { text: string }) => void }) => <button type="button" onClick={() => onShared({ text: 'Shared with Ben.' })}>Share {projectId} {projectName}, {decides}</button> }))
vi.mock('./AppPageLink', () => ({ AppPageLink: () => null }))
vi.mock('./ProjectContext', async (importActual) => ({ ...(await importActual<typeof import('./ProjectContext')>()), findProject: () => find() }))
vi.mock('pages/apis/projectGroup', () => ({ getProjectGroups: () => Promise.resolve({ count: 0, projectGroups: [] }) }))

const holding = (...permissions: string[]) => ({ projectId: 7, permissions: permissions.map((permission) => ({ permission, allEnvironments: true, environmentIds: [] })), asMember: [] })

const open = () => render(
  <MemoryRouter initialEntries={['/Spaces-3/projects/shop/access']}>
    <Routes><Route path="/:spaceId/projects/:projectName" element={<ProjectDetail />}><Route path="access" element={<ProjectAccessPage />} /></Route></Routes>
  </MemoryRouter>,
)

beforeEach(() => {
  vi.clearAllMocks()
  find.mockResolvedValue({ id: 7, name: 'Shop', slug: 'shop', projectGroupId: 1 })
})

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

  it('followsWhatTheyMayDo_AfterAChange', async () => {
    mine.mockResolvedValueOnce(holding('ProjectAccessEdit')).mockResolvedValue(holding('ProjectView'))
    open()
    fireEvent.click(await screen.findByText('Access of Shop, everywhere'))

    expect(await screen.findByText('You do not decide who gets into this project')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Access' })).toBeNull()
  })

  it('showsWhatWasShared_UntilTheListsTookItOver', async () => {
    mine.mockResolvedValue(holding('ProjectView', 'ProjectAccessEdit'))
    open()
    fireEvent.click(await screen.findByText('Share 7 Shop, everywhere'))

    expect(await screen.findByText('Shared with Ben.')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Access of Shop, everywhere'))
    expect(screen.queryByText('Shared with Ben.')).toBeNull()
  })

  it('saysSo_WhenThereIsNoSuchProject', async () => {
    find.mockResolvedValue(null)
    open()

    expect(await screen.findByText('This project could not be found')).toBeInTheDocument()
    expect(mine).not.toHaveBeenCalled()
  })
})
