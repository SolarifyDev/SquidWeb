import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Select } from 'antd'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as conversations from 'pages/apis/assistantConversation'
import * as plans from 'pages/apis/planApproval'
import { ApiError } from 'utils/request'
import AssistantDrawer from './AssistantDrawer'
import * as follow from './followRun'
import type { FollowRequest } from './followRun'
import type { RunEvent } from './runEvents'

vi.mock('pages/apis/assistantConversation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/assistantConversation')>()
  return { ...actual, listAssistantConversations: vi.fn(), createAssistantConversation: vi.fn(), getAssistantConversation: vi.fn(), sendAssistantMessage: vi.fn(), cancelAssistantRun: vi.fn(), deleteAssistantConversation: vi.fn() }
})
vi.mock('pages/apis/planApproval', () => ({ listPendingPlanApprovals: vi.fn(), approvePlan: vi.fn(), rejectPlan: vi.fn() }))
vi.mock('./followRun', () => ({ followRun: vi.fn() }))
const permissions = vi.hoisted(() => ({ admin: false }))
vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => permissions.admin }) }))

const api = vi.mocked(conversations)
const planApi = vi.mocked(plans)
const followRun = vi.mocked(follow.followRun)

const CONVERSATION: conversations.AssistantConversation = { id: 'c1', spaceId: 1, title: 'Hello', createdDate: '2026-12-15T10:00:00Z', updatedDate: '2026-12-15T10:00:00Z' }
const RUN: conversations.AssistantRun = { id: 'r1', conversationId: 'c1', status: 'Queued', createdDate: '2026-12-15T10:00:00Z' }
const userMessage = (seq: number, text: string): conversations.AssistantMessage => ({ seq, role: 'user', text, isError: false, createdDate: '2026-12-15T10:00:00Z' })
const assistantMessage = (seq: number, text: string): conversations.AssistantMessage => ({ seq, role: 'assistant', text, isError: false, createdDate: '2026-12-15T10:00:00Z' })

let request: FollowRequest
let seq = 0
const emit = (kind: string, payload: Record<string, unknown> = {}) => act(() => { request.onEvent({ seq: ++seq, kind, payload } as RunEvent) })

function renderDrawer(initialEntries: string[] = ['/']) {
  return render(<MemoryRouter initialEntries={initialEntries}><AssistantDrawer open onClose={() => {}} /></MemoryRouter>)
}

const box = () => screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement

async function sendMessage(text: string) {
  fireEvent.change(await screen.findByLabelText('Message to the assistant'), { target: { value: text } })
  fireEvent.keyDown(box(), { key: 'Enter' })
}

