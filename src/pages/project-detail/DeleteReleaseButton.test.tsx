import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { usePermissions } from 'contexts/PermissionContext'
import { deleteRelease, getRelease, type ReleaseDto } from 'pages/apis/release'
import { ApiError } from 'utils/request'
import DeleteReleaseButton from './DeleteReleaseButton'
import { useProjectContext } from './ProjectContext'

vi.mock('./ProjectContext', () => ({ useProjectContext: vi.fn() }))
vi.mock('contexts/PermissionContext', () => ({ usePermissions: vi.fn() }))
vi.mock('pages/apis/release', () => ({ deleteRelease: vi.fn(), getRelease: vi.fn() }))

const release: ReleaseDto = { id: 12, version: '1.2.3', channelId: 2, projectId: 3, spaceId: 4, assembled: '2026-01-01' }
const mine = { projectId: 3, permissions: [{ permission: 'ReleaseDelete', allEnvironments: true, environmentIds: [] }], asMember: [] }

function httpError(status: number) {
  const response = { status, statusText: String(status), headers: {}, config: {} as InternalAxiosRequestConfig, data: {} } as AxiosResponse
  return new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_RESPONSE', response.config, null, response)
}

async function openDialog(onDeleted = vi.fn()) {
  const view = render(<DeleteReleaseButton release={release} onDeleted={onDeleted} />)
  expect(screen.queryByRole('menuitem', { name: /Delete/ })).toBeNull()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Actions for release 1.2.3' })) })
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ })) })
  return { dialog: within(screen.getByRole('dialog')), unmount: view.unmount }
}

beforeEach(() => {
  vi.mocked(useProjectContext).mockReturnValue({ project: null, projectGroup: null, mine })
  vi.mocked(usePermissions).mockReturnValue({
    loading: false, loaded: true, error: null, permissions: ['ReleaseDelete'], isAdmin: false,
    hasPermission: (permission) => permission === 'ReleaseDelete', refreshPermissions: vi.fn(),
  })
  vi.mocked(deleteRelease).mockReset()
  vi.mocked(getRelease).mockReset().mockImplementation(async (id) => ({
    ...release, id, version: id === 12 ? release.version : '1.2.4', lastModified: undefined,
    deploymentCount: 0, canDelete: true, hasHiddenEnvironments: false,
  }))
})
afterEach(cleanup)

