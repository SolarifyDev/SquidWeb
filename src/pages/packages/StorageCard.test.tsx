import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import { StorageCard } from './StorageCard'

const getSummary = vi.fn()

vi.mock('pages/apis/builtInPackages', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/builtInPackages')>()),
  getBuiltInFeedSummary: () => getSummary(),
}))

const summary = { feedId: 7, packageCount: 135, versionCount: 1, totalSizeBytes: 3 * 1024 * 1024, storeId: 2, storeName: 'Local disk', storeLocation: '/var/squid/packages', storeWarnings: [] as string[] }

function renderCard(canManage = true) {
  return render(<MemoryRouter><StorageCard spaceSlug="Spaces-1" canManage={canManage} refreshKey={0} /></MemoryRouter>)
}

describe('storage card', () => {
  beforeEach(() => {
    getSummary.mockReset().mockResolvedValue(summary)
  })

  it('showsTheStore_ItsLocation_AndTheCounts', async () => {
    renderCard()

    expect(await screen.findByText('Local disk')).toBeInTheDocument()
    expect(screen.getByTestId('storage-location')).toHaveTextContent('/var/squid/packages')
    expect(screen.getByTestId('storage-card')).toHaveTextContent('135 packages, 1 version, 3.0 MB in total')
  })

  it('showsStoreWarnings_LikeTheSettingsPage', async () => {
    getSummary.mockResolvedValue({ ...summary, storeWarnings: ['This folder is inside the container and is lost on upgrade.'] })
    renderCard()

    expect(await screen.findByTestId('storage-warnings')).toHaveTextContent('lost on upgrade')
  })

  it('administrators_GetAManageStorageLink', async () => {
    renderCard()

    expect(await screen.findByRole('link', { name: 'Manage storage' })).toHaveAttribute('href', '/Spaces-1/settings/package-storage')
  })

  it('others_DoNot', async () => {
    renderCard(false)
    await screen.findByText('Local disk')

    expect(screen.queryByRole('link', { name: 'Manage storage' })).toBeNull()
  })

  it('anOlderServer_404_HidesTheCard', async () => {
    getSummary.mockRejectedValue(new ApiError('Not Found', 404, 200))
    const { container } = renderCard()

    await waitFor(() => expect(getSummary).toHaveBeenCalled())

    expect(container).toBeEmptyDOMElement()
  })

  it('aResponseWithoutCounts_HidesTheCard', async () => {
    getSummary.mockResolvedValue({ feedId: 7 })
    const { container } = renderCard()

    await waitFor(() => expect(getSummary).toHaveBeenCalled())

    expect(container).toBeEmptyDOMElement()
  })
})
