import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { getAppRunRetention, setAppRunRetention, type AppRunRetentionPolicy } from 'pages/apis/space'
import { ApiError } from 'utils/request'
import { AppRunRetentionPanel } from './AppRunRetentionPanel'

vi.mock('pages/apis/space')

const WARNING = /next clean-up .* deletes the progress of finished publishes/

async function open(policy: AppRunRetentionPolicy, canEdit = true) {
  vi.mocked(getAppRunRetention).mockResolvedValue(policy)
  vi.mocked(setAppRunRetention).mockImplementation(async (_, chosen) => chosen)
  render(<AppRunRetentionPanel spaceId={7} canEdit={canEdit} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Expand App Publishing Progress' }))
}

const save = () => screen.queryByRole('button', { name: 'Save this choice' })

describe('app publishing progress of a space', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('is not there on a server without the setting', async () => {
    vi.mocked(getAppRunRetention).mockRejectedValue(new ApiError('Not Found', 404, 404))
    const { container } = render(<AppRunRetentionPanel spaceId={7} canEdit />)

    await waitFor(() => expect(getAppRunRetention).toHaveBeenCalledWith(7))
    await Promise.resolve()
    expect(container).toBeEmptyDOMElement()
  })

  it('says first that deployments and releases are not part of it', async () => {
    await open({ mode: 'Default', quantity: null })

    expect(screen.getByText(/^Deployments, their logs and releases are not touched here/)).toBeInTheDocument()
  })

  it('says so when it cannot be loaded', async () => {
    vi.mocked(getAppRunRetention).mockRejectedValue(new ApiError('Broken', 500, 500))
    render(<AppRunRetentionPanel spaceId={7} canEdit />)

    expect(await screen.findByText('This could not be loaded.')).toBeInTheDocument()
  })

  it('says before saving that a shorter time deletes, and saves it', async () => {
    await open({ mode: 'Default', quantity: null })
    expect(save()).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'A number of days' }))
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument()
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Number of days' }), { target: { value: '7' } })
    expect(screen.getByRole('status')).toHaveTextContent(WARNING)

    fireEvent.click(save()!)
    await waitFor(() => expect(setAppRunRetention).toHaveBeenCalledWith(7, { mode: 'Days', quantity: 7 }))
    expect(await screen.findByText('Kept for 7 days')).toBeInTheDocument()
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument()
    expect(save()).not.toBeInTheDocument()
  })

  it('keeps the choice on the page when saving fails', async () => {
    await open({ mode: 'Default', quantity: null })
    vi.mocked(setAppRunRetention).mockRejectedValue(new ApiError('No', 500, 500))
    fireEvent.click(screen.getByRole('radio', { name: 'Forever' }))
    fireEvent.click(save()!)

    await waitFor(() => expect(save()).toBeEnabled())
    expect(screen.getByRole('radio', { name: 'Forever' })).toBeChecked()
    expect(screen.getByText('Kept for 30 days (default)')).toBeInTheDocument()
  })

  it('does not save an empty number', async () => {
    await open({ mode: 'Days', quantity: 45 })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Number of days' }), { target: { value: '' } })

    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number of 1 or more.')
    expect(save()).toBeDisabled()
  })

  it('can be read and not changed by somebody who may not edit the space', async () => {
    await open({ mode: 'Forever', quantity: null }, false)

    expect(screen.getByText('Kept forever')).toBeInTheDocument()
    for (const choice of screen.getAllByRole('radio')) expect(choice).toBeDisabled()
  })
})