describe('DeleteReleaseButton', () => {
  const summary = { ...release, lastModified: undefined, deploymentCount: 3, deploymentVersion: 'v1', deploymentEnvironments: ['TEST'], hasHiddenEnvironments: false, canDelete: true }

  it('confirms the reviewed history and warns about lost rollback targets', async () => {
    vi.mocked(getRelease).mockResolvedValueOnce(summary)
    const { dialog } = await openDialog()
    expect(getRelease).toHaveBeenCalledWith(12, { includeDeploymentSummary: true })
    expect(await dialog.findByText(/Deployments: 3.*TEST/)).toBeTruthy()
    expect(dialog.getByText(/rollback target/)).toBeTruthy()
    await act(async () => { fireEvent.click(dialog.getByRole('button', { name: 'Delete' })) })
    expect(deleteRelease).toHaveBeenCalledWith({ releaseId: 12, deleteDeployments: true, expectedDeploymentCount: 3, expectedDeploymentVersion: 'v1' })
  })

  it.each([
    { hasHiddenEnvironments: true, deploymentCount: undefined },
    { hasHiddenEnvironments: true },
    { deploymentCount: undefined },
    { deploymentVersion: undefined },
    { deploymentVersion: ' ' },
    { deploymentEnvironments: undefined },
    { deploymentEnvironments: [] },
    { deploymentEnvironments: [' '] },
    { projectId: 7 },
    { spaceId: 7 },
    { version: '1.2.4' },
    { deploymentCount: -1 },
    { id: 13 },
    { canDelete: false, deletionBlockedReason: 'Imported history is protected.' },
    { canDelete: false, deletionBlockedReason: 'Permission denied.' },
  ])('never deletes with an incomplete or blocked summary (%j)', async (fields) => {
    vi.mocked(getRelease).mockResolvedValueOnce({ ...summary, ...fields })
    const { dialog } = await openDialog()
    const button = dialog.getByRole('button', { name: 'Delete' })
    expect(button).toBeDisabled()
    fireEvent.click(button)
    expect(deleteRelease).not.toHaveBeenCalled()
    if ('deletionBlockedReason' in fields && fields.deletionBlockedReason) expect(dialog.getByText(fields.deletionBlockedReason)).toBeTruthy()
  })

  it('ignores a late 404 after cancelling the preview', async () => {
    let reject!: (error: unknown) => void
    vi.mocked(getRelease).mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail }))
    const onDeleted = vi.fn()
    const { dialog } = await openDialog(onDeleted)
    expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled()
    await act(async () => { fireEvent.click(dialog.getByRole('button', { name: 'Cancel' })) })
    await act(async () => { reject(httpError(404)) })
    expect(onDeleted).not.toHaveBeenCalled()
    expect(deleteRelease).not.toHaveBeenCalled()
  })

  it('warns before deleting an imported release with no history', async () => {
    vi.mocked(getRelease).mockResolvedValueOnce({ ...summary, deploymentCount: 0, deploymentEnvironments: [], isImportedRelease: true })
    const { dialog } = await openDialog()
    expect(dialog.getByText(/Reimporting from Octopus/)).toBeTruthy()
    await act(async () => { fireEvent.click(dialog.getByRole('button', { name: 'Delete' })) })
    expect(deleteRelease).toHaveBeenCalledWith({ releaseId: 12 })
  })

  it('returns to the list if the summary is already gone', async () => {
    vi.mocked(getRelease).mockRejectedValueOnce(httpError(404))
    const onDeleted = vi.fn()
    await openDialog(onDeleted)
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce())
    expect(deleteRelease).not.toHaveBeenCalled()
  })

  it.each([httpError(403), new Error('Network error')])('can retry a failed summary without deleting (%s)', async (error) => {
    vi.mocked(getRelease).mockRejectedValueOnce(error)
    const { dialog } = await openDialog()
    expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled()
    await act(async () => { fireEvent.click(dialog.getByRole('button', { name: 'Retry' })) })
    expect(dialog.getByRole('button', { name: 'Delete' })).toBeEnabled()
    expect(deleteRelease).not.toHaveBeenCalled()
  })

  it.each([undefined, { ...mine, permissions: [] }, { ...mine, projectId: 5 }])('ignores global permission while loading or without a matching project grant (%j)', (held) => {
    vi.mocked(useProjectContext).mockReturnValue({ project: null, projectGroup: null, mine: held })
    render(<DeleteReleaseButton release={release} onDeleted={vi.fn()} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('falls back to global permission only when the server cannot report project permissions', () => {
    vi.mocked(useProjectContext).mockReturnValue({ project: null, projectGroup: null, mine: null })
    const view = render(<DeleteReleaseButton release={release} onDeleted={vi.fn()} />)
    expect(screen.getByRole('button')).toBeInTheDocument()
    vi.mocked(usePermissions).mockReturnValue({
      loading: false, loaded: true, error: null, permissions: [], isAdmin: false,
      hasPermission: () => false, refreshPermissions: vi.fn(),
    })
    view.rerender(<DeleteReleaseButton release={release} onDeleted={vi.fn()} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('centers the dialog and focuses Cancel when opened', async () => {
    const { dialog } = await openDialog()
    expect(dialog.getByText('Delete release “1.2.3”?')).toBeInTheDocument()
    expect(screen.getByRole('dialog').closest('.ant-modal-wrap')).toHaveClass('ant-modal-centered')
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveFocus())
  })

  it('allows cancellation without sending a request', async () => {
    const { dialog } = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(deleteRelease).not.toHaveBeenCalled()
  })

  it('submits once and waits for success before notifying the page', async () => {
    let resolve!: () => void
    vi.mocked(deleteRelease).mockReturnValue(new Promise<void>((done) => { resolve = done }))
    const onDeleted = vi.fn()
    const { dialog } = await openDialog(onDeleted)
    const confirm = dialog.getByRole('button', { name: /Delete$/ })
    act(() => { fireEvent.click(confirm); fireEvent.click(confirm) })
    expect(deleteRelease).toHaveBeenCalledOnce()
    expect(deleteRelease).toHaveBeenCalledWith({ releaseId: 12 })
    expect(onDeleted).not.toHaveBeenCalled()
    expect(dialog.getByRole('button', { name: /Deleting/ })).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await act(async () => { resolve() })
    expect(onDeleted).toHaveBeenCalledOnce()
  })

  it.each([
    [new ApiError('Forbidden', 403), "You don't have permission to do this."],
    [httpError(403), "You don't have permission to do this."],
    [new ApiError('Release is in use', 500), 'Release is in use'],
    [new Error('Network Error'), 'Network Error'],
  ])('keeps the dialog open and allows retry after %s', async (error, text) => {
    vi.mocked(deleteRelease).mockRejectedValueOnce(error).mockResolvedValueOnce(undefined)
    const onDeleted = vi.fn()
    const { dialog } = await openDialog(onDeleted)
    fireEvent.click(dialog.getByRole('button', { name: /Delete$/ }))
    expect(await dialog.findByText(text)).toBeInTheDocument()
    expect(onDeleted).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: /Delete$/ }))
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce())
    expect(deleteRelease).toHaveBeenCalledTimes(2)
  })

  it.each([
    [404, httpError(404)],
    [404, new ApiError('Release 12 not found', 404)],
  ])('treats an already deleted release (%s) as gone and refreshes the page', async (_status, error) => {
    vi.mocked(deleteRelease).mockRejectedValueOnce(error)
    const onDeleted = vi.fn()
    const { dialog } = await openDialog(onDeleted)
    fireEvent.click(dialog.getByRole('button', { name: /Delete$/ }))

    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce())
    expect(dialog.queryByText(/not found/i)).toBeNull()
  })

  it('treats 409 as a refusal: keeps the dialog, shows the server message and stops retrying', async () => {
    vi.mocked(deleteRelease).mockRejectedValueOnce(new ApiError('Release has deployments and cannot be deleted', 409))
    const onDeleted = vi.fn()
    const { dialog } = await openDialog(onDeleted)
    fireEvent.click(dialog.getByRole('button', { name: /Delete$/ }))

    expect(await dialog.findByText('Release has deployments and cannot be deleted')).toBeInTheDocument()
    expect(onDeleted).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: /Delete$/ })).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeEnabled()
    expect(deleteRelease).toHaveBeenCalledOnce()
  })

  it('reconfirms the new version after a 409 even when the deployment count has not changed', async () => {
    vi.mocked(getRelease).mockResolvedValueOnce(summary).mockResolvedValueOnce({ ...summary, deploymentVersion: 'v2', deploymentEnvironments: ['PROD'] })
    vi.mocked(deleteRelease).mockRejectedValueOnce(new ApiError('Release has deployments and cannot be deleted', 409))
    const { dialog } = await openDialog()
    fireEvent.click(dialog.getByRole('button', { name: /Delete$/ }))
    expect(await dialog.findByRole('button', { name: /Delete$/ })).toBeDisabled()

    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Actions for release 1.2.3' })) })
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ })) })

    const refreshed = within(screen.getByRole('dialog'))
    expect(await refreshed.findByText(/Deployments: 3.*PROD/)).toBeTruthy()
    expect(deleteRelease).toHaveBeenCalledTimes(1)
    await act(async () => { fireEvent.click(refreshed.getByRole('button', { name: 'Delete' })) })
    expect(deleteRelease).toHaveBeenLastCalledWith({ releaseId: 12, deleteDeployments: true, expectedDeploymentCount: 3, expectedDeploymentVersion: 'v2' })
  })

  it('does not notify the page when it unmounts while the delete is in flight', async () => {
    let resolve!: () => void
    vi.mocked(deleteRelease).mockReturnValue(new Promise<void>((done) => { resolve = done }))
    const onDeleted = vi.fn()
    const { dialog, unmount } = await openDialog(onDeleted)
    await act(async () => { fireEvent.click(dialog.getByRole('button', { name: /Delete$/ })) })
    unmount()
    await act(async () => { resolve() })
    expect(onDeleted).not.toHaveBeenCalled()
  })

  it('ignores a late 404 for a release that is no longer shown', async () => {
    let reject!: (error: unknown) => void
    vi.mocked(deleteRelease).mockReturnValue(new Promise<void>((_resolve, fail) => { reject = fail }))
    const onDeleted = vi.fn()
    // ReleaseDetail keys the button by release id, so another release is a fresh instance.
    const button = (id: number, version: string) => <DeleteReleaseButton key={id} release={{ ...release, id, version }} onDeleted={onDeleted} />
    const view = render(button(12, '1.2.3'))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Actions for release 1.2.3' })) })
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ })) })
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Delete$/ })) })

    view.rerender(button(13, '1.2.4'))
    await act(async () => { reject(httpError(404)) })

    expect(onDeleted).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Actions for release 1.2.4' })) })
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ })) })
    const nextDialog = within(screen.getByRole('dialog'))
    expect(nextDialog.queryByRole('alert')).toBeNull()
    expect(nextDialog.getByRole('button', { name: /Delete$/ })).toBeEnabled()
  })
})
