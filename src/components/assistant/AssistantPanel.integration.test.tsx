import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as conversations from 'pages/apis/assistantConversation'
import * as plans from 'pages/apis/planApproval'
import AssistantPanel from './AssistantPanel'
import * as follow from './followRun'
import type { FollowRequest } from './followRun'
import type { RunEvent } from './runEvents'

vi.mock('pages/apis/assistantConversation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/assistantConversation')>()
  return {
    ...actual,
    getAssistantAvailability: vi.fn(),
    listAssistantConversations: vi.fn(),
    createAssistantConversation: vi.fn(),
    getAssistantConversation: vi.fn(),
    sendAssistantMessage: vi.fn(),
    cancelAssistantRun: vi.fn(),
  }
})
vi.mock('pages/apis/planApproval', () => ({ listPendingPlanApprovals: vi.fn(), approvePlan: vi.fn(), rejectPlan: vi.fn() }))
vi.mock('./followRun', () => ({ followRun: vi.fn() }))
vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => false }) }))

const api = vi.mocked(conversations)
const planApi = vi.mocked(plans)
const followRun = vi.mocked(follow.followRun)

const CONVERSATION: conversations.AssistantConversation = {
  id: 'c1',
  spaceId: 1,
  title: 'Hello',
  createdDate: '2026-12-15T10:00:00Z',
  updatedDate: '2026-12-15T10:00:00Z',
}
const RUN: conversations.AssistantRun = {
  id: 'r1',
  conversationId: 'c1',
  status: 'Queued',
  createdDate: '2026-12-15T10:00:00Z',
}
const msg = (seq: number, role: 'user' | 'assistant', text: string): conversations.AssistantMessage => ({
  seq,
  role,
  text,
  isError: false,
  createdDate: '2026-12-15T10:00:00Z',
})

describe('AssistantPanel real drawer integration', () => {
  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('closesDrawerOnBodyEscapeAfterSendingAndRunFinishingWhenParentRerenders', async () => {
    let request!: FollowRequest
    let finish!: (outcome: follow.FollowOutcome) => void
    api.getAssistantAvailability.mockResolvedValue({ available: true, builtin: true, localEngines: false, supportsLocal: false })
    api.listAssistantConversations.mockResolvedValue({ items: [], totalCount: 0 })
    api.createAssistantConversation.mockResolvedValue(CONVERSATION)
    api.sendAssistantMessage.mockResolvedValue({ message: msg(1, 'user', 'hi'), run: RUN })
    api.getAssistantConversation.mockResolvedValue({ ...CONVERSATION, messages: [msg(1, 'user', 'hi'), msg(2, 'assistant', 'done')] })
    planApi.listPendingPlanApprovals.mockResolvedValue({ items: [], totalCount: 0 })
    followRun.mockImplementation((req) => { request = req; return new Promise((resolve) => { finish = resolve }) })

    render(<MemoryRouter><AssistantPanel /></MemoryRouter>)

    fireEvent.click(await screen.findByRole('button', { name: 'Squid Agent' }))
    const composer = await screen.findByLabelText('Message to the assistant', {}, { timeout: 10000 }) as HTMLTextAreaElement
    await waitFor(() => expect(composer).not.toBeDisabled())

    composer.focus()
    fireEvent.change(composer, { target: { value: 'hi' } })
    fireEvent.keyDown(composer, { key: 'Enter' })

    await waitFor(() => expect(composer).toBeDisabled())
    composer.blur() // browser drops focus from disabled textarea to document.body
    await waitFor(() => expect(followRun).toHaveBeenCalled())

    act(() => { request.onEvent({ seq: 1, kind: 'run.finished', payload: { status: 'Completed' } } as RunEvent) })
    await act(async () => { finish({ kind: 'finished' }) })
    await waitFor(() => expect(composer).not.toBeDisabled())
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)) })

    expect(document.activeElement).toBe(document.body)
    expect(screen.getByRole('button', { name: 'Squid Agent' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape', keyCode: 27, which: 27 })
    await act(async () => { await Promise.resolve() })

    expect(screen.getByRole('button', { name: 'Squid Agent' })).toHaveAttribute('aria-pressed', 'false')
  }, 15000)
})
