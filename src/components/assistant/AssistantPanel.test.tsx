import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SpaceContext, type SpaceInfo } from 'contexts/SpaceContext'
import * as conversations from 'pages/apis/assistantConversation'
import * as plans from 'pages/apis/planApproval'
import { ApiError } from 'utils/request'
import type { AssistantActivity } from './AssistantDrawer'
import AssistantPanel from './AssistantPanel'
import { HEADER_APPROVALS_POLL_MS } from './useHeaderApprovalCount'

vi.mock('pages/apis/assistantConversation', async (importOriginal) => ({ ...(await importOriginal<object>()), getAssistantAvailability: vi.fn() }))
vi.mock('pages/apis/planApproval', () => ({ listPendingPlanApprovals: vi.fn() }))
const drawer = vi.hoisted(() => ({ loaded: 0, onActivityChange: null as ((a: AssistantActivity) => void) | null, availability: null as unknown }))
vi.mock('./AssistantDrawer', () => {
  drawer.loaded += 1
  return {
    default: ({ onActivityChange, availability }: { onActivityChange?: (a: AssistantActivity) => void; availability?: unknown }) => {
      drawer.onActivityChange = onActivityChange ?? null
      drawer.availability = availability ?? null
      return <div>drawer</div>
    },
  }
})

const api = vi.mocked(conversations)
const planApi = vi.mocked(plans)
const button = () => screen.queryByRole('button', { name: 'Squid Agent' })
/** What a server from before computers could be paired answers: `available` only. */
const OLD_SERVER = { available: true, builtin: true, localEngines: false, supportsLocal: false }
const NOTHING: conversations.AssistantAvailability = { available: false, builtin: false, localEngines: false, supportsLocal: true }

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
    api.getAssistantAvailability.mockResolvedValue(NOTHING)
    render(<AssistantPanel />)

    await waitFor(() => expect(api.getAssistantAvailability).toHaveBeenCalledTimes(1))
    expect(button()).toBeNull()
  })

  it('isShownWhenOnlyTheUsersOwnComputerCanAnswer_AndHandsTheDrawerWhatCanAnswer', async () => {
    const onlyLocal = { available: true, builtin: false, localEngines: true, supportsLocal: true }
    api.getAssistantAvailability.mockResolvedValue(onlyLocal)
    render(<AssistantPanel />)

    expect(await screen.findByRole('button', { name: 'Squid Agent' })).toBeInTheDocument()
    fireEvent.click(button()!)
    expect(await screen.findByText('drawer')).toBeInTheDocument()
    expect(drawer.availability).toEqual(onlyLocal)
  })

  it('isHiddenWhenNeitherTheBuiltInAssistantNorOwnComputersAreAvailable', async () => {
    api.getAssistantAvailability.mockResolvedValue({ available: false, builtin: false, localEngines: false, supportsLocal: true })
    render(<AssistantPanel />)

    await waitFor(() => expect(api.getAssistantAvailability).toHaveBeenCalledTimes(1))
    expect(button()).toBeNull()
  })

  it('isShownAsAgentButtonWithAccessibleNameAndNoHoverTooltipOrTitle', async () => {
    vi.useFakeTimers()
    api.getAssistantAvailability.mockResolvedValue(OLD_SERVER)
    render(<AssistantPanel />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    const trigger = screen.getByRole('button', { name: 'Squid Agent' })
    expect(trigger).toBeInTheDocument()
    expect(trigger).toHaveTextContent('Agent')
    expect(trigger).not.toHaveAttribute('title')

    fireEvent.mouseEnter(trigger)
    fireEvent.mouseOver(trigger)
    await act(async () => { await vi.advanceTimersByTimeAsync(500) })

    expect(document.querySelector('.ant-tooltip')).toBeNull()
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('doesNotLoadTheDrawerUntilTheButtonIsClicked', async () => {
    api.getAssistantAvailability.mockResolvedValue(OLD_SERVER)
    render(<AssistantPanel />)

    const open = await screen.findByRole('button', { name: 'Squid Agent' })
    expect(drawer.loaded).toBe(0)

    fireEvent.click(open)
    expect(await screen.findByText('drawer')).toBeInTheDocument()
  })

  it('drivesWaitingDotBeforeFirstOpenAndPausesPollingWhileTabIsHidden', async () => {
    vi.useFakeTimers()
    api.getAssistantAvailability.mockResolvedValue(OLD_SERVER)
    planApi.listPendingPlanApprovals
      .mockResolvedValueOnce({ items: [], totalCount: 2 })
      .mockResolvedValueOnce({ items: [], totalCount: 0 })

    render(<AssistantPanel />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    expect(drawer.loaded).toBe(0)
    expect(screen.getByTestId('agent-header-dot')).toHaveAttribute('data-tone', 'waiting')
    expect(planApi.listPendingPlanApprovals).toHaveBeenCalledTimes(1)
    expect(planApi.listPendingPlanApprovals).toHaveBeenCalledWith(1, 50, { silentLoading: true })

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
    api.getAssistantAvailability.mockResolvedValue(OLD_SERVER)
    render(<AssistantPanel />)

    fireEvent.click(await screen.findByRole('button', { name: 'Squid Agent' }))
    await screen.findByText('drawer')

    act(() => drawer.onActivityChange?.({ awaitingCount: 1, running: false }))
    expect(screen.getByTestId('agent-header-dot')).toHaveAttribute('data-tone', 'waiting')

    act(() => drawer.onActivityChange?.({ awaitingCount: 0, running: true }))
    expect(screen.getByTestId('agent-header-dot')).toHaveAttribute('data-tone', 'running')
  })

  it('resetsStaleHeaderDotOnSpaceSwitchAndFailedCallAndNeverFlashesOldCountOnDrawerClose', async () => {
    const space1: SpaceInfo = { id: 1, slug: 'Spaces-1', name: 'Default' }
    const space2: SpaceInfo = { id: 2, slug: 'Spaces-2', name: 'Second' }
    let resolveAfterClose!: (value: { items: plans.PlanApproval[]; totalCount: number }) => void
    let rejectSpace2!: (reason?: unknown) => void

    api.getAssistantAvailability.mockResolvedValue(OLD_SERVER)
    planApi.listPendingPlanApprovals
      .mockResolvedValueOnce({ items: [], totalCount: 2 })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveAfterClose = resolve }))
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectSpace2 = reject }))

    const { rerender } = render(
      <SpaceContext.Provider value={{ space: space1 }}>
        <AssistantPanel />
      </SpaceContext.Provider>,
    )

    // Pre-open poll sees 2 waiting approvals in Space 1.
    expect(await screen.findByTestId('agent-header-dot')).toHaveAttribute('data-tone', 'waiting')

    // Open drawer, clear approvals inside drawer, then close drawer while new background poll is still pending.
    fireEvent.click(screen.getByRole('button', { name: 'Squid Agent' }))
    await screen.findByText('drawer')
    act(() => drawer.onActivityChange?.({ awaitingCount: 0, running: false }))
    expect(screen.queryByTestId('agent-header-dot')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Squid Agent' }))
    // Must NOT flash back to the stale pre-open count of 2 while the post-close poll is still in flight.
    expect(screen.queryByTestId('agent-header-dot')).toBeNull()

    await act(async () => { resolveAfterClose({ items: [], totalCount: 2 }) })
    expect(await screen.findByTestId('agent-header-dot')).toHaveAttribute('data-tone', 'waiting')

    // Switch to Space 2: dot must reset immediately and stay hidden if Space 2's poll fails.
    rerender(
      <SpaceContext.Provider value={{ space: space2 }}>
        <AssistantPanel />
      </SpaceContext.Provider>,
    )
    expect(screen.queryByTestId('agent-header-dot')).toBeNull()

    await act(async () => {
      rejectSpace2(new Error('network error'))
      await Promise.resolve()
    })
    expect(screen.queryByTestId('agent-header-dot')).toBeNull()
  })

  it('keepsLastGoodWaitingDotAcrossATransientPollFailureForTheSameSpace', async () => {
    vi.useFakeTimers()
    api.getAssistantAvailability.mockResolvedValue(OLD_SERVER)
    planApi.listPendingPlanApprovals
      .mockResolvedValueOnce({ items: [], totalCount: 2 })
      .mockRejectedValueOnce(new Error('transient timeout'))

    render(<AssistantPanel />)
    await act(async () => { await Promise.resolve(); await Promise.resolve() })

    expect(screen.getByTestId('agent-header-dot')).toHaveAttribute('data-tone', 'waiting')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(HEADER_APPROVALS_POLL_MS)
      await Promise.resolve()
    })
    expect(planApi.listPendingPlanApprovals).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('agent-header-dot')).toHaveAttribute('data-tone', 'waiting')
  })

  it('asksOnlyOnce', async () => {
    api.getAssistantAvailability.mockResolvedValue(OLD_SERVER)
    const { rerender } = render(<AssistantPanel />)
    await screen.findByRole('button', { name: 'Squid Agent' })

    rerender(<AssistantPanel />)

    expect(api.getAssistantAvailability).toHaveBeenCalledTimes(1)
  })
})
