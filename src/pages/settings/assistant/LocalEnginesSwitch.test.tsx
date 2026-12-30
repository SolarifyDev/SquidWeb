import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { message } from 'antd'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from 'pages/apis/assistantEngineSettings'
import { ApiError } from 'utils/request'
import { LocalEnginesSwitch } from './LocalEnginesSwitch'

vi.mock('pages/apis/assistantEngineSettings', () => ({ getAssistantEngineSettings: vi.fn(), saveAssistantEngineSettings: vi.fn() }))
const get = vi.mocked(api.getAssistantEngineSettings)
const save = vi.mocked(api.saveAssistantEngineSettings)
const toggle = () => screen.getByRole('switch', { name: 'Allow people to use their own computer' })

describe('LocalEnginesSwitch', () => {
  beforeEach(() => {
    vi.spyOn(message, 'success').mockImplementation((() => {}) as never)
    get.mockResolvedValue({ allowLocalEngines: true })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('showsTheSavedValue', async () => {
    render(<LocalEnginesSwitch />)

    await waitFor(() => expect(toggle()).toBeChecked())
  })

  it('savesOnItsOwnWhenSwitchedOff_AndSaysWhatOffMeans', async () => {
    save.mockResolvedValue({ allowLocalEngines: false })
    render(<LocalEnginesSwitch />)
    await waitFor(() => expect(toggle()).toBeChecked())

    fireEvent.click(toggle())

    await waitFor(() => expect(save).toHaveBeenCalledWith(false))
    await waitFor(() => expect(toggle()).not.toBeChecked())
    expect(screen.getByText(/nobody can connect a computer or start a conversation on one/)).toBeInTheDocument()
    expect(message.success).toHaveBeenCalledWith('Saved.')
  })

  it('keepsTheOldValueAndSaysWhyWhenSavingFails', async () => {
    save.mockRejectedValue(new Error('Permission denied'))
    render(<LocalEnginesSwitch />)
    await waitFor(() => expect(toggle()).toBeChecked())

    fireEvent.click(toggle())

    expect(await screen.findByText('Permission denied')).toBeInTheDocument()
    expect(toggle()).toBeChecked()
  })

  it('isAbsentOnAServerFromBeforeComputersCouldBePaired', async () => {
    get.mockRejectedValue(new ApiError('Not Found', 404, 404, {}))
    const { container } = render(<LocalEnginesSwitch />)

    await waitFor(() => expect(get).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('showsALoadFailureWithoutASwitch', async () => {
    get.mockRejectedValue(new Error('Forbidden'))
    render(<LocalEnginesSwitch />)

    expect(await screen.findByText('Forbidden')).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })
})