describe('AssistantDrawer chat', () => {
  beforeEach(() => {
    seq = 0
    permissions.admin = false
    api.listAssistantConversations.mockResolvedValue({ items: [], totalCount: 0 })
    api.createAssistantConversation.mockResolvedValue(CONVERSATION)
    api.sendAssistantMessage.mockResolvedValue({ message: userMessage(1, 'hi'), run: RUN })
    api.getAssistantConversation.mockResolvedValue({ ...CONVERSATION, messages: [userMessage(1, 'hi'), assistantMessage(2, 'Hello **there**')] })
    api.cancelAssistantRun.mockResolvedValue({ ...RUN, status: 'Cancelling' })
    planApi.listPendingPlanApprovals.mockResolvedValue({ items: [], totalCount: 0 })
    followRun.mockImplementation((req) => { request = req; return new Promise(() => {}) })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('sendsOnEnterButNotOnShiftEnter', async () => {
    renderDrawer()
    fireEvent.change(await screen.findByLabelText('Message to the assistant'), { target: { value: 'hi' } })

    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true })
    expect(api.sendAssistantMessage).not.toHaveBeenCalled()

    fireEvent.keyDown(box(), { key: 'Enter' })
    await waitFor(() => expect(api.sendAssistantMessage).toHaveBeenCalledWith('c1', 'hi'))
    expect(api.createAssistantConversation).toHaveBeenCalledWith(1)
  })

  it('disablesTheInputWhileARunIsActiveAndShowsStop', async () => {
    renderDrawer()
    await sendMessage('hi')

    await waitFor(() => expect(box()).toBeDisabled())
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  })

  it('stopCancelsTheActiveRun', async () => {
    renderDrawer()
    await sendMessage('hi')

    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }))

    await waitFor(() => expect(api.cancelAssistantRun).toHaveBeenCalledWith('c1', 'r1'))
  })

  it('rendersStreamedMarkdownAndToolRows_ThenReadsTheSavedConversationAtTheEnd', async () => {
    renderDrawer()
    await sendMessage('hi')
    await waitFor(() => expect(followRun).toHaveBeenCalled())

    await emit('text.delta', { text: 'Checking **now**' })
    expect((await screen.findByText('now')).tagName).toBe('STRONG')

    await emit('tool.started', { id: 't1', name: 'list_projects' })
    await emit('tool.finished', { id: 't1', name: 'list_projects', isError: false, preview: '3 projects' })
    const row = screen.getByTestId('tool-row')
    expect(within(row).getByText('list_projects')).toBeInTheDocument()
    expect(within(row).getByText('ok')).toBeInTheDocument()
  })

  it('dropsTheUnfinishedTurnOnRunResumedButKeepsTheEarlierOne', async () => {
    // The first turn is saved when it completes, so the conversation read again then holds it.
    api.getAssistantConversation.mockResolvedValue({ ...CONVERSATION, messages: [userMessage(1, 'hi'), assistantMessage(2, 'first turn')] })
    renderDrawer()
    await sendMessage('hi')
    await waitFor(() => expect(followRun).toHaveBeenCalled())

    await emit('text.delta', { text: 'first turn' })
    await emit('turn.completed', { turn: 1 })
    await emit('text.delta', { text: 'half of the second' })
    expect(await screen.findByText('half of the second')).toBeInTheDocument()

    await emit('run.resumed', { attempt: 2 })
    await emit('text.delta', { text: 'second again' })

    expect(screen.queryByText('half of the second')).toBeNull()
    expect(screen.getByText('second again')).toBeInTheDocument()
    expect(screen.getAllByText('first turn')).toHaveLength(1)
  })

  it('showsAFriendlyMessageForAFailedRun', async () => {
    renderDrawer()
    await sendMessage('hi')
    await waitFor(() => expect(followRun).toHaveBeenCalled())

    await emit('run.failed', { kind: 'ModelRateLimited', message: 'x' })

    expect(await screen.findByText(/limiting requests/)).toBeInTheDocument()
  })

  it('enablesTheInputAgainAfterTheRunFinishes', async () => {
    followRun.mockImplementation(async (req) => { request = req; await Promise.resolve(); return { kind: 'finished' } })
    renderDrawer()
    await sendMessage('hi')

    await waitFor(() => expect(api.getAssistantConversation).toHaveBeenCalledWith('c1'))
    await waitFor(() => expect(box()).not.toBeDisabled())
    expect(await screen.findByText('there')).toBeInTheDocument()
  })

  it('readsTheConversationOnceWhenTheLastTurnCompletesAndTheRunFinishes', async () => {
    let finish: (outcome: follow.FollowOutcome) => void = () => {}
    followRun.mockImplementation((req) => { request = req; return new Promise((resolve) => { finish = resolve }) })
    renderDrawer()
    await sendMessage('hi')
    await waitFor(() => expect(followRun).toHaveBeenCalled())

    await emit('text.delta', { text: 'done' })
    await emit('turn.completed', { turn: 1 })
    await emit('run.finished', { status: 'Completed' })
    await act(async () => { finish({ kind: 'finished' }) })

    await waitFor(() => expect(box()).not.toBeDisabled())
    expect(api.getAssistantConversation).toHaveBeenCalledTimes(1)
  })

  it('keepsAStoppedAnswerOnScreenWithAStoppedMarker', async () => {
    let finish: (outcome: follow.FollowOutcome) => void = () => {}
    followRun.mockImplementation((req) => { request = req; return new Promise((resolve) => { finish = resolve }) })
    api.getAssistantConversation.mockResolvedValue({ ...CONVERSATION, messages: [userMessage(1, 'hi')] })
    renderDrawer()
    await sendMessage('hi')
    await waitFor(() => expect(followRun).toHaveBeenCalled())

    await emit('text.delta', { text: 'a partial answer' })
    await emit('run.finished', { status: 'Cancelled' })
    await act(async () => { finish({ kind: 'finished' }) })

    expect(await screen.findByTestId('end-stopped')).toHaveTextContent('Stopped')
    expect(screen.getByText('a partial answer')).toBeInTheDocument()
  })

  it('marksAFailedRunInTheSameWay', async () => {
    renderDrawer()
    await sendMessage('hi')
    await waitFor(() => expect(followRun).toHaveBeenCalled())

    await emit('run.failed', { kind: 'ModelUnreachable' })

    expect(await screen.findByTestId('end-failed')).toHaveTextContent(/could not be reached/)
  })

  it('labelsToolsReadablyWithTheRawNameOnExpand', async () => {
    renderDrawer()
    await sendMessage('hi')
    await waitFor(() => expect(followRun).toHaveBeenCalled())

    await emit('tool.started', { id: 't1', name: 'squid_list_environments' })

    const row = screen.getByTestId('tool-row')
    expect(within(row).getByText('List environments')).toBeInTheDocument()
    expect(within(row).getByText('squid_list_environments')).toBeInTheDocument()
  })

  it('usesAShortPlaceholderWithTheKeyHintBelow', async () => {
    renderDrawer()

    expect((await screen.findByLabelText('Message to the assistant')).getAttribute('placeholder')).toBe('Ask the assistant…')
    expect(screen.getByText('Enter to send · Shift+Enter for a new line')).toBeInTheDocument()
  })

  it('tellsAnAdminWhereToTurnTheAssistantOnWhenItIsOff', async () => {
    permissions.admin = true
    api.sendAssistantMessage.mockRejectedValue(new ApiError('server words', 409, 409, { errorKind: 'AssistantNotEnabled' }))
    renderDrawer()
    await sendMessage('hi')

    expect(await screen.findByText('The assistant is turned off on this Squid instance.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open AI Agent settings' })).toHaveAttribute('href', '/Spaces-1/settings/ai-agent')
    expect(box().value).toBe('hi')
  })

  it('showsNoSettingsLinkToSomeoneWhoIsNotAnAdmin', async () => {
    api.sendAssistantMessage.mockRejectedValue(new ApiError('server words', 409, 409, { errorKind: 'AssistantNotEnabled' }))
    renderDrawer()
    await sendMessage('hi')

    await screen.findByText('The assistant is turned off on this Squid instance.')
    expect(screen.queryByRole('link', { name: 'Open AI Agent settings' })).toBeNull()
  })

  it('explainsWhenTheSessionIsNotInteractive', async () => {
    api.sendAssistantMessage.mockRejectedValue(new ApiError('nope', 403, 403, { errorKind: 'InteractiveSessionRequired' }))
    renderDrawer()
    await sendMessage('hi')

    expect(await screen.findByText(/signed in to Squid yourself/)).toBeInTheDocument()
  })

  it('opensAConversationWithARunInProgressAndJoinsItsStream', async () => {
    api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 1 })
    api.getAssistantConversation.mockResolvedValue({ ...CONVERSATION, messages: [userMessage(1, 'hi')], activeRun: RUN })
    renderDrawer()

    fireEvent.click(await screen.findByRole('button', { name: 'Conversations' }))
    fireEvent.click(await within(screen.getByTestId('conversation-sidebar')).findByText('Hello'))

    await waitFor(() => expect(followRun).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'c1', runId: 'r1', after: 0 })))
    await waitFor(() => expect(box()).toBeDisabled())
  })

  describe('inline approval', () => {
    const confirmation = { planId: 'p1', risk: 'High', expiresAt: new Date(Date.now() + 600000).toISOString(), operations: [{ ref: 'a', operationId: 'CreateDeployment', summary: 'Deploy release 1.2 to Production' }] }
    const request = () => emit('approval.requested', { planId: 'p1', toolCallId: 'call-1', expiresAt: confirmation.expiresAt, confirmation })

    async function startAwaiting() {
      // The turn that asked to apply is saved with a placeholder result for its call.
      api.getAssistantConversation.mockResolvedValue({ ...CONVERSATION, messages: [userMessage(1, 'deploy 1.2'), { seq: 2, role: 'assistant', text: '', toolCalls: [{ id: 'call-1', name: 'squid_apply_plan' }], isError: false, createdDate: '' }, { seq: 3, role: 'tool', toolCallId: 'call-1', text: 'Waiting for the person to approve', isError: false, createdDate: '' }] })
      renderDrawer()
      await sendMessage('deploy 1.2')
      await waitFor(() => expect(followRun).toHaveBeenCalled())
      await emit('turn.completed', { turn: 1 })
      await request()
    }

    it('showsTheServerBuiltCardInTheThreadAndWaitsInTheComposer', async () => {
      await startAwaiting()

      const card = within(await screen.findByTestId('approval-card'))
      expect(card.getByText('Deploy release 1.2 to Production')).toBeInTheDocument()
      expect(screen.getAllByText('Waiting for your approval').length).toBeGreaterThanOrEqual(1)
      expect(screen.getByTestId('composer-status')).toHaveTextContent('Waiting for your approval')
      expect(within((await screen.findAllByTestId('tool-row'))[0]).getByText('waiting for approval')).toBeInTheDocument()
      expect(box().placeholder).toBe('Waiting for your approval')
      expect(box()).toBeDisabled()
      expect(screen.queryByText('The assistant is working...')).toBeNull()
    })

    it('hasNoApprovalsTabAndHandlesExternalApprovalsInTheConversationSidebar', async () => {
      planApi.approvePlan.mockResolvedValue({} as never)
      const externalPlan: plans.PlanApproval = {
        planId: 'p-ext',
        spaceId: 1,
        status: 1,
        expiresAt: confirmation.expiresAt,
        createdDate: new Date().toISOString(),
        requester: { origin: 1, label: 'claude-code' },
        confirmation: {
          planId: 'p-ext',
          risk: 'High',
          expiresAt: confirmation.expiresAt,
          operations: [{ ref: 'a', operationId: 'CreateDeployment', summary: 'Deploy Web Shop 2.0 to Staging' }],
        },
      }
      planApi.listPendingPlanApprovals.mockResolvedValue({ items: [externalPlan], totalCount: 1 })
      renderDrawer()

      expect(screen.queryByRole('tab', { name: /Approvals/ })).toBeNull()
      expect(await screen.findByTestId('sidebar-attention-dot')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Conversations' }))
      expect(await screen.findByText('Waiting for you (1)')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /Deploy Web Shop 2\.0 to Staging/ }))
      const sidebar = within(screen.getByTestId('conversation-sidebar'))
      expect(within(sidebar.getByTestId('approval-card')).getByText('Requested by API key claude-code')).toBeInTheDocument()

      fireEvent.click(sidebar.getByRole('button', { name: 'Approve' }))
      fireEvent.click(within(document.querySelector('.ant-modal-confirm') as HTMLElement).getByRole('button', { name: 'Approve' }))
      await waitFor(() => expect(planApi.approvePlan).toHaveBeenCalledWith('p-ext'))
    })

    it('approvingAfterConfirmCollapsesTheCardToAnOutcomeLine_ThenTheResumedTurnContinues', async () => {
      planApi.approvePlan.mockResolvedValue({} as never)
      await startAwaiting()

      fireEvent.click(within(await screen.findByTestId('approval-card')).getByRole('button', { name: 'Approve' }))
      expect(planApi.approvePlan).not.toHaveBeenCalled()
      await screen.findAllByText('Approve this plan?')
      fireEvent.click(within(document.querySelector('.ant-modal-confirm') as HTMLElement).getByRole('button', { name: 'Approve' }))

      expect(await screen.findByText('Approved — deploying…')).toBeInTheDocument()
      expect(planApi.approvePlan).toHaveBeenCalledWith('p1')
      expect(screen.queryByTestId('approval-card')).toBeNull()

      await emit('run.resumed', { attempt: 2 })
      await emit('approval.decided', { planId: 'p1', outcome: 'approved' })
      await emit('approval.decided', { planId: 'p1', outcome: 'approved' })
      await emit('tool.finished', { id: 'call-1', name: 'squid_apply_plan', isError: false, preview: 'Deployed' })
      await emit('text.delta', { text: 'Deployment started.' })

      expect(screen.getAllByText('Approved — deploying…')).toHaveLength(1)
      expect(screen.getByText('Deployment started.')).toBeInTheDocument()

      await emit('run.finished', { status: 'Completed' })

      expect(await screen.findByText('Approved')).toBeInTheDocument()
      expect(screen.queryByText('Approved — deploying…')).toBeNull()
    })

    it('rejectingShowsRejected', async () => {
      planApi.rejectPlan.mockResolvedValue({} as never)
      await startAwaiting()

      fireEvent.click(within(await screen.findByTestId('approval-card')).getByRole('button', { name: 'Reject' }))

      expect(await screen.findByText('Rejected')).toBeInTheDocument()
      expect(planApi.rejectPlan).toHaveBeenCalledWith('p1')
    })

    it('showsExpiredWhenTheServerSaysSo', async () => {
      await startAwaiting()

      await emit('approval.decided', { planId: 'p1', outcome: 'expired' })

      expect(await screen.findByTestId('approval-outcome')).toHaveTextContent('Expired')
    })

    it('stopWhileAwaitingCancelsTheRun_AndTheCardEndsAsNotDecided', async () => {
      await startAwaiting()

      fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
      await waitFor(() => expect(api.cancelAssistantRun).toHaveBeenCalledWith('c1', 'r1'))

      await emit('run.finished', { status: 'Cancelled' })

      expect(await screen.findByTestId('approval-outcome')).toHaveTextContent('Not decided: the run was stopped')
    })

    it('bringsTheCardBackWhenAConversationWhoseRunAwaitsApprovalIsReopened', async () => {
      api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 1 })
      api.getAssistantConversation.mockResolvedValue({ ...CONVERSATION, messages: [userMessage(1, 'deploy 1.2')], activeRun: { ...RUN, status: 'AwaitingApproval' } })
      renderDrawer()

      fireEvent.click(await screen.findByRole('button', { name: 'Conversations' }))
      fireEvent.click(await within(screen.getByTestId('conversation-sidebar')).findByText('Hello'))

      // The run is joined from its first event; the stream replays the request, so the card needs no other source.
      await waitFor(() => expect(followRun).toHaveBeenCalledWith(expect.objectContaining({ runId: 'r1', after: 0 })))
      await emit('text.delta', { text: 'Preparing' })
      await emit('turn.completed', { turn: 1 })
      await request()

      expect(await screen.findByTestId('approval-card')).toBeInTheDocument()
      expect(box().placeholder).toBe('Waiting for your approval')
    })

    it('togglesPlanDetailsInlineWithNoTabSwitchingWhenDeciding', async () => {
      planApi.approvePlan.mockResolvedValue({} as never)
      await startAwaiting()

      const card = within(await screen.findByTestId('approval-card'))
      expect(screen.queryByTestId('approval-plan-details')).toBeNull()
      expect(screen.queryByRole('tab')).toBeNull()

      fireEvent.click(card.getByRole('button', { name: /Show plan details/ }))
      expect(await screen.findByTestId('approval-plan-details')).toHaveTextContent('p1')
      expect(screen.getByTestId('approval-plan-details')).toHaveTextContent('CreateDeployment')

      fireEvent.click(card.getByRole('button', { name: 'Approve' }))
      fireEvent.click(within(document.querySelector('.ant-modal-confirm') as HTMLElement).getByRole('button', { name: 'Approve' }))

      await waitFor(() => expect(planApi.approvePlan).toHaveBeenCalledWith('p1'))
      expect(await screen.findByText('Approved — deploying…')).toBeInTheDocument()
    })

    it('marksApplyToolRejectedInsteadOfOkWhenRejected', async () => {
      planApi.rejectPlan.mockResolvedValue({} as never)
      await startAwaiting()

      fireEvent.click(within(await screen.findByTestId('approval-card')).getByRole('button', { name: 'Reject' }))
      await screen.findByText('Rejected')
      await emit('tool.finished', { id: 'call-1', name: 'squid_apply_plan', isError: false, preview: 'The person rejected this plan' })

      const row = (await screen.findAllByTestId('tool-row'))[0]
      expect(within(row).getByText('rejected')).toBeInTheDocument()
      expect(within(row).queryByText('ok')).toBeNull()
    })
  })

  describe('smart chat UX: context, suggestions, badges, retry and auto-reopen', () => {
    it('showsProjectContextChip_IncludesItVisiblyWhenSent_AndAllowsRemovingIt', async () => {
      renderDrawer(['/Spaces-1/projects/web-shop/deployments'])

      const chip = await screen.findByTestId('context-chip')
      expect(chip).toHaveTextContent('Web Shop')

      await sendMessage('What is failing?')
      await waitFor(() => expect(api.sendAssistantMessage).toHaveBeenCalledWith('c1', '[Context: Project "Web Shop"] What is failing?'))
    })

    it('skipsContextPrefixOnceTheUserRemovesTheContextChip', async () => {
      renderDrawer(['/Spaces-1/projects/web-shop/deployments'])

      await screen.findByTestId('context-chip')
      fireEvent.click(screen.getByRole('button', { name: 'Remove page context' }))
      expect(screen.queryByTestId('context-chip')).toBeNull()
      expect(screen.getByTestId('restore-context')).toHaveTextContent('Attach Web Shop')

      await sendMessage('What is failing?')
      await waitFor(() => expect(api.sendAssistantMessage).toHaveBeenCalledWith('c1', 'What is failing?'))
    })

    it('showsPageSpecificStarterPromptsAndSendsOnClick', async () => {
      renderDrawer(['/Spaces-1/projects/web-shop/deployments'])

      const startersEl = await screen.findByTestId('starter-prompts')
      expect(startersEl.querySelectorAll('[title]')).toHaveLength(0)
      const starters = within(startersEl)
      fireEvent.click(starters.getByRole('button', { name: /What's deployed where for Web Shop/i }))

      await waitFor(() => expect(api.sendAssistantMessage).toHaveBeenCalledWith('c1', "What's deployed where for Web Shop?"))
    })

    it('showsContextualFollowUpChipsAfterAnAnswerAndSendsOnClick', async () => {
      let finish!: (outcome: follow.FollowOutcome) => void
      followRun
        .mockImplementationOnce((req) => { request = req; return new Promise((resolve) => { finish = resolve }) })
        .mockImplementationOnce((req) => { request = req; return new Promise(() => {}) })
      api.sendAssistantMessage
        .mockResolvedValueOnce({ message: userMessage(1, 'list envs'), run: RUN })
        .mockResolvedValueOnce({ message: userMessage(5, 'Show recent deployments'), run: { ...RUN, id: 'r2' } })
      api.getAssistantConversation.mockResolvedValue({
        ...CONVERSATION,
        messages: [
          userMessage(1, 'list envs'),
          { seq: 2, role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'squid_list_environments' }], isError: false, createdDate: '' },
          { seq: 3, role: 'tool', toolCallId: 't1', text: '{"items":[{"name":"Development"}]}', isError: false, createdDate: '' },
          assistantMessage(4, 'There is 1 environment.'),
        ],
      })
      renderDrawer()
      await sendMessage('list envs')
      await waitFor(() => expect(followRun).toHaveBeenCalledTimes(1))
      await emit('run.finished', { status: 'Completed' })
      await act(async () => { finish({ kind: 'finished' }) })

      const chipsEl = await screen.findByTestId('suggestion-chips')
      expect(chipsEl.querySelectorAll('[title]')).toHaveLength(0)
      const chips = within(chipsEl)
      fireEvent.click(chips.getByRole('button', { name: 'Show recent deployments' }))

      await waitFor(() => expect(api.sendAssistantMessage).toHaveBeenLastCalledWith('c1', 'Show recent deployments'))
    })

    it('showsStatusBadgesInTheConversationListForRunningAndAwaitingApproval', async () => {
      const convRunning = { ...CONVERSATION, id: 'c-run', title: 'Running chat', activeRunStatus: 'Running' as const }
      const convWaiting = { ...CONVERSATION, id: 'c-wait', title: 'Approval chat', activeRunStatus: 'AwaitingApproval' as const }
      api.listAssistantConversations.mockResolvedValue({ items: [convRunning, convWaiting], totalCount: 2 })
      api.getAssistantConversation.mockImplementation(async (id) => ({
        ...(id === 'c-wait' ? convWaiting : convRunning),
        messages: [userMessage(1, 'hi')],
      }))
      renderDrawer()

      fireEvent.click(await screen.findByRole('button', { name: 'Conversations' }))

      expect(await screen.findByTestId('conv-status-awaiting')).toHaveTextContent('Needs approval')
      expect(await screen.findByTestId('conv-status-running')).toHaveTextContent('Running')
    })

    it('offersRetryAfterAFailedRun', async () => {
      let finish!: (outcome: follow.FollowOutcome) => void
      followRun
        .mockImplementationOnce((req) => { request = req; return new Promise((resolve) => { finish = resolve }) })
        .mockImplementationOnce((req) => { request = req; return new Promise(() => {}) })
      api.sendAssistantMessage
        .mockResolvedValueOnce({ message: userMessage(1, 'check status'), run: RUN })
        .mockResolvedValueOnce({ message: userMessage(2, 'check status'), run: { ...RUN, id: 'r2' } })
      api.getAssistantConversation.mockResolvedValue({ ...CONVERSATION, messages: [userMessage(1, 'check status')] })
      renderDrawer()
      await sendMessage('check status')
      await waitFor(() => expect(followRun).toHaveBeenCalledTimes(1))

      await emit('run.failed', { kind: 'ModelUnreachable' })
      await emit('run.finished', { status: 'Failed' })
      await act(async () => { finish({ kind: 'finished' }) })

      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))

      await waitFor(() => expect(api.sendAssistantMessage).toHaveBeenCalledTimes(2))
      expect(api.sendAssistantMessage).toHaveBeenLastCalledWith('c1', 'check status')
    })

    it('showsStoppedAndRetryWithoutFollowUpChipsWhenReopeningACancelledRun', async () => {
      let finish!: (outcome: follow.FollowOutcome) => void
      followRun.mockImplementationOnce((req) => { request = req; return new Promise((resolve) => { finish = resolve }) })
      const secondConv: conversations.AssistantConversation = { ...CONVERSATION, id: 'c2', title: 'Other chat' }
      api.listAssistantConversations.mockResolvedValue({ items: [secondConv], totalCount: 1 })
      api.createAssistantConversation.mockResolvedValue(CONVERSATION)
      api.sendAssistantMessage.mockResolvedValueOnce({ message: userMessage(1, 'list targets'), run: RUN })
      api.getAssistantConversation.mockImplementation(async (id) => (
        id === 'c1'
          ? {
              ...CONVERSATION,
              activeRun: null,
              messages: [
                userMessage(1, 'list targets'),
                { seq: 2, role: 'assistant', text: '', toolCalls: [{ id: 't1', name: 'squid_list_targets' }], isError: false, createdDate: '' },
                { seq: 3, role: 'tool', toolCallId: 't1', text: '{"items":[]}', isError: false, createdDate: '' },
              ],
            }
          : { ...secondConv, messages: [userMessage(1, 'other'), assistantMessage(2, 'done')] }
      ))
      renderDrawer()
      await waitFor(() => expect(api.getAssistantConversation).toHaveBeenCalledWith('c2'))

      fireEvent.click(screen.getByRole('button', { name: 'New conversation' }))
      await sendMessage('list targets')
      await waitFor(() => expect(followRun).toHaveBeenCalledTimes(1))

      await emit('run.finished', { status: 'Cancelled' })
      await act(async () => { finish({ kind: 'finished' }) })
      expect(await screen.findByTestId('end-stopped')).toHaveTextContent('Stopped')

      // Switch to c2, then back to c1: Stopped + Retry must return with no follow-up chips.
      fireEvent.click(screen.getByRole('button', { name: 'Conversations' }))
      fireEvent.click(await within(screen.getByTestId('conversation-sidebar')).findByText('Other chat'))
      await screen.findByText('done')

      fireEvent.click(screen.getByRole('button', { name: 'Conversations' }))
      fireEvent.click(await within(screen.getByTestId('conversation-sidebar')).findByText('Hello'))

      expect(await screen.findByTestId('end-stopped')).toHaveTextContent('Stopped')
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
      expect(screen.queryByTestId('suggestion-chips')).toBeNull()
    })

    it('handlesLayeredEscape_EnginePopoverThenOverlaySidebarThenDrawer', async () => {
      const onClose = vi.fn()
      api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 1 })
      render(<MemoryRouter><AssistantDrawer open onClose={onClose} /></MemoryRouter>)

      const engineTrigger = await screen.findByTestId('engine-picker')
      fireEvent.click(engineTrigger)
      const menu = await screen.findByRole('menu', { name: 'Agent engine' })

      // First Esc fired on a real element inside the drawer closes ONLY the engine popover; drawer stays open.
      fireEvent.keyDown(within(menu).getByRole('menuitemradio', { name: /Built-in/ }), { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      await waitFor(() => expect(screen.queryByRole('menu', { name: 'Agent engine' })).toBeNull())
      expect(onClose).not.toHaveBeenCalled()

      // Open overlay sidebar; Esc fired on a real button inside the sidebar closes ONLY the sidebar
      // (removing `keyboard={false}` from AntD Drawer makes rc-drawer's bubble handler call onClose here).
      const toggle = screen.getByRole('button', { name: 'Conversations' })
      fireEvent.click(toggle)
      const sidebar = await screen.findByTestId('conversation-sidebar')
      const sidebarBtn = within(sidebar).getByRole('button', { name: /New conversation/ })

      fireEvent.keyDown(sidebarBtn, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      await waitFor(() => expect(screen.queryByTestId('conversation-sidebar')).toBeNull())
      expect(onClose).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(toggle)

      // Next Esc fired on the focused toggle inside the drawer closes the drawer.
      fireEvent.keyDown(toggle, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('scopesEscapeToDrawerAndIgnoresPageInputsAntdSelectAndImeComposing', async () => {
      const onClose = vi.fn()
      api.listAssistantConversations.mockResolvedValue({ items: [], totalCount: 0 })
      render(
        <MemoryRouter>
          <div>
            <input aria-label="Page filter input" />
            <Select
              aria-label="Page environment select"
              defaultOpen
              options={[{ value: 'dev', label: 'Development' }, { value: 'prod', label: 'Production' }]}
            />
          </div>
          <AssistantDrawer open onClose={onClose} />
        </MemoryRouter>,
      )

      const composer = await screen.findByLabelText('Message to the assistant')

      // 1. Esc inside a page input outside the drawer must NOT close the drawer.
      const pageInput = screen.getByLabelText('Page filter input')
      pageInput.focus()
      fireEvent.keyDown(pageInput, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      expect(onClose).not.toHaveBeenCalled()

      // 2. Esc inside an open AntD Select on the page must NOT close the drawer.
      const selectCombo = screen.getByRole('combobox')
      selectCombo.focus()
      fireEvent.keyDown(selectCombo, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      expect(onClose).not.toHaveBeenCalled()

      // 3. Esc while composing with an IME (isComposing or legacy keyCode 229) inside the drawer must NOT close it.
      composer.focus()
      const imeEsc = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true, isComposing: true })
      composer.dispatchEvent(imeEsc)
      expect(onClose).not.toHaveBeenCalled()

      fireEvent.keyDown(composer, { key: 'Escape', code: 'Escape', keyCode: 229, which: 229, isComposing: false })
      expect(onClose).not.toHaveBeenCalled()

      // 4. Esc on document.body while focus was last outside the drawer must NOT close the drawer.
      pageInput.focus()
      pageInput.blur()
      fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      expect(onClose).not.toHaveBeenCalled()

      // 5. Plain Esc inside the drawer closes it.
      composer.focus()
      fireEvent.keyDown(composer, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('closesDrawerOnBodyEscapeWhenLastFocusWasInsideDrawerButNotAfterPageFocus', async () => {
      const onClose = vi.fn()
      api.listAssistantConversations.mockResolvedValue({ items: [], totalCount: 0 })
      render(
        <MemoryRouter>
          <input aria-label="External page field" />
          <AssistantDrawer open onClose={onClose} />
        </MemoryRouter>,
      )

      const composer = await screen.findByLabelText('Message to the assistant')
      const pageInput = screen.getByLabelText('External page field')

      // Focusing a page input and then dropping focus to body: Esc on body must NOT close the drawer.
      pageInput.focus()
      pageInput.blur()
      expect(document.activeElement).toBe(document.body)
      fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      expect(onClose).not.toHaveBeenCalled()

      // Focusing inside the drawer and then dropping focus to body (e.g. composer disabled after send): Esc on body MUST close.
      composer.focus()
      composer.blur()
      expect(document.activeElement).toBe(document.body)
      fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('preservesBodyEscapeWhenParentRerendersWithANewOnCloseReference', async () => {
      const firstClose = vi.fn()
      const secondClose = vi.fn()
      api.listAssistantConversations.mockResolvedValue({ items: [], totalCount: 0 })

      const { rerender } = render(<MemoryRouter><AssistantDrawer open onClose={firstClose} /></MemoryRouter>)
      const composer = await screen.findByLabelText('Message to the assistant')
      composer.focus()
      composer.blur()
      expect(document.activeElement).toBe(document.body)

      // Parent re-renders with an inline arrow onClose while focus is on <body>.
      rerender(<MemoryRouter><AssistantDrawer open onClose={secondClose} /></MemoryRouter>)

      fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      expect(firstClose).not.toHaveBeenCalled()
      expect(secondClose).toHaveBeenCalledTimes(1)
    })

    it('ignoresEscapeWhileAnAntdModalIsVisible', async () => {
      const onClose = vi.fn()
      api.listAssistantConversations.mockResolvedValue({ items: [], totalCount: 0 })
      render(<MemoryRouter><AssistantDrawer open onClose={onClose} /></MemoryRouter>)

      const composer = await screen.findByLabelText('Message to the assistant')
      composer.focus()

      const modalWrap = document.createElement('div')
      modalWrap.className = 'ant-modal-wrap'
      document.body.appendChild(modalWrap)

      fireEvent.keyDown(composer, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      expect(onClose).not.toHaveBeenCalled()

      modalWrap.style.display = 'none'
      fireEvent.keyDown(composer, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
      expect(onClose).toHaveBeenCalledTimes(1)
      modalWrap.remove()
    })

    it('focusesComposerAfterSelectingAConversationThatLoadsIn150ms', async () => {
      vi.useFakeTimers()
      const c2: conversations.AssistantConversation = { ...CONVERSATION, id: 'c2', title: 'Slow conversation' }
      api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION, c2], totalCount: 2 })
      api.getAssistantConversation.mockImplementation((id) => new Promise((resolve) => {
        setTimeout(() => {
          resolve({ ...(id === 'c2' ? c2 : CONVERSATION), messages: [userMessage(1, 'hi'), assistantMessage(2, 'done')] })
        }, 150)
      }))

      renderDrawer()
      await act(async () => { await vi.advanceTimersByTimeAsync(200) })

      fireEvent.click(screen.getByRole('button', { name: 'Conversations' }))
      fireEvent.click(within(screen.getByTestId('conversation-sidebar')).getByText('Slow conversation'))

      // Advance past the 150ms response (well past 2 animation frames).
      await act(async () => { await vi.advanceTimersByTimeAsync(200) })
      expect(document.activeElement).toBe(box())
    })

    it('doesNotStealFocusIfPersonFocusedAPageInputWhileConversationWasLoading', async () => {
      vi.useFakeTimers()
      const c2: conversations.AssistantConversation = { ...CONVERSATION, id: 'c2', title: 'Slow conversation' }
      api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION, c2], totalCount: 2 })
      api.getAssistantConversation.mockImplementation((id) => new Promise((resolve) => {
        setTimeout(() => {
          resolve({ ...(id === 'c2' ? c2 : CONVERSATION), messages: [userMessage(1, 'hi'), assistantMessage(2, 'done')] })
        }, 150)
      }))

      render(
        <MemoryRouter>
          <input aria-label="External filter" />
          <AssistantDrawer open onClose={() => {}} />
        </MemoryRouter>,
      )
      await act(async () => { await vi.advanceTimersByTimeAsync(200) })

      fireEvent.click(screen.getByRole('button', { name: 'Conversations' }))
      fireEvent.click(within(screen.getByTestId('conversation-sidebar')).getByText('Slow conversation'))

      // User clicks into a page input while the conversation is still loading.
      await act(async () => { await vi.advanceTimersByTimeAsync(50) })
      const pageInput = screen.getByLabelText('External filter')
      pageInput.focus()
      expect(document.activeElement).toBe(pageInput)

      await act(async () => { await vi.advanceTimersByTimeAsync(200) })
      expect(document.activeElement).toBe(pageInput)
    })

    it('focusesComposerAfterSelectingAConversationFromOverlaySidebar', async () => {
      api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 1 })
      renderDrawer()

      const toggle = await screen.findByRole('button', { name: 'Conversations' })
      fireEvent.click(toggle)
      expect(await screen.findByTestId('conversation-sidebar')).toBeInTheDocument()

      fireEvent.click(await within(screen.getByTestId('conversation-sidebar')).findByText('Hello'))
      await waitFor(() => expect(screen.queryByTestId('conversation-sidebar')).toBeNull())
      await waitFor(() => expect(document.activeElement).toBe(box()))
    })

    it('showsNoTooltipOnSidebarToggleEvenAfterHoveringPastTooltipDelay', async () => {
      vi.useFakeTimers()
      api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 1 })
      renderDrawer()
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })

      const toggle = screen.getByRole('button', { name: 'Conversations' })
      fireEvent.mouseEnter(toggle)
      fireEvent.mouseOver(toggle)
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })

      expect(document.querySelector('.ant-tooltip')).toBeNull()
      expect(document.querySelector('[role="tooltip"]')).toBeNull()

      fireEvent.click(toggle)
      fireEvent.mouseEnter(toggle)
      fireEvent.mouseOver(toggle)
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })

      expect(document.querySelector('.ant-tooltip')).toBeNull()
      expect(screen.queryByText('Hide conversations')).toBeNull()
    })

    it('showsNoTooltipOrTitleAroundComposerControlsEvenWhileLoading', async () => {
      vi.useFakeTimers()
      let resolveDetail!: (value: conversations.AssistantConversationDetail) => void
      api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 1 })
      api.getAssistantConversation.mockImplementation(() => new Promise((resolve) => { resolveDetail = resolve }))

      renderDrawer(['/Spaces-1/projects/web-shop/deployments'])
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })

      const sendBtn = screen.getByRole('button', { name: 'Send' })
      expect(sendBtn).toBeDisabled()
      expect(box()).toHaveAttribute('placeholder', 'Loading conversation…')

      const dock = document.querySelector('.sq-asst-composer-dock') as HTMLElement
      expect(dock).not.toBeNull()
      expect(dock.querySelectorAll('[title]')).toHaveLength(0)

      for (const target of [
        sendBtn,
        screen.getByTestId('engine-picker'),
        box(),
        ...dock.querySelectorAll('button'),
      ]) {
        fireEvent.mouseEnter(target)
        fireEvent.mouseOver(target)
      }
      await act(async () => { await vi.advanceTimersByTimeAsync(500) })

      expect(document.querySelector('.ant-tooltip')).toBeNull()
      expect(document.querySelector('[role="tooltip"]')).toBeNull()

      await act(async () => {
        resolveDetail({ ...CONVERSATION, messages: [userMessage(1, 'hi'), assistantMessage(2, 'ok')] })
        await vi.advanceTimersByTimeAsync(0)
      })
    })

    it('rendersSquidAgentHeaderResizeHandleTotalConversationCountAndEnginePicker', async () => {
      api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 9 })
      renderDrawer()

      expect((await screen.findAllByText('Squid Agent')).length).toBeGreaterThanOrEqual(1)
      expect(await screen.findByTestId('conversations-count')).toHaveTextContent('9')

      const handle = screen.getByRole('separator', { name: 'Resize Squid Agent panel' })
      expect(handle).toHaveAttribute('aria-orientation', 'vertical')
      expect(handle).toHaveAttribute('aria-valuemin', '380')

      expect(screen.getByTestId('engine-picker')).toHaveTextContent('Built-in')
    })

    describe('deleting a conversation', () => {
      async function openSidebar() {
        fireEvent.click(await screen.findByRole('button', { name: 'Conversations' }))
        return within(await screen.findByTestId('conversation-sidebar'))
      }

      // The test build gives every antd dialog the same id, so the dialog cannot be found by its name here.
      const confirmDelete = async () => {
        await waitFor(() => expect(document.querySelector('.ant-modal-confirm')).not.toBeNull())
        const dialogs = [...document.querySelectorAll<HTMLElement>('.ant-modal-confirm')]

        expect(within(dialogs[dialogs.length - 1]).getByText(/cannot be undone/)).toBeInTheDocument()
        fireEvent.click(within(dialogs[dialogs.length - 1]).getByRole('button', { name: 'Delete' }))
      }

      it('removesTheRowAndShowsANewEmptyConversationWhenTheOpenOneIsDeleted', async () => {
        api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 1 })
        api.deleteAssistantConversation.mockResolvedValue(undefined)
        renderDrawer()
        await screen.findByText('there')
        const sidebar = await openSidebar()

        fireEvent.click(sidebar.getByRole('button', { name: 'Delete conversation Hello' }))
        await confirmDelete()

        await waitFor(() => expect(api.deleteAssistantConversation).toHaveBeenCalledWith('c1'))
        await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete conversation Hello' })).toBeNull())
        expect(await screen.findByTestId('assistant-empty-state')).toBeInTheDocument()
        expect(screen.queryByText('there')).toBeNull()
        expect(screen.getByTestId('conversations-count')).toHaveTextContent('0')

        // The server's list still names it (a lagging read): it stays out.
        const again = screen.queryByTestId('conversation-sidebar') ? within(screen.getByTestId('conversation-sidebar')) : await openSidebar()
        expect(again.queryByText('Hello')).toBeNull()
      })

      it('keepsTheConversationAndSaysWhyWhileARunIsActive', async () => {
        api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 1 })
        api.deleteAssistantConversation.mockRejectedValue(new ApiError('active', 409, 409, { errorKind: 'AssistantRunActive' }))
        renderDrawer()
        const sidebar = await openSidebar()

        fireEvent.click(sidebar.getByRole('button', { name: 'Delete conversation Hello' }))
        await confirmDelete()

        expect(await sidebar.findByText(/Stop it first, then delete/)).toBeInTheDocument()
        expect(sidebar.getByRole('button', { name: 'Delete conversation Hello' })).toBeInTheDocument()
        expect(screen.queryByTestId('assistant-empty-state')).toBeNull()
      })

      it('refreshesTheApprovalsOnceAConversationIsDeleted_BecauseTheServerRemovesItsApprovals', async () => {
        api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 1 })
        api.deleteAssistantConversation.mockResolvedValue(undefined)
        renderDrawer()
        const sidebar = await openSidebar()
        await waitFor(() => expect(planApi.listPendingPlanApprovals).toHaveBeenCalled())
        const before = planApi.listPendingPlanApprovals.mock.calls.length

        fireEvent.click(sidebar.getByRole('button', { name: 'Delete conversation Hello' }))
        await confirmDelete()

        await waitFor(() => expect(planApi.listPendingPlanApprovals.mock.calls.length).toBeGreaterThan(before))
      })
    })

    describe('a model that stays silent', () => {
      const NOTICE = /No response from the model for/

      async function runWithFakeTimers() {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
        renderDrawer()
        await act(async () => { await vi.advanceTimersByTimeAsync(0) })
        fireEvent.change(screen.getByLabelText('Message to the assistant'), { target: { value: 'hi' } })
        fireEvent.keyDown(box(), { key: 'Enter' })
        await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      }

      const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

      it('saysSoAfterSixtySecondsNextToTheElapsedTime_AndNeverStopsTheRun', async () => {
        await runWithFakeTimers()

        await advance(59_000)
        expect(screen.queryByText(NOTICE)).toBeNull()
        await advance(2_000)
        expect(screen.getByTestId('silence-notice')).toHaveTextContent('No response from the model for 1 min. It may still be working; you can keep waiting or stop.')
        await advance(120_000)

        expect(screen.getByTestId('silence-notice')).toHaveTextContent('for 3 min')
        expect(api.cancelAssistantRun).not.toHaveBeenCalled()
        expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
      })

      it.each([
        ['text', 'text.delta', { text: 'Working' }],
        ['a tool event', 'tool.started', { id: 't1', name: 'list_projects' }],
        ['any other event', 'turn.completed', { turn: 1 }],
      ])('isResetBy %s', async (_name, kind, payload) => {
        await runWithFakeTimers()
        await advance(130_000)
        expect(screen.getByTestId('silence-notice')).toBeInTheDocument()

        await emit(kind, payload)

        expect(screen.queryByText(NOTICE)).toBeNull()
        await advance(59_000)
        expect(screen.queryByText(NOTICE)).toBeNull()
        await advance(2_000)
        expect(screen.getByTestId('silence-notice')).toHaveTextContent('for 1 min')
      })

      it('doesNotCountTheTimeSpentWaitingForAnApproval', async () => {
        await runWithFakeTimers()
        await emit('approval.requested', { planId: 'p1', toolCallId: 't1', confirmation: { planId: 'p1', risk: 1, expiresAt: '2026-12-20T10:00:00Z', operations: [{ ref: 'op', operationId: 'Deployment_CreateDeployment', summary: 'Deploy' }] } })

        await advance(10 * 60_000)
        expect(screen.queryByText(NOTICE)).toBeNull()

        await emit('approval.decided', { planId: 'p1', outcome: 'approved' })
        await advance(30_000)
        expect(screen.queryByText(NOTICE)).toBeNull()
        await advance(31_000)
        expect(screen.getByTestId('silence-notice')).toHaveTextContent('for 1 min')
      })

      it('isNotShownOnceTheRunHasFinished', async () => {
        await runWithFakeTimers()
        await advance(70_000)
        expect(screen.getByTestId('silence-notice')).toBeInTheDocument()

        await emit('run.finished', { status: 'Completed' })
        await advance(1_000)

        expect(screen.queryByText(NOTICE)).toBeNull()
      })

      it('isNotShownWhileTheConnectionIsLost_BecauseThenItIsTheConnectionNotTheModel', async () => {
        followRun.mockImplementation((req) => { request = req; return Promise.resolve({ kind: 'failed' } as follow.FollowOutcome) })
        api.getAssistantConversation.mockResolvedValue({ ...CONVERSATION, messages: [userMessage(1, 'hi')], activeRun: { ...RUN, status: 'Running' } })
        await runWithFakeTimers()
        await advance(1_000)
        expect(screen.getByText('The connection to the assistant was lost.')).toBeInTheDocument()

        await advance(120_000)

        expect(screen.queryByText(NOTICE)).toBeNull()
      })
    })

    describe('titles and retries in the panel', () => {
      it('showsTheTitleInTheHeaderWithoutThePageContextPrefix', async () => {
        const titled = { ...CONVERSATION, title: '[Context: Project "Web Shop"] Deploy it' }
        api.listAssistantConversations.mockResolvedValue({ items: [titled], totalCount: 1 })
        api.getAssistantConversation.mockResolvedValue({ ...titled, messages: [userMessage(1, 'hi')] })
        renderDrawer()

        await waitFor(() => expect(document.querySelector('.sq-asst-title')).toHaveTextContent(/^Deploy it$/))
      })

      it('showsTheNewConversationsTitleAsSoonAsTheMessageIsSent_WhileTheRunIsStillGoing', async () => {
        api.createAssistantConversation.mockResolvedValue({ ...CONVERSATION, title: '' })
        api.getAssistantConversation.mockResolvedValue({ ...CONVERSATION, title: 'Deploy Web Shop', messages: [userMessage(1, 'Deploy Web Shop')] })
        renderDrawer()

        await sendMessage('Deploy Web Shop')

        await waitFor(() => expect(document.querySelector('.sq-asst-title')).toHaveTextContent('Deploy Web Shop'))
        expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()
      })

      it('showsWhyTheModelIsBeingRetriedUntilTheNextEvent_AndKeepsItThroughTheResume', async () => {
        renderDrawer()
        await sendMessage('hi')
        await waitFor(() => expect(followRun).toHaveBeenCalled())
        await emit('text.delta', { text: 'half' })

        await emit('model.retrying', { attempt: 1, waitSeconds: 4, reason: 'rate_limited' })
        await emit('run.resumed', {})
        expect(screen.getByTestId('retry-notice')).toHaveTextContent(/The model is limiting requests\. Retrying in \d s \(attempt 1\)/)
        expect(screen.queryByText('half')).toBeNull()

        await emit('text.delta', { text: 'again' })
        expect(screen.queryByTestId('retry-notice')).toBeNull()
      })

      it('showsTheTooManyRunsMessage', async () => {
        api.createAssistantConversation.mockRejectedValue(new ApiError('You already have 10', 429, 429, { errorKind: 'AssistantTooManyRuns' }))
        renderDrawer()

        await sendMessage('hi')

        expect(await screen.findByText(/the most assistant answers in progress/)).toBeInTheDocument()
      })
    })
  })
})
