import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Modal } from 'antd'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import SquidPackageDetail, { VersionDetail } from './detail'

const getRecipes = vi.fn()
const listVersions = vi.fn()
const deleteVersion = vi.fn()
let canEdit = true

vi.mock('react-router-dom', async (importActual) => ({ ...(await importActual<typeof import('react-router-dom')>()), useParams: () => ({ packageId: '100%' }) }))
vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: (p: string) => canEdit && p === 'FeedEdit' }) }))
vi.mock('pages/apis/builtInPackages', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/builtInPackages')>()),
  listBuiltInPackageVersions: (...args: unknown[]) => listVersions(...args),
  deleteBuiltInPackageVersion: (...args: unknown[]) => deleteVersion(...args),
  listBuiltInPackages: () => Promise.resolve({ feedId: 7, packages: [] }),
  getPackageVersionRule: () => Promise.resolve({ feedId: 7, packageId: '100%', versionTemplate: '1.0.{counter}', isDefault: true }),
  getRecipeRecommendations: (...args: unknown[]) => getRecipes(...args),
}))

const version = (v: string, extra: Record<string, unknown> = {}) => ({
  id: 1, feedId: 7, packageId: '100%', version: v, fileExtension: '.zip', sizeBytes: 10, sha256: 'abcdef012345', publishedDate: '2026-11-20T10:00:00Z', publishedBy: 1, source: 'Upload', ...extra,
})
const usage = (n: number) => ({ projectId: n, projectName: `Proj ${n}`, releaseId: 100 + n, releaseVersion: `1.0.${n}` })

describe('package detail page', () => {
  beforeEach(() => {
    canEdit = true
    listVersions.mockReset().mockResolvedValue([])
    deleteVersion.mockReset().mockResolvedValue({ deleted: true })
  })

  it('usesTheRouteParamAsIs_ARawPercentSignDoesNotThrow_AndUploadsGoToThisPackage', async () => {
    render(<MemoryRouter><SquidPackageDetail /></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: '100%' })).toBeInTheDocument()

    const input = screen.getByTestId('file-input') as HTMLInputElement
    Object.defineProperty(input, 'files', { value: [new File(['PK'], 'other.zip')], configurable: true })
    fireEvent.change(input)

    expect(screen.getByLabelText('Package id')).toHaveValue('100%')
  })
})

const openDelete = async (v: string) => {
  fireEvent.click(await screen.findByRole('button', { name: `Actions for ${v}` }))
  return screen.findByRole('menuitem', { name: /Delete/ })
}

