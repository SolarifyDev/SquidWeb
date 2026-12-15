import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as plans from 'pages/apis/planApproval'
import * as conversations from 'pages/apis/assistantConversation'
import { ApiError } from 'utils/request'
import ApprovalsTab from './ApprovalsTab'
import AssistantDrawer from './AssistantDrawer'
import { APPROVALS_POLL_MS, usePendingApprovals } from './usePendingApprovals'

vi.mock('pages/apis/planApproval', () => ({ listPendingPlanApprovals: vi.fn(), approvePlan: vi.fn(), rejectPlan: vi.fn() }))
vi.mock('pages/apis/assistantConversation', async (importOriginal) => ({ ...(await importOriginal<object>()), listAssistantConversations: vi.fn() }))
vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => false }) }))

const api = vi.mocked(plans)

function approval(planId: string, summary: string, expiresAt = new Date(Date.now() + 5 * 60000).toISOString()): plans.PlanApproval {
  return {
    planId, spaceId: 1, status: 1, expiresAt, createdDate: new Date().toISOString(),
    confirmation: {
      planId, risk: 3, expiresAt,
      operations: [{ ref: 'op1', operationId: 'DeleteProject', summary, risk: 3, details: ['Removes 2 releases'], riskReasons: [{ code: 'ProtectedEnvironment', environmentId: 4, environmentName: 'Production' }] }],
    },
  }
}

const PLAN = approval('p1', 'Delete project Shop')

function renderTab(onChanged = vi.fn(), items = [PLAN]) {
  render(<ApprovalsTab items={items} error={null} onChanged={onChanged} />)
  return onChanged
}

const confirmOk = async () => fireEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Approve' }))

describe('ApprovalsTab', () => {
  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('showsTheServerBuiltSummaryWithRiskExpiryAndOperations', () => {
    renderTab()

    const card = within(screen.getByTestId('approval-card'))
    expect(card.getByText('High risk')).toBeInTheDocument()
    expect(card.getByText('Delete project Shop')).toBeInTheDocument()
    expect(card.getByText('Removes 2 releases')).toBeInTheDocument()
    expect(card.getByText('Touches the protected environment Production')).toBeInTheDocument()
    expect(card.getByText(/[45]m \d\ds left/)).toBeInTheDocument()
  })

  it('approvesOnlyAfterTheConfirmDialog_ThenRefreshes', async () => {
    api.approvePlan.mockResolvedValue(PLAN)
    const onChanged = renderTab()

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(api.approvePlan).not.toHaveBeenCalled()
    expect(await screen.findByText(/The agent that asked can now apply exactly the operations on this card/)).toBeInTheDocument()

    await confirmOk()

    await waitFor(() => expect(api.approvePlan).toHaveBeenCalledWith('p1'))
    expect(screen.queryByText(/assistant/i)).toBeNull()
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(await screen.findByText(/Approved\./)).toBeInTheDocument()
  })

  it('rejectsWithoutAConfirmDialog', async () => {
    api.rejectPlan.mockResolvedValue(PLAN)
    const onChanged = renderTab()

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))

    await waitFor(() => expect(api.rejectPlan).toHaveBeenCalledWith('p1'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
  })

  it.each([
    [404, /no longer waiting/],
    [409, /already decided/],
    [410, /has expired/],
  ])('explainsAnAnswerOf%sAndRefreshesTheList', async (status, text) => {
    api.rejectPlan.mockRejectedValue(new ApiError('server words', status, status, {}))
    const onChanged = renderTab()

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))

    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(onChanged).toHaveBeenCalled()
  })

  it.each([
    [{ origin: 3, label: 'Squid assistant' }, 'Requested by Squid assistant'],
    [{ origin: 1, label: 'ci-agent' }, 'Requested by API key ci-agent'],
  ])('showsWhoAsked %#', (requester, text) => {
    renderTab(vi.fn(), [{ ...PLAN, requester }])

    expect(screen.getByText(text)).toBeInTheDocument()
  })

  it('showsNoRequesterLineForAPerson', () => {
    renderTab(vi.fn(), [{ ...PLAN, requester: { origin: 0, label: null } }])

    expect(screen.queryByText(/Requested by/)).toBeNull()
  })

  it('offersOpenConversationWhenTheRunsConversationIsKnown_AndOpensIt', () => {
    const onOpen = vi.fn()
    render(<ApprovalsTab items={[{ ...PLAN, runId: 'r9' }]} error={null} onChanged={vi.fn()} onOpenConversation={onOpen} conversationOfRun={(runId) => (runId === 'r9' ? 'c9' : undefined)} />)

    fireEvent.click(screen.getByRole('button', { name: 'Open conversation' }))

    expect(onOpen).toHaveBeenCalledWith('c9')
  })

  it('opensTheConversationTheServerNamesEvenIfItWasNeverOpenedInThisSession', () => {
    const onOpen = vi.fn()
    render(<ApprovalsTab items={[{ ...PLAN, runId: 'r7', conversationId: 'c7' }]} error={null} onChanged={vi.fn()} onOpenConversation={onOpen} conversationOfRun={() => undefined} />)

    fireEvent.click(screen.getByRole('button', { name: 'Open conversation' }))

    expect(onOpen).toHaveBeenCalledWith('c7')
  })

  it('hidesOpenConversationWhenThereIsNoRunOrItsConversationIsUnknown', () => {
    render(<ApprovalsTab items={[{ ...PLAN, runId: 'r9' }, { ...approval('p3', 'No run') }]} error={null} onChanged={vi.fn()} onOpenConversation={vi.fn()} conversationOfRun={() => undefined} />)

    expect(screen.queryByRole('button', { name: 'Open conversation' })).toBeNull()
  })

  it('marksAPlanPastItsExpiryAsExpired', () => {
    renderTab(vi.fn(), [approval('p2', 'Old plan', new Date(Date.now() - 1000).toISOString())])

    expect(screen.getByText('Expired')).toBeInTheDocument()
  })

  it('saysWhenNothingWaits', () => {
    renderTab(vi.fn(), [])

    expect(screen.getByText('Nothing is waiting for your approval.')).toBeInTheDocument()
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
    expect(result.current.items).toHaveLength(1)

    await act(async () => { await vi.advanceTimersByTimeAsync(APPROVALS_POLL_MS) })
    expect(api.listPendingPlanApprovals).toHaveBeenCalledTimes(2)

    rerender({ active: false })
    await act(async () => { await vi.advanceTimersByTimeAsync(APPROVALS_POLL_MS * 3) })
    expect(api.listPendingPlanApprovals).toHaveBeenCalledTimes(2)
  })
})

