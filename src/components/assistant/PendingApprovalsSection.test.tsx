import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as plans from 'pages/apis/planApproval'
import { ApiError } from 'utils/request'
import PendingApprovalsSection, { isExternalApproval } from './PendingApprovalsSection'
import { APPROVALS_POLL_MS, usePendingApprovals } from './usePendingApprovals'

vi.mock('pages/apis/planApproval', () => ({ listPendingPlanApprovals: vi.fn(), approvePlan: vi.fn(), rejectPlan: vi.fn() }))

const api = vi.mocked(plans)

function approval(planId: string, summary: string, overrides: Partial<plans.PlanApproval> = {}): plans.PlanApproval {
  const expiresAt = overrides.expiresAt ?? new Date(Date.now() + 5 * 60000).toISOString()
  return {
    planId,
    spaceId: 1,
    status: 1,
    expiresAt,
    createdDate: new Date().toISOString(),
    requester: { origin: 1, label: 'ci-agent' },
    confirmation: {
      planId,
      risk: 3,
      expiresAt,
      operations: [{
        ref: 'op1',
        operationId: 'DeleteProject',
        summary,
        risk: 3,
        details: ['Removes 2 releases'],
        riskReasons: [{ code: 'ProtectedEnvironment', environmentId: 4, environmentName: 'Production' }],
      }],
    },
    ...overrides,
  }
}

const PLAN = approval('p1', 'Delete project Shop')

const confirmOk = async () => fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Approve' }))

function renderSection(items = [PLAN], onChanged = vi.fn(), extra: Partial<React.ComponentProps<typeof PendingApprovalsSection>> = {}) {
  render(<PendingApprovalsSection items={items} error={null} onChanged={onChanged} {...extra} />)
  return onChanged
}

describe('isExternalApproval', () => {
  it('distinguishesExternalClientsFromAssistantConversationApprovals', () => {
    expect(isExternalApproval(approval('ext-1', 'Deploy', { requester: { origin: 1, label: 'claude-code' } }))).toBe(true)
    expect(isExternalApproval(approval('ext-2', 'Deploy', { requester: { origin: 0, label: null } }))).toBe(true)
    expect(isExternalApproval(approval('asst-1', 'Deploy', { requester: { origin: 3, label: 'Squid assistant' }, conversationId: 'c1', runId: 'r1' }))).toBe(false)
    expect(isExternalApproval(approval('asst-2', 'Deploy', { runId: 'r1' }))).toBe(false)
  })
})

