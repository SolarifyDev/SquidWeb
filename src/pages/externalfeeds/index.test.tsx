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

    const row = (await screen.findByText('Docker Hub')).closest('[role="button"]') as HTMLElement

    expect(row.querySelector('.anticon-more')).not.toBeNull()
  })
})