describe('AssistantDrawer approvals badge', () => {
  beforeEach(() => {
    vi.mocked(conversations.listAssistantConversations).mockResolvedValue({ items: [], totalCount: 0 })
  })

  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('showsHowManyPlansWait', async () => {
    api.listPendingPlanApprovals.mockResolvedValue({ items: [PLAN, approval('p2', 'Second')], totalCount: 2 })
    render(<MemoryRouter><AssistantDrawer open onClose={() => {}} /></MemoryRouter>)

    const tab = await screen.findByRole('tab', { name: /Approvals/ })

    await waitFor(() => expect(within(tab).getByText('2')).toBeInTheDocument())
    expect(api.listPendingPlanApprovals).toHaveBeenCalledWith(1)
  })
})

describe('ApprovalsTab decisions', () => {
  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('opensOneConfirmDialogForADoubleClickOnApprove', async () => {
    renderTab()
    const approve = screen.getByRole('button', { name: 'Approve' })

    fireEvent.click(approve)
    fireEvent.click(approve)

    await screen.findByRole('dialog')
    expect(document.querySelectorAll('.ant-modal-confirm')).toHaveLength(1)
  })

  it('showsTheServerFirstDetailsLineInTheConfirmDialogForGenericDeploySummary', async () => {
    const deployPlan: plans.PlanApproval = {
      planId: 'p-deploy',
      spaceId: 1,
      status: 1,
      expiresAt: new Date(Date.now() + 5 * 60000).toISOString(),
      createdDate: new Date().toISOString(),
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
    }
    renderTab(vi.fn(), [deployPlan])

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Deploy release 1.1.0 of project "Web Shop" (#1) to environment "Staging" (#2)')).toBeInTheDocument()
    expect(within(dialog).queryByText('Deploy a release to an environment.')).toBeNull()
  })

  it('tellsTheCallerWhichPlanWasDecided', async () => {
    api.approvePlan.mockResolvedValue(PLAN)
    const onDecided = vi.fn()
    render(<ApprovalsTab items={[PLAN]} error={null} onChanged={vi.fn()} onDecided={onDecided} />)

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await confirmOk()

    await waitFor(() => expect(onDecided).toHaveBeenCalledWith('p1', 'approve'))
  })
})
