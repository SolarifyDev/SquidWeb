import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  return { ...actual, listAssistantConversations: vi.fn(), createAssistantConversation: vi.fn(), getAssistantConversation: vi.fn(), sendAssistantMessage: vi.fn(), cancelAssistantRun: vi.fn() }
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
      expect(screen.getByText('Waiting for your approval')).toBeInTheDocument()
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

      const starters = within(await screen.findByTestId('starter-prompts'))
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

      const chips = within(await screen.findByTestId('suggestion-chips'))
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
      expect(await screen.findByRole('menu', { name: 'Agent engine' })).toBeInTheDocument()

      // First Esc closes ONLY the engine popover; drawer stays open.
      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('menu', { name: 'Agent engine' })).toBeNull())
      expect(onClose).not.toHaveBeenCalled()

      // Open overlay sidebar; Esc closes ONLY the sidebar and returns focus to toggle.
      const toggle = screen.getByRole('button', { name: 'Conversations' })
      fireEvent.click(toggle)
      expect(await screen.findByTestId('conversation-sidebar')).toBeInTheDocument()

      fireEvent.keyDown(window, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByTestId('conversation-sidebar')).toBeNull())
      expect(onClose).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(toggle)

      // Next Esc with nothing inner open closes the drawer.
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('focusesComposerAfterSelectingAConversationFromOverlaySidebarAndShowsNoCoveringToggleTooltip', async () => {
      api.listAssistantConversations.mockResolvedValue({ items: [CONVERSATION], totalCount: 1 })
      renderDrawer()

      const toggle = await screen.findByRole('button', { name: 'Conversations' })
      fireEvent.mouseEnter(toggle)
      fireEvent.click(toggle)
      expect(await screen.findByTestId('conversation-sidebar')).toBeInTheDocument()
      expect(screen.queryByText('Hide conversations')).toBeNull()

      fireEvent.click(await within(screen.getByTestId('conversation-sidebar')).findByText('Hello'))
      await waitFor(() => expect(screen.queryByTestId('conversation-sidebar')).toBeNull())
      await waitFor(() => expect(document.activeElement).toBe(box()))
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
  })
})
