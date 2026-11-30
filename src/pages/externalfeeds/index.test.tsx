import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import ExternalFeeds from './index'

vi.mock('pages/apis/externalFeed', () => ({
  getExternalFeeds: () =>
    Promise.resolve({
      count: 2,
      externalFeeds: [
        { id: 1, feedType: 'BuiltIn', feedUri: '', username: '', name: 'Built-in feed', slug: 'built-in', packageAcquisitionLocationOptions: [], spaceId: 1 },
        { id: 2, feedType: 'Docker Container Registry', feedUri: 'https://index.docker.io', username: '', name: 'Docker Hub', slug: 'docker', packageAcquisitionLocationOptions: [], spaceId: 1 },
      ],
    }),
}))

describe('External feeds list', () => {
  it('builtInFeed_IsNotListed_ItHasItsOwnPackagesPage', async () => {
    render(<MemoryRouter><ExternalFeeds /></MemoryRouter>)

    expect(await screen.findByText('Docker Hub')).toBeInTheDocument()

    expect(screen.queryByText('Built-in feed')).toBeNull()
    expect(screen.queryByText('Squid packages')).toBeNull()
  })

  it('otherFeeds_KeepTheirMenu', async () => {
    render(<MemoryRouter><ExternalFeeds /></MemoryRouter>)

    const row = (await screen.findByText('Docker Hub')).closest('a') as HTMLElement

    expect(row.querySelector('.anticon-more')).not.toBeNull()
  })
})

describe('External feed editor', () => {
  it('edit_SaveStaysGreyUntilDirty_AndPasswordIsMasked', async () => {
    render(<MemoryRouter initialEntries={['/Spaces-1/external/feeds?feedId=2']}><ExternalFeeds /></MemoryRouter>)

    const save = await screen.findByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    expect(screen.getByText('Anonymous (default)')).toBeInTheDocument()
  })

  it('new_AsksForTheFeedTypeFirst', async () => {
    render(<MemoryRouter initialEntries={['/Spaces-1/external/feeds?new']}><ExternalFeeds /></MemoryRouter>)

    const docker = await screen.findByText('Docker Container Registry')
    expect(docker.closest('a')?.getAttribute('href')).toBe('/Spaces-1/external/feeds?new&type=Docker%20Container%20Registry')
  })
})