describe('PendingApprovalsSection', () => {
  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('showsCompactWaitingForYouCountAndOpensTheFullApprovalCardOnClick', () => {
    renderSection([PLAN, approval('p2', 'Restart target')])

    expect(screen.getByText('Waiting for you (2)')).toBeInTheDocument()
    expect(screen.queryByTestId('approval-card')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Delete project Shop/ }))

    const card = within(screen.getByTestId('approval-card'))
    expect(card.getByText('High risk')).toBeInTheDocument()
    expect(card.getByText('Delete project Shop')).toBeInTheDocument()
    expect(card.getByText('Removes 2 releases')).toBeInTheDocument()
    expect(card.getByText('Touches the protected environment Production')).toBeInTheDocument()
    expect(card.getByText('Requested by API key ci-agent')).toBeInTheDocument()
    expect(card.getByText(/[45]m \d\ds left/)).toBeInTheDocument()
  })

  it('approvesOnlyAfterConfirmDialogWithOperationHeading_ThenRefreshes', async () => {
    api.approvePlan.mockResolvedValue(PLAN)
    const onChanged = renderSection([approval('p1', 'Delete project Shop', { requester: undefined })])

    fireEvent.click(screen.getByRole('button', { name: /Delete project Shop/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(api.approvePlan).not.toHaveBeenCalled()
    expect(await screen.findByText(/The agent that asked can now apply exactly the operations on this card/)).toBeInTheDocument()

    await confirmOk()

    await waitFor(() => expect(api.approvePlan).toHaveBeenCalledWith('p1'))
    expect(screen.queryByText(/assistant/i)).toBeNull()
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(await screen.findByText(/Approved\./)).toBeInTheDocument()
  })

  it('showsServerFirstDetailsLineInConfirmDialogForGenericDeploySummary', async () => {
    const deployPlan = approval('p-deploy', 'Deploy a release to an environment.', {
      confirmation: {
        planId: 'p-deploy',
        risk: 2,
        expiresAt: new Date(Date.now() + 5 * 60000).toISOString(),
        operations: [{
          ref: 'op1',
          operationId: 'Deployment_CreateDeployment',
          summary: 'Deploy a release to an environment.',
          risk: 2,
          targets: [{ kind: 4, id: 2 }, { kind: 3, id: 2 }],
          details: [
            'Deploy release 1.1.0 of project "Web Shop" (#1) to environment "Staging" (#2)',
            'Runs on the Squid server; no deployment targets',
          ],
        }],
      },
    })
    renderSection([deployPlan])

    fireEvent.click(screen.getByRole('button', { name: /Deploy release 1\.1\.0/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Deploy release 1.1.0 of project "Web Shop" (#1) to environment "Staging" (#2)')).toBeInTheDocument()
    expect(within(dialog).queryByText('Deploy a release to an environment.')).toBeNull()
  })

  it('rejectsWithoutAConfirmDialogAndHandlesErrorStatuses', async () => {
    api.rejectPlan.mockRejectedValueOnce(new ApiError('server words', 409, 409, {}))
    const onChanged = renderSection()

    fireEvent.click(screen.getByRole('button', { name: /Delete project Shop/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))

    expect(await screen.findByText(/already decided/)).toBeInTheDocument()
    expect(onChanged).toHaveBeenCalled()
  })

  it('opensOneConfirmDialogForADoubleClickOnApprove', async () => {
    renderSection()

    fireEvent.click(screen.getByRole('button', { name: /Delete project Shop/ }))
    const approve = screen.getByRole('button', { name: 'Approve' })
    fireEvent.click(approve)
    fireEvent.click(approve)

    await screen.findByRole('dialog')
    expect(document.querySelectorAll('.ant-modal-confirm')).toHaveLength(1)
  })

  it('tellsTheCallerWhichPlanWasDecided', async () => {
    api.approvePlan.mockResolvedValue(PLAN)
    const onDecided = vi.fn()
    renderSection([PLAN], vi.fn(), { onDecided })

    fireEvent.click(screen.getByRole('button', { name: /Delete project Shop/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await confirmOk()

    await waitFor(() => expect(onDecided).toHaveBeenCalledWith('p1', 'approve'))
  })

  it('rendersNothingWhenNoExternalApprovalsOrErrorExist', () => {
    const { container } = render(<PendingApprovalsSection items={[]} error={null} onChanged={vi.fn()} />)
    expect(container.firstChild).toBeNull()
  })
})

describe('usePendingApprovals', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    api.listPendingPlanApprovals.mockResolvedValue({ items: [PLAN], totalCount: 1 })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
  })

  it('readsOnOpenAndEveryFifteenSecondsAndStopsWhenClosed', async () => {
    const { result, rerender } = renderHook(({ active }) => usePendingApprovals(1, active), { initialProps: { active: true } })

    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(api.listPendingPlanApprovals).toHaveBeenCalledTimes(1)
    expect(api.listPendingPlanApprovals).toHaveBeenCalledWith(1, 50, { silentLoading: true })
    expect(result.current.items).toHaveLength(1)
    expect(result.current.loadedSpaceId).toBe(1)

    await act(async () => { await vi.advanceTimersByTimeAsync(APPROVALS_POLL_MS) })
    expect(api.listPendingPlanApprovals).toHaveBeenCalledTimes(2)

    rerender({ active: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(APPROVALS_POLL_MS * 3) })
    expect(api.listPendingPlanApprovals).toHaveBeenCalledTimes(2)
  })
})
