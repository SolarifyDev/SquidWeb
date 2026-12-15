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

function renderDrawer() {
  return render(<MemoryRouter><AssistantDrawer open onClose={() => {}} /></MemoryRouter>)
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
    fireEvent.click(await screen.findByText('Hello'))

    await waitFor(() => expect(followRun).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'c1', runId: 'r1', after: 0 })))
    await waitFor(() => expect(box()).toBeDisabled())
  })
})
