import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as conversations from 'pages/apis/assistantConversation'
import { ApiError } from 'utils/request'
import type { AssistantActivity } from './AssistantDrawer'
import AssistantPanel from './AssistantPanel'

vi.mock('pages/apis/assistantConversation', async (importOriginal) => ({ ...(await importOriginal<object>()), getAssistantAvailability: vi.fn() }))
const drawer = vi.hoisted(() => ({ loaded: 0, onActivityChange: null as ((a: AssistantActivity) => void) | null }))
vi.mock('./AssistantDrawer', () => {
  drawer.loaded += 1
  return {
    default: ({ onActivityChange }: { onActivityChange?: (a: AssistantActivity) => void }) => {
      drawer.onActivityChange = onActivityChange ?? null
      return <div>drawer</div>
    },
  }
})

const api = vi.mocked(conversations)
const button = () => screen.queryByRole('button', { name: 'Squid Agent' })

describe('AssistantPanel', () => {
  beforeEach(() => {
    drawer.loaded = 0
    drawer.onActivityChange = null
  })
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

  it('isShownAsAgentButtonWhenTheServerSaysItIsAvailable', async () => {
    api.getAssistantAvailability.mockResolvedValue(true)
    render(<AssistantPanel />)

    const trigger = await screen.findByRole('button', { name: 'Squid Agent' })
    expect(trigger).toBeInTheDocument()
    expect(trigger).toHaveTextContent('Agent')
  })

  it('doesNotLoadTheDrawerUntilTheButtonIsClicked', async () => {
    api.getAssistantAvailability.mockResolvedValue(true)
    render(<AssistantPanel />)

    const open = await screen.findByRole('button', { name: 'Squid Agent' })
    expect(drawer.loaded).toBe(0)

    fireEvent.click(open)
    expect(await screen.findByText('drawer')).toBeInTheDocument()
  })

  it('showsStatusDotWhenApprovalsWaitOrARunIsActive', async () => {
    api.getAssistantAvailability.mockResolvedValue(true)
    render(<AssistantPanel />)

    fireEvent.click(await screen.findByRole('button', { name: 'Squid Agent' }))
    await screen.findByText('drawer')

    act(() => drawer.onActivityChange?.({ awaitingCount: 1, running: false }))
    expect(screen.getByTestId('agent-header-dot')).toHaveAttribute('data-tone', 'waiting')

    act(() => drawer.onActivityChange?.({ awaitingCount: 0, running: true }))
    expect(screen.getByTestId('agent-header-dot')).toHaveAttribute('data-tone', 'running')
  })

  it('asksOnlyOnce', async () => {
    api.getAssistantAvailability.mockResolvedValue(true)
    const { rerender } = render(<AssistantPanel />)
    await screen.findByRole('button', { name: 'Squid Agent' })

    rerender(<AssistantPanel />)

    expect(api.getAssistantAvailability).toHaveBeenCalledTimes(1)
  })
})