describe('package versions list', () => {
  beforeEach(() => {
    Modal.destroyAll()
    document.querySelectorAll('.ant-modal-root').forEach((node) => node.remove())
    canEdit = true
    listVersions.mockReset()
    deleteVersion.mockReset().mockResolvedValue({ deleted: true })
  })

  const renderPage = () => render(<MemoryRouter><SquidPackageDetail /></MemoryRouter>)

  it('usedBy_ShowsTheCount_AndAPopoverListingReleases_WithAndNMore', async () => {
    listVersions.mockResolvedValue([version('1.0.0', { usedByReleaseCount: 7, usedBy: [1, 2, 3, 4, 5].map(usage) }), version('0.9.0', { id: 2, usedByReleaseCount: 0, usedBy: [] })])
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: '7 releases' }))

    const list = await screen.findByTestId('used-by-list')

    expect(within(list).getAllByRole('link')).toHaveLength(5)
    expect(within(list).getByRole('link', { name: 'Proj 1 1.0.1' })).toHaveAttribute('href', '/Spaces-1/projects/Proj%201/releases/1.0.1?releaseId=101')
    expect(list).toHaveTextContent('and 2 more')
    expect(screen.getByText('Not used')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('anEphemeralVersion_IsTagged_AndOneWhoseFileIsGone_SaysNotStored', async () => {
    listVersions.mockResolvedValue([
      version('1.0.2', { id: 3, deleteAfterDeploy: true, blobDeletedDate: null }),
      version('1.0.1', { id: 2, deleteAfterDeploy: true, blobDeletedDate: '2026-11-29T10:00:00Z', usedByReleaseCount: 1, usedBy: [usage(1)] }),
      version('1.0.0', { id: 1 }),
    ])
    renderPage()

    const ephemeral = (await screen.findByText('1.0.2')).closest('.sq-list-row') as HTMLElement
    const removed = screen.getByText('1.0.1').closest('.sq-list-row') as HTMLElement
    const kept = screen.getByText('1.0.0').closest('.sq-list-row') as HTMLElement

    expect(within(ephemeral).getByText('Deletes after deploy')).toBeInTheDocument()
    expect(within(removed).getByText('Not stored')).toBeInTheDocument()
    expect(within(removed).queryByText('Deletes after deploy')).toBeNull()
    expect(within(kept).queryByText('Not stored')).toBeNull()
    expect(within(kept).queryByText('Deletes after deploy')).toBeNull()
  })

  it('anOlderServerWithoutUsage_ShowsADash_AndAllowsDelete', async () => {
    listVersions.mockResolvedValue([version('1.0.0')])
    renderPage()

    const row = (await screen.findByText('1.0.0')).closest('.sq-list-row') as HTMLElement

    expect(within(row).getByText('—')).toBeInTheDocument()
    expect(await openDelete('1.0.0')).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('delete_AsksToConfirm_ThenDeletesAndRefreshes', async () => {
    listVersions.mockResolvedValue([version('1.0.0', { usedByReleaseCount: 0, usedBy: [] })])
    renderPage()
    fireEvent.click(await openDelete('1.0.0'))

    expect(await screen.findByRole('dialog')).toHaveTextContent('100% 1.0.0')
    expect(deleteVersion).not.toHaveBeenCalled()
    const loadsBefore = listVersions.mock.calls.length
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(deleteVersion).toHaveBeenCalledWith(1, '100%', '1.0.0'))
    await waitFor(() => expect(listVersions.mock.calls.length).toBeGreaterThan(loadsBefore))
  })

  it('cancellingTheConfirmation_DeletesNothing', async () => {
    listVersions.mockResolvedValue([version('1.0.0', { usedByReleaseCount: 0, usedBy: [] })])
    renderPage()
    fireEvent.click(await openDelete('1.0.0'))

    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))

    expect(deleteVersion).not.toHaveBeenCalled()
  })

  it('aVersionOnlyHiddenProjectsUse_CannotBeDeleted_AndSaysWhy', async () => {
    listVersions.mockResolvedValue([version('1.0.0', { usedByReleaseCount: 0, usedBy: [], isUsedOutOfSight: true })])
    renderPage()

    const item = await openDelete('1.0.0')

    expect(screen.getByText('In use')).toBeInTheDocument()
    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(item).toHaveTextContent('Used by something you cannot see, so it cannot be deleted.')
  })

  it('aVersionAlsoUsedOutOfSight_SaysSo_BesideTheReleasesItNames', async () => {
    listVersions.mockResolvedValue([version('1.0.0', { usedByReleaseCount: 1, usedBy: [usage(1)], isUsedOutOfSight: true })])
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: '1 release' }))

    expect(await screen.findByTestId('used-by-list')).toHaveTextContent('and something you cannot see')
    expect(await openDelete('1.0.0')).toHaveTextContent('Used by Proj 1 1.0.1, and by something you cannot see. Delete the release first.')
  })

  it('aVersionInUse_CannotBeDeleted_AndTheTooltipNamesTheReleases', async () => {
    listVersions.mockResolvedValue([version('1.0.0', { usedByReleaseCount: 3, usedBy: [usage(1), usage(2)] })])
    renderPage()

    const item = await openDelete('1.0.0')

    expect(item).toHaveAttribute('aria-disabled', 'true')
    expect(item).toHaveTextContent(/Used by Proj 1 1\.0\.1, Proj 2 1\.0\.2 and 1 more/)

    fireEvent.click(item)

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each([
    [409, 'Version 1.0.0 is used by release 1.0.1'],
    [404, 'Version 1.0.0 was not found'],
  ])('serverStatus_%s_ShowsTheMessage_AndRefreshes', async (status, text) => {
    listVersions.mockResolvedValue([version('1.0.0', { usedByReleaseCount: 0, usedBy: [] })])
    deleteVersion.mockRejectedValue(new ApiError(text, status, 200))
    renderPage()
    fireEvent.click(await openDelete('1.0.0'))
    const loadsBefore = listVersions.mock.calls.length

    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }))

    expect(await screen.findByText(text)).toBeInTheDocument()
    await waitFor(() => expect(listVersions.mock.calls.length).toBeGreaterThan(loadsBefore))
  })

  it('withoutFeedEdit_NoRowMenu', async () => {
    canEdit = false
    listVersions.mockResolvedValue([version('1.0.0', { usedByReleaseCount: 0, usedBy: [] })])
    renderPage()

    await screen.findByText('1.0.0')

    expect(screen.queryByRole('button', { name: 'Actions for 1.0.0' })).toBeNull()
  })
})

describe('version detail', () => {
  it('aBackendErrorShowsItsMessage', async () => {
    getRecipes.mockRejectedValue(new ApiError("Version '9.9.9' of package 'x' was not found", 404, 200))
    render(<VersionDetail packageId="x" version="9.9.9" />)

    expect(await screen.findByRole('alert')).toHaveTextContent("Version '9.9.9' of package 'x' was not found")
  })

  it('noRecipesYet_ShowsTheEmptyState', async () => {
    getRecipes.mockResolvedValue({ inspected: true, facts: { values: {} }, selection: { candidates: [], validKinds: [] } })
    render(<VersionDetail packageId="x" version="1.0.0" />)

    expect(await screen.findByText('No recipe matched yet')).toBeInTheDocument()
  })
})
