import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as conversations from 'pages/apis/assistantConversation'
import * as plans from 'pages/apis/planApproval'
import { ApiError } from 'utils/request'
import type { AssistantActivity } from './AssistantDrawer'
import AssistantPanel from './AssistantPanel'
import { HEADER_APPROVALS_POLL_MS } from './useHeaderApprovalCount'

vi.mock('pages/apis/assistantConversation', async (importOriginal) => ({ ...(await importOriginal<object>()), getAssistantAvailability: vi.fn() }))
vi.mock('pages/apis/planApproval', () => ({ listPendingPlanApprovals: vi.fn() }))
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
const planApi = vi.mocked(plans)
const button = () => screen.queryByRole('button', { name: 'Squid Agent' })

describe('AssistantPanel', () => {
  beforeEach(() => {
    drawer.loaded = 0
    drawer.onActivityChange = null
    planApi.listPendingPlanApprovals.mockResolvedValue({ items: [], totalCount: 0 })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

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

  it('isShownAsAgentButtonWithAccessibleNameAndNoHoverTooltipOrTitle', async () => {
    api.getAssistantAvailability.mockResolvedValue(true)
    render(<AssistantPanel />)

    const trigger = await screen.findByRole('button', { name: 'Squid Agent' })
    expect(trigger).toBeInTheDocument()
    expect(trigger).toHaveTextContent('Agent')
    expect(trigger).not.toHaveAttribute('title')

    fireEvent.mouseEnter(trigger)
    expect(document.querySelector('.ant-tooltip')).toBeNull()
  })

  it('doesNotLoadTheDrawerUntilTheButtonIsClicked', async () => {
    api.getAssistantAvailability.mockResolvedValue(true)
    render(<AssistantPanel />)

    const open = await screen.findByRole('button', { name: 'Squid Agent' })
    expect(drawer.loaded).toBe(0)

    fireEvent.click(open)
    expect(await screen.findByText('drawer')).toBeInTheDocument()
  })

  it('drivesWaitingDotBeforeFirstOpenAndPausesPollingWhileTabIsHidden', async () => {
    vi.useFakeTimers()
    api.getAssistantAvailability.mockResolvedValue(true)
    planApi.listPendingPlanApprovals
      .mockResolvedValueOnce({ items: [], totalCount: 2 })
      .mockResolvedValueOnce({ items: [], totalCount: 0 })

    render(<AssistantPanel />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    expect(drawer.loaded).toBe(0)
    expect(screen.getByTestId('agent-header-dot')).toHaveAttribute('data-tone', 'waiting')
    expect(planApi.listPendingPlanApprovals).toHaveBeenCalledTimes(1)

    // Hide tab: polling pauses while document.hidden is true.
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await act(async () => { await vi.advanceTimersByTimeAsync(HEADER_APPROVALS_POLL_MS * 2) })
    expect(planApi.listPendingPlanApprovals).toHaveBeenCalledTimes(1)

    // Show tab again: refreshes immediately and clears dot once approved elsewhere.
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(planApi.listPendingPlanApprovals).toHaveBeenCalledTimes(2)
    expect(screen.queryByTestId('agent-header-dot')).toBeNull()
  })

  it('showsStatusDotWhenApprovalsWaitOrARunIsActiveWhileOpen', async () => {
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
