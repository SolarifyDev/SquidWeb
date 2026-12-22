import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { vi, type Mock } from 'vitest'
import Deployments from 'pages/project-detail/Deployments'
import { getProjects } from 'pages/apis/project'
import { getProjectProgression, type ProjectProgression, type ReleaseProgression } from 'pages/apis/projectProgression'
import { getReleaseLifecycleProgression } from 'pages/apis/release'

vi.mock('pages/apis/project', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/project')>()
  return { ...actual, getProjects: vi.fn() }
})

vi.mock('pages/apis/release', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/release')>()
  return { ...actual, getReleaseLifecycleProgression: vi.fn() }
})

vi.mock('pages/apis/projectProgression', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/projectProgression')>()
  return { ...actual, getProjectProgression: vi.fn() }
})

const mockGetProjects = getProjects as unknown as Mock
const mockGetProjectProgression = getProjectProgression as unknown as Mock
const mockGetReleaseLifecycleProgression = getReleaseLifecycleProgression as unknown as Mock

const DEFAULT_CHANNEL = { id: 1, name: 'Default' }
const HOTFIX_CHANNEL = { id: 2, name: 'Hotfix' }

function release(id: number, version: string, channel: { id: number; name: string }): ReleaseProgression {
  return {
    release: { id, version, createdDate: '2026-11-01T00:00:00Z', channelId: channel.id },
    channel,
    deployments: {},
    nextDeployments: [],
  }
}

function progression(channelReleaseCounts?: Record<number, number>): ProjectProgression {
  return {
    environments: [{ id: 10, name: 'Production' }],
    channelEnvironments: { 1: [10], 2: [10] },
    releases: [
      release(103, '1.0.3', DEFAULT_CHANNEL),
      release(102, '1.0.2', DEFAULT_CHANNEL),
      release(101, '1.0.1', DEFAULT_CHANNEL),
      release(201, '1.0.1-hotfix', HOTFIX_CHANNEL),
    ],
    channelReleaseCounts,
  }
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/Spaces-1/projects/web/deployments']}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName/deployments" element={<Deployments />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  mockGetProjects.mockReset()
  mockGetProjectProgression.mockReset()
  mockGetReleaseLifecycleProgression.mockReset()
  mockGetReleaseLifecycleProgression.mockRejectedValue(new Error('not mocked'))
  mockGetProjects.mockResolvedValue({ projects: [{ id: 7, name: 'web', slug: 'web' }] })
})

describe('Deployments dashboard release window', () => {
  it('shows "x of y" with a link to the releases list only for channels with hidden releases', async () => {
    mockGetProjectProgression.mockResolvedValue(progression({ 1: 4000, 2: 1 }))

    renderPage()

    expect(await screen.findByText('Showing 3 of 4,000 releases')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'View all releases' })).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'View all releases' })).toHaveAttribute('href', '/Spaces-1/projects/web/releases')
    expect(mockGetProjectProgression).toHaveBeenCalledWith(7)
  })

  it('shows no footer when the backend reports no totals', async () => {
    mockGetProjectProgression.mockResolvedValue(progression(undefined))

    renderPage()

    expect(await screen.findByText('1.0.3')).toBeInTheDocument()
    expect(screen.queryByText(/View all releases/)).not.toBeInTheDocument()
  })
})

describe('Deployments dashboard deployment emphasis', () => {
  function deployed(id: number, version: string, state: 'Success' | 'Failed', day: number, isCurrent: boolean) {
    return { deploymentId: id, state, releaseVersion: version, createdDate: `2026-11-${String(day).padStart(2, '0')}T09:00:00Z`, completedTime: null, hasWarningsOrErrors: false, isCurrent }
  }

  it('keeps the last successful deployment bright when the latest one to that environment failed', async () => {
    mockGetProjectProgression.mockResolvedValue({
      environments: [{ id: 10, name: 'Production' }],
      channelEnvironments: { 1: [10] },
      releases: [
        { ...release(103, '1.0.3', DEFAULT_CHANNEL), deployments: { 10: [deployed(3, '1.0.3', 'Failed', 5, true)] } },
        { ...release(102, '1.0.2', DEFAULT_CHANNEL), deployments: { 10: [deployed(2, '1.0.2', 'Success', 3, false)] } },
        { ...release(101, '1.0.1', DEFAULT_CHANNEL), deployments: { 10: [deployed(1, '1.0.1', 'Success', 1, false)] } },
      ],
    })

    renderPage()

    const cell = async (version: string) => (await screen.findByRole('link', { name: `View deployment for ${version} in Production` })).querySelector('[data-role]')

    expect((await cell('1.0.3'))?.getAttribute('data-role')).toBe('current')
    expect((await cell('1.0.2'))?.getAttribute('data-role')).toBe('previous')
    expect((await cell('1.0.2'))?.getAttribute('style')).toContain('opacity: 1')
    expect((await cell('1.0.1'))?.getAttribute('data-role')).toBe('history')
  })
})

describe('Deployments dashboard deploy buttons', () => {
  it('renders every Deploy… button together with the grid instead of popping them in afterwards', async () => {
    mockGetProjectProgression.mockResolvedValue({
      environments: [{ id: 10, name: 'Production' }],
      channelEnvironments: { 1: [10] },
      releases: [{ ...release(103, '1.0.3', DEFAULT_CHANNEL), nextDeployments: [10] }, { ...release(102, '1.0.2', DEFAULT_CHANNEL), nextDeployments: [10] }],
    })
    mockGetReleaseLifecycleProgression.mockImplementation(async (releaseId: number) => ({ releaseId, releaseVersion: '', lifecycleId: 1, lifecycleName: 'Default', phases: [{ sortOrder: 0, environments: [{ environmentId: 10, canDeploy: true }] }] }))

    renderPage()

    await screen.findByText('1.0.3')
    expect(screen.getAllByRole('link', { name: 'Deploy…' })).toHaveLength(2)
    expect(mockGetReleaseLifecycleProgression).toHaveBeenCalledTimes(2)
  })

  it('does not ask for each release when the server already says where each one can go', async () => {
    mockGetProjectProgression.mockResolvedValue({
      environments: [{ id: 10, name: 'Production' }],
      channelEnvironments: { 1: [10] },
      releases: [{ ...release(103, '1.0.3', DEFAULT_CHANNEL), nextDeployments: [10], deployableEnvironments: [] }, { ...release(102, '1.0.2', DEFAULT_CHANNEL), nextDeployments: [10], deployableEnvironments: [10] }],
    })

    renderPage()

    await screen.findByText('1.0.3')
    expect(screen.getAllByRole('link', { name: 'Deploy…' }).map((link) => link.getAttribute('href'))).toEqual([expect.stringContaining('1.0.2')])
    expect(mockGetReleaseLifecycleProgression).not.toHaveBeenCalled()
  })
})
