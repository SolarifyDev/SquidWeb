import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import { RetentionCard } from './RetentionCard'

const getRetention = vi.fn()
const setRetention = vi.fn()
const preview = vi.fn()

vi.mock('pages/apis/builtInPackages', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/builtInPackages')>()),
  getPackageRetention: () => getRetention(),
  setPackageRetention: (...args: unknown[]) => setRetention(...args),
  previewPackageRetention: (...args: unknown[]) => preview(...args),
}))

const forever = { keepForever: true, days: 30, lastRunDate: null, lastRunDeletedCount: null }

async function openModal() {
  render(<RetentionCard spaceId={3} canEdit refreshKey={0} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Change' }))
}

describe('retention card', () => {
  beforeEach(() => {
    getRetention.mockReset().mockResolvedValue(forever)
    setRetention.mockReset().mockResolvedValue({ keepForever: false, days: 14, lastRunDate: null, lastRunDeletedCount: null })
    preview.mockReset().mockResolvedValue({ versionCount: 12, packageCount: 4, sizeBytes: 5 * 1024 * 1024 })
  })

  it('keepForever_SaysSo_AndHasNeverRun', async () => {
    render(<RetentionCard spaceId={3} canEdit refreshKey={0} />)

    expect(await screen.findByText('Every package version is kept forever.')).toBeInTheDocument()
    expect(screen.getByTestId('retention-last-run')).toHaveTextContent('Retention has not run yet.')
  })

  it('enabled_ExplainsTheRule_AndShowsTheLastRun', async () => {
    getRetention.mockResolvedValue({ keepForever: false, days: 14, lastRunDate: '2026-11-20T10:00:00Z', lastRunDeletedCount: 3 })
    render(<RetentionCard spaceId={3} canEdit refreshKey={0} />)

    expect(await screen.findByText(/published more than 14 days ago that no release uses are deleted/)).toBeInTheDocument()
    expect(screen.getByTestId('retention-last-run')).toHaveTextContent('deleted 3 versions')
  })

  it('withoutFeedEdit_NoChangeButton', async () => {
    render(<RetentionCard spaceId={3} canEdit={false} refreshKey={0} />)

    await screen.findByTestId('retention-card')

    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull()
  })

  it('selectingDeleteAfterDays_ShowsALivePreview_ForTheDaysTyped', async () => {
    await openModal()
    expect(screen.queryByTestId('retention-preview')).toBeNull()

    fireEvent.click(screen.getByRole('radio', { name: /Delete unused versions after/ }))
    fireEvent.change(screen.getByLabelText('Retention days'), { target: { value: '14' } })

    await waitFor(() => expect(screen.getByTestId('retention-preview')).toHaveTextContent('Would delete 12 versions of 4 packages (5.0 MB) now.'))
    expect(preview).toHaveBeenLastCalledWith(14)
    expect(screen.getByText(/newest version, even when it is older/)).toBeInTheDocument()
  })

  it('nothingToDelete_SaysSo', async () => {
    preview.mockResolvedValue({ versionCount: 0, packageCount: 0, sizeBytes: 0 })
    await openModal()

    fireEvent.click(screen.getByRole('radio', { name: /Delete unused versions after/ }))

    await waitFor(() => expect(screen.getByTestId('retention-preview')).toHaveTextContent('Nothing would be deleted now.'))
  })

  it.each(['0', '3651', '2.5'])('invalidDays_%s_BlocksSaveAndSkipsThePreview', async (value) => {
    await openModal()
    fireEvent.click(screen.getByRole('radio', { name: /Delete unused versions after/ }))
    fireEvent.change(screen.getByLabelText('Retention days'), { target: { value } })

    expect(await screen.findByRole('alert')).toHaveTextContent('between 1 and 3650')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(preview).not.toHaveBeenCalled()
  })

  it('saving_PostsTheChoice_AndRefreshesTheCard', async () => {
    getRetention.mockResolvedValueOnce(forever).mockResolvedValue({ keepForever: false, days: 14, lastRunDate: null, lastRunDeletedCount: null })
    await openModal()
    fireEvent.click(screen.getByRole('radio', { name: /Delete unused versions after/ }))
    fireEvent.change(screen.getByLabelText('Retention days'), { target: { value: '14' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(setRetention).toHaveBeenCalledWith(3, false, 14))
    expect(await screen.findByText(/more than 14 days ago/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('savingKeepForever_Posts_KeepForeverTrue', async () => {
    getRetention.mockResolvedValue({ keepForever: false, days: 14, lastRunDate: null, lastRunDeletedCount: null })
    await openModal()

    fireEvent.click(screen.getByRole('radio', { name: 'Keep forever' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(setRetention).toHaveBeenCalledWith(3, true, 14))
  })

  it('aServerRejection_KeepsTheModalOpen', async () => {
    setRetention.mockRejectedValue(new ApiError('Days must be between 1 and 3650', 400, 200))
    await openModal()
    fireEvent.click(screen.getByRole('radio', { name: /Delete unused versions after/ }))

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(setRetention).toHaveBeenCalled())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('anOlderServer_404_HidesTheCard', async () => {
    getRetention.mockRejectedValue(new ApiError('Not Found', 404, 200))
    const { container } = render(<RetentionCard spaceId={3} canEdit refreshKey={0} />)

    await waitFor(() => expect(getRetention).toHaveBeenCalled())

    expect(container).toBeEmptyDOMElement()
  })

  it('aResponseWithoutTheFields_HidesTheCard', async () => {
    getRetention.mockResolvedValue({})
    const { container } = render(<RetentionCard spaceId={3} canEdit refreshKey={0} />)

    await waitFor(() => expect(getRetention).toHaveBeenCalled())

    expect(container).toBeEmptyDOMElement()
  })

  it('anotherFailure_IsShownNotHidden', async () => {
    getRetention.mockRejectedValue(new Error('boom'))
    render(<RetentionCard spaceId={3} canEdit refreshKey={0} />)

    expect(await screen.findByTestId('retention-error')).toBeInTheDocument()
  })
})
