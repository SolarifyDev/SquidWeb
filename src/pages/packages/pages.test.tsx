import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import SquidPackages, { describePage } from './index'

let permissions: string[] = []
const listPackages = vi.fn()
const getRetention = vi.fn()
const getSummary = vi.fn()
const push = vi.fn()

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: (p: string) => permissions.includes(p) }) }))
vi.mock('pages/apis/builtInPackages', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/builtInPackages')>()),
  listBuiltInPackages: (...args: unknown[]) => listPackages(...args),
  getPackageRetention: () => getRetention(),
  getBuiltInFeedSummary: () => getSummary(),
  pushBuiltInPackage: (...args: unknown[]) => push(...args),
  getPackageVersionRule: () => Promise.resolve({ feedId: 7, packageId: 'x', versionTemplate: '1.0.{counter}', isDefault: true }),
}))

const pkg = (id: string) => ({ packageId: id, versionCount: 3, lastPublishedDate: '2026-11-20T10:00:00Z', highestVersion: '2.1.0', totalSizeBytes: 2048 })
const many = (from: number, count: number) => Array.from({ length: count }, (_, i) => pkg(`pkg-${from + i}`))

function renderPage() {
  return render(<MemoryRouter><SquidPackages /></MemoryRouter>)
}

describe('describePage', () => {
  it.each([
    [0, 30, 135, '1 - 30 of 135 Packages'],
    [120, 15, 135, '121 - 135 of 135 Packages'],
    [0, 4, null, '1 - 4'],
    [0, 0, 0, '0 Packages'],
    [0, 0, null, ''],
  ])('skip %s count %s total %s', (skip, count, total, expected) => {
    expect(describePage(skip, count, total)).toBe(expected)
  })
})

