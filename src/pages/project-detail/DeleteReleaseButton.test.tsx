import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { usePermissions } from 'contexts/PermissionContext'
import { deleteRelease, type ReleaseDto } from 'pages/apis/release'
import { ApiError } from 'utils/request'
import DeleteReleaseButton from './DeleteReleaseButton'

vi.mock('contexts/PermissionContext', () => ({ usePermissions: vi.fn() }))
vi.mock('pages/apis/release', () => ({ deleteRelease: vi.fn() }))

const release: ReleaseDto = { id: 12, version: '1.2.3', channelId: 2, projectId: 3, spaceId: 4, assembled: '2026-01-01' }

function openDialog(onDeleted = vi.fn()) {
  render(<DeleteReleaseButton release={release} onDeleted={onDeleted} />)
  expect(screen.queryByRole('menuitem', { name: /Delete/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Actions for release 1.2.3' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('menuitem', { name: /Delete/ }))
  return within(screen.getByRole('dialog'))
}

beforeEach(() => {
  vi.mocked(usePermissions).mockReturnValue({
    loading: false, error: null, permissions: ['ReleaseDelete'], isAdmin: false,
    hasPermission: (permission) => permission === 'ReleaseDelete', refreshPermissions: vi.fn(),
  })
  vi.mocked(deleteRelease).mockReset()
})
afterEach(cleanup)

describe('DeleteReleaseButton', () => {
  it('hides deletion without permission', () => {
    vi.mocked(usePermissions).mockReturnValue({
      loading: false, error: null, permissions: [], isAdmin: false,
      hasPermission: () => false, refreshPermissions: vi.fn(),
    })
    render(<DeleteReleaseButton release={release} onDeleted={vi.fn()} />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('centers the dialog and focuses Cancel when opened', async () => {
    const dialog = openDialog()
    expect(dialog.getByText('Delete release “1.2.3”?')).toBeInTheDocument()
    expect(screen.getByRole('dialog').closest('.ant-modal-wrap')).toHaveClass('ant-modal-centered')
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Cancel' })).toHaveFocus())
  })

  it('allows cancellation without sending a request', () => {
    const dialog = openDialog()
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(deleteRelease).not.toHaveBeenCalled()
  })

  it('submits once and waits for success before notifying the page', async () => {
    let resolve!: () => void
    vi.mocked(deleteRelease).mockReturnValue(new Promise<void>((done) => { resolve = done }))
    const onDeleted = vi.fn()
    const dialog = openDialog(onDeleted)
    const confirm = dialog.getByRole('button', { name: /Delete$/ })
    act(() => { fireEvent.click(confirm); fireEvent.click(confirm) })
    expect(deleteRelease).toHaveBeenCalledOnce()
    expect(deleteRelease).toHaveBeenCalledWith({ releaseId: 12, spaceId: 4 })
    expect(onDeleted).not.toHaveBeenCalled()
    expect(dialog.getByRole('button', { name: /Deleting/ })).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    await act(async () => { resolve() })
    expect(onDeleted).toHaveBeenCalledOnce()
  })

  it.each([
    [new ApiError('Forbidden', 403), "You don't have permission to do this."],
    [new ApiError('Release is in use', 500), 'Release is in use'],
    [new Error('Network Error'), 'Network Error'],
  ])('keeps the dialog open and allows retry after %s', async (error, text) => {
    vi.mocked(deleteRelease).mockRejectedValueOnce(error).mockResolvedValueOnce(undefined)
    const onDeleted = vi.fn()
    const dialog = openDialog(onDeleted)
    fireEvent.click(dialog.getByRole('button', { name: /Delete$/ }))
    expect(await dialog.findByText(text)).toBeInTheDocument()
    expect(onDeleted).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: /Delete$/ }))
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce())
    expect(deleteRelease).toHaveBeenCalledTimes(2)
  })
})
