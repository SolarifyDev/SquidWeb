import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as conversations from 'pages/apis/assistantConversation'
import { ApiError } from 'utils/request'
import AssistantPanel from './AssistantPanel'

vi.mock('pages/apis/assistantConversation', async (importOriginal) => ({ ...(await importOriginal<object>()), getAssistantAvailability: vi.fn() }))
const drawer = vi.hoisted(() => ({ loaded: 0 }))
vi.mock('./AssistantDrawer', () => { drawer.loaded += 1; return { default: () => <div>drawer</div> } })

const api = vi.mocked(conversations)
const button = () => screen.queryByRole('button', { name: 'Assistant' })

describe('AssistantPanel', () => {
  beforeEach(() => { drawer.loaded = 0 })
  afterEach(() => { vi.resetAllMocks() })

  it('isHiddenWhenTheServerDoesNotKnowTheRoute', async () => {
    api.getAssistantAvailability.mockRejectedValue(new ApiError('Not Found', 404, 404))
    render(<AssistantPanel />)

    await waitFor(() => expect(api.getAssistantAvailability).toHaveBeenCalledTimes(1))
    expect(button()).toBeNull()
  })

  it('isHiddenWhenTheServerSaysItIsNotAvailable', async () => {
    api.getAssistantAvailability.mockResolvedValue(false)
    render(<AssistantPanel />)

    await waitFor(() => expect(api.getAssistantAvailability).toHaveBeenCalledTimes(1))
    expect(button()).toBeNull()
  })

  it('isShownWhenTheServerSaysItIsAvailable', async () => {
    api.getAssistantAvailability.mockResolvedValue(true)
    render(<AssistantPanel />)

    expect(await screen.findByRole('button', { name: 'Assistant' })).toBeInTheDocument()
  })

  it('doesNotLoadTheDrawerUntilTheButtonIsClicked', async () => {
    api.getAssistantAvailability.mockResolvedValue(true)
    render(<AssistantPanel />)

    const open = await screen.findByRole('button', { name: 'Assistant' })
    expect(drawer.loaded).toBe(0)

    fireEvent.click(open)
    expect(await screen.findByText('drawer')).toBeInTheDocument()
  })

  it('asksOnlyOnce', async () => {
    api.getAssistantAvailability.mockResolvedValue(true)
    const { rerender } = render(<AssistantPanel />)
    await screen.findByRole('button', { name: 'Assistant' })

    rerender(<AssistantPanel />)

    expect(api.getAssistantAvailability).toHaveBeenCalledTimes(1)
  })
})
