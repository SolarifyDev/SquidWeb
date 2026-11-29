import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { get } from 'utils/request'
import ReleaseDetail from './ReleaseDetail'

vi.mock('utils/request', () => ({ get: vi.fn() }))

it('opens a release from an ID-only trigger history link', async () => {
  vi.mocked(get).mockImplementation(async (path) => {
    if (path === '/projects/list') {
      return { projects: [{ id: 1, spaceId: 1, slug: 'app', name: 'App', deploymentProcessId: 2 }] }
    }
    if (path === '/releases/21') {
      return { id: 21, projectId: 1, spaceId: 1, version: '1.0.0', channelId: 3 }
    }
    if (path === '/channels/list') return { channels: [] }
    return {}
  })

  render(
    <MemoryRouter initialEntries={['/Spaces-1/projects/app/releases/by-id/21']}>
      <Routes>
        <Route path="/:spaceId/projects/:projectName/releases/by-id/:releaseId" element={<ReleaseDetail />} />
      </Routes>
    </MemoryRouter>,
  )

  expect(await screen.findByRole('heading', { name: 'Release 1.0.0' })).toBeInTheDocument()
  expect(get).toHaveBeenCalledWith('/releases/21')
})