describe('Built-in Package Repository page', () => {
  beforeEach(() => {
    permissions = []
    listPackages.mockReset()
    listPackages.mockResolvedValue({ feedId: 7, totalCount: 1, packages: [pkg('Acme.Web')] })
    getRetention.mockReset()
    getRetention.mockRejectedValue(new ApiError('nope', 404, 200))
    getSummary.mockReset()
    getSummary.mockRejectedValue(new ApiError('nope', 404, 200))
  })

  it('showsTheTitle_AndTableColumns_WithALinkToTheDetail', async () => {
    renderPage()

    expect(screen.getByRole('heading', { name: 'Built-in Package Repository' })).toBeInTheDocument()

    const link = await screen.findByRole('link', { name: 'Acme.Web' })

    expect(link).toHaveAttribute('href', '/Spaces-1/library/packages/Acme.Web')
    for (const header of ['ID', 'Highest version', 'Versions', 'Size', 'Last published']) expect(screen.getByRole('columnheader', { name: header })).toBeInTheDocument()
    expect(screen.getByText('2.1.0')).toBeInTheDocument()
    expect(screen.getByText('2.0 KB')).toBeInTheDocument()
    expect(screen.getByTestId('pager-text')).toHaveTextContent('1 - 1 of 1 Packages')
  })

  it('pagesWithSkipAndTake_ThirtyAtATime', async () => {
    listPackages.mockResolvedValue({ feedId: 7, totalCount: 70, packages: many(0, 30) })
    renderPage()

    await screen.findByText('pkg-0')
    expect(listPackages).toHaveBeenLastCalledWith('', { skip: 0, take: 30 })
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()

    listPackages.mockResolvedValue({ feedId: 7, totalCount: 70, packages: many(30, 30) })
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))

    await screen.findByText('pkg-30')
    expect(listPackages).toHaveBeenLastCalledWith('', { skip: 30, take: 30 })
    expect(screen.getByTestId('pager-text')).toHaveTextContent('31 - 60 of 70 Packages')

    listPackages.mockResolvedValue({ feedId: 7, totalCount: 70, packages: many(60, 10) })
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))

    await screen.findByText('pkg-60')
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()

    listPackages.mockResolvedValue({ feedId: 7, totalCount: 70, packages: many(30, 30) })
    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }))

    await waitFor(() => expect(listPackages).toHaveBeenLastCalledWith('', { skip: 30, take: 30 }))
  })

  it('searchIsDebounced_ServerSide_AndGoesBackToPageOne', async () => {
    listPackages.mockResolvedValue({ feedId: 7, totalCount: 70, packages: many(0, 30) })
    renderPage()
    await screen.findByText('pkg-0')
    listPackages.mockResolvedValue({ feedId: 7, totalCount: 70, packages: many(30, 30) })
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    await screen.findByText('pkg-30')
    listPackages.mockClear()
    listPackages.mockResolvedValue({ feedId: 7, totalCount: 1, packages: [pkg('Acme.Web')] })

    const box = screen.getByPlaceholderText('Search by name')
    fireEvent.change(box, { target: { value: 'Ac' } })
    fireEvent.change(box, { target: { value: 'Acme' } })

    expect(listPackages).not.toHaveBeenCalled()
    await waitFor(() => expect(listPackages).toHaveBeenCalledTimes(1))
    expect(listPackages).toHaveBeenCalledWith('Acme', { skip: 0, take: 30 })
  })

  it('anOlderServerWithoutTotals_ShowsTheRange_AndDashes', async () => {
    listPackages.mockResolvedValue({ feedId: 7, packages: [{ packageId: 'Old', versionCount: 1, lastPublishedDate: '2026-11-20T10:00:00Z' }] })
    renderPage()

    await screen.findByText('Old')

    expect(screen.getByTestId('pager-text')).toHaveTextContent(/^1 - 1$/)
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
    expect(within(screen.getByText('Old').closest('tr') as HTMLElement).getAllByText('—')).toHaveLength(2)
  })

  it('anOlderServerWithoutTotals_IgnoresSkip_SoAFullPageOffersNoNextPage', async () => {
    // A server without totalCount also has no skip: asking it for page 2 would show page 1 again, forever.
    listPackages.mockResolvedValue({ feedId: 7, packages: many(0, 30) })
    renderPage()

    await screen.findByText('pkg-0')

    expect(screen.getByTestId('pager-text')).toHaveTextContent(/^1 - 30$/)
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
  })

  it('withoutFeedEdit_NoUploadButton', async () => {
    renderPage()
    await screen.findByText('Acme.Web')

    expect(screen.queryByRole('button', { name: 'Upload package' })).toBeNull()
  })

  it('uploadButton_OpensAModalWithTheUploadPanel', async () => {
    permissions = ['FeedEdit']
    renderPage()
    await screen.findByText('Acme.Web')

    expect(screen.queryByTestId('upload-panel')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Upload package' }))

    expect(await screen.findByTestId('upload-panel')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose folder' })).toBeInTheDocument()
  })

  it('aSuccessfulUpload_RefreshesTheList', async () => {
    permissions = ['FeedEdit']
    push.mockResolvedValue({
      package: { id: 1, feedId: 7, packageId: 'Acme.Web', version: '1.2.3', fileExtension: '.zip', sizeBytes: 1, sha256: 'ab', publishedDate: '', publishedBy: 1, source: 'Upload' },
      deduplicated: false,
      replaced: false,
    })
    renderPage()
    await screen.findByText('Acme.Web')
    fireEvent.click(screen.getByRole('button', { name: 'Upload package' }))
    await screen.findByTestId('upload-panel')
    listPackages.mockClear()

    const input = screen.getByTestId('file-input') as HTMLInputElement
    Object.defineProperty(input, 'files', { value: [new File(['PK'], 'Acme.Web.1.2.3.zip')], configurable: true })
    fireEvent.change(input)
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }))

    expect(await screen.findByText('Published version 1.2.3')).toBeInTheDocument()
    await waitFor(() => expect(listPackages).toHaveBeenCalledTimes(1))
  })

  it('emptyState_OffersUpload_ToThoseWhoCanEdit', async () => {
    permissions = ['FeedEdit']
    listPackages.mockResolvedValue({ feedId: 7, totalCount: 0, packages: [] })
    renderPage()

    const empty = await screen.findByTestId('empty-state')

    expect(empty).toHaveTextContent('No packages yet.')
    fireEvent.click(within(empty).getByRole('button', { name: 'Upload package' }))
    expect(await screen.findByTestId('upload-panel')).toBeInTheDocument()
  })

  it('anEmptySearch_SaysNothingMatched', async () => {
    renderPage()
    await screen.findByText('Acme.Web')
    listPackages.mockResolvedValue({ feedId: 7, totalCount: 0, packages: [] })

    fireEvent.change(screen.getByPlaceholderText('Search by name'), { target: { value: 'zzz' } })

    expect(await screen.findByTestId('empty-state')).toHaveTextContent('No packages match "zzz".')
  })

  it('anOlderBackend_HidesTheRetentionAndStorageCards_ButKeepsTheList', async () => {
    renderPage()
    await screen.findByText('Acme.Web')

    await waitFor(() => expect(getRetention).toHaveBeenCalled())
    expect(getSummary).toHaveBeenCalled()
    expect(screen.queryByTestId('retention-card')).toBeNull()
    expect(screen.queryByTestId('retention-error')).toBeNull()
    expect(screen.queryByTestId('storage-card')).toBeNull()
  })
})
