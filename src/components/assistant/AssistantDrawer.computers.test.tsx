import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as conversations from 'pages/apis/assistantConversation'
import * as runnersApi from 'pages/apis/assistantRunner'
import { CONVERSATION_CREATE_LOCAL, RUNNERS_LIST_TWO } from 'pages/apis/assistantRunnerExamples'
import * as plans from 'pages/apis/planApproval'
import { setAuthSession } from 'utils/auth'
import AssistantDrawer from './AssistantDrawer'
import * as follow from './followRun'
import type { FollowRequest } from './followRun'
import type { RunEvent } from './runEvents'
import { installMemoryStorage } from './testStorage'

vi.mock('pages/apis/assistantConversation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('pages/apis/assistantConversation')>()
  return { ...actual, listAssistantConversations: vi.fn(), createAssistantConversation: vi.fn(), getAssistantConversation: vi.fn(), sendAssistantMessage: vi.fn(), cancelAssistantRun: vi.fn(), deleteAssistantConversation: vi.fn() }
})
vi.mock('pages/apis/assistantRunner', () => ({ listAssistantRunners: vi.fn() }))
vi.mock('pages/apis/planApproval', () => ({ listPendingPlanApprovals: vi.fn(), approvePlan: vi.fn(), rejectPlan: vi.fn() }))
vi.mock('./followRun', () => ({ followRun: vi.fn() }))
const permissions = vi.hoisted(() => ({ admin: false }))
vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => permissions.admin }) }))

const api = vi.mocked(conversations)
const runners = vi.mocked(runnersApi)
const planApi = vi.mocked(plans)
const followRun = vi.mocked(follow.followRun)

const BOTH: conversations.AssistantAvailability = { available: true, builtin: true, localEngines: true, supportsLocal: true }
const ONLY_LOCAL: conversations.AssistantAvailability = { available: true, builtin: false, localEngines: true, supportsLocal: true }
const LOCAL_OFF: conversations.AssistantAvailability = { available: true, builtin: true, localEngines: false, supportsLocal: true }
const MAC = RUNNERS_LIST_TWO.items[0]
const MAC_ENGINE = { kind: 'local', runnerId: MAC.id, harness: 'antigravity' }
const NOW = '2026-12-16T10:00:00Z'
const QUESTION = 'How many deployments failed today?'
// The captured conversation names its own computer; this one is the computer of the captured list.
const LOCAL_CONVERSATION = { ...CONVERSATION_CREATE_LOCAL, id: 'lc1', title: 'On my Mac', engine: { ...CONVERSATION_CREATE_LOCAL.engine, runnerId: MAC.id } } as conversations.AssistantConversation
const RUN: conversations.AssistantRun = { id: 'r1', conversationId: 'lc1', status: 'Queued', createdDate: NOW }
const userMessage = (seq: number, text: string): conversations.AssistantMessage => ({ seq, role: 'user', text, isError: false, createdDate: NOW })

let request: FollowRequest
let finish: (outcome: follow.FollowOutcome) => void
let seq = 0
const emit = (kind: string, payload: Record<string, unknown> = {}) => act(() => { request.onEvent({ seq: ++seq, kind, payload } as RunEvent) })
let restoreStorage: () => void
let closed = 0

function Where() {
  const location = useLocation()

  return <div data-testid="where">{location.pathname}{location.search}</div>
}

function renderDrawer(availability: conversations.AssistantAvailability = BOTH) {
  return render(<MemoryRouter><AssistantDrawer open onClose={() => { closed += 1 }} availability={availability} /><Where /></MemoryRouter>)
}

const box = () => screen.getByLabelText('Message to the assistant') as HTMLTextAreaElement
const trigger = () => screen.getByTestId('engine-picker')

async function sendMessage(text: string) {
  fireEvent.change(await screen.findByLabelText('Message to the assistant'), { target: { value: text } })
  fireEvent.keyDown(box(), { key: 'Enter' })
}

/** The run fails: the server writes `run.failed`, then `run.finished`, and the stream ends. */
async function endRunWith(kind: string) {
  await emit('run.failed', { kind })
  await emit('run.finished', { status: 'Failed' })
  await act(async () => { finish({ kind: 'finished' }) })
}

const stepButtons = (note: HTMLElement) => within(note).getAllByRole('button').filter((button) => !button.getAttribute('aria-label')?.startsWith('Copy')).map((button) => button.textContent?.trim())

async function openLocalConversation(detail: Partial<conversations.AssistantConversationDetail> = {}) {
  api.listAssistantConversations.mockResolvedValue({ items: [LOCAL_CONVERSATION], totalCount: 1 })
  api.getAssistantConversation.mockResolvedValue({ ...LOCAL_CONVERSATION, messages: [userMessage(1, QUESTION)], ...detail })
  renderDrawer()
  fireEvent.click(await screen.findByRole('button', { name: 'Conversations' }))
  fireEvent.click(await within(await screen.findByTestId('conversation-sidebar')).findByText('On my Mac'))
  await screen.findByTestId('conversation-engine')
}

describe('AssistantDrawer with the person\'s own computers', () => {
  beforeEach(() => {
    seq = 0
    closed = 0
    restoreStorage = installMemoryStorage()
    setAuthSession('t', { id: 7, userName: 'mars', displayName: 'Mars' })
    permissions.admin = false
    api.listAssistantConversations.mockResolvedValue({ items: [], totalCount: 0 })
    api.createAssistantConversation.mockResolvedValue(LOCAL_CONVERSATION)
    api.sendAssistantMessage.mockResolvedValue({ message: userMessage(1, 'hi'), run: RUN })
    api.getAssistantConversation.mockResolvedValue({ ...LOCAL_CONVERSATION, messages: [userMessage(1, 'hi')] })
    planApi.listPendingPlanApprovals.mockResolvedValue({ items: [], totalCount: 0 })
    runners.listAssistantRunners.mockResolvedValue(RUNNERS_LIST_TWO.items.map((runner) => ({ ...runner })))
    followRun.mockImplementation((req) => { request = req; return new Promise((resolve) => { finish = resolve }) })
  })

  afterEach(() => {
    restoreStorage()
    vi.useRealTimers()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  describe('choosing the engine of a new conversation', () => {
    it('startsOnBuiltInAndNamesNoEngineWhenSending', async () => {
      renderDrawer()
      await sendMessage('hi')

      await waitFor(() => expect(api.createAssistantConversation).toHaveBeenCalledWith(1))
    })

    it('listsTheComputersToolsAndStartsTheConversationOnTheOnePicked_RememberingTheChoice', async () => {
      renderDrawer()
      await waitFor(() => expect(runners.listAssistantRunners).toHaveBeenCalled())

      fireEvent.click(trigger())
      fireEvent.click(await screen.findByRole('menuitemradio', { name: /Antigravity · Mars's MacBook/ }))
      expect(trigger()).toHaveTextContent("Antigravity · Mars's MacBook")

      await sendMessage('hi')
      await waitFor(() => expect(api.createAssistantConversation).toHaveBeenCalledWith(1, MAC_ENGINE))
      expect(window.localStorage.getItem('squid:assistant:engine:v1:7')).toContain(MAC.id)
    })

    it('usesTheRememberedChoiceNextTimeAndFallsBackSilentlyWhenItCannotBeUsed', async () => {
      window.localStorage.setItem('squid:assistant:engine:v1:7', JSON.stringify(MAC_ENGINE))
      const first = renderDrawer()
      await waitFor(() => expect(trigger()).toHaveTextContent("Antigravity · Mars's MacBook"))
      first.unmount()

      runners.listAssistantRunners.mockResolvedValue([{ ...MAC, online: false }])
      renderDrawer()
      await waitFor(() => expect(runners.listAssistantRunners).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(trigger()).toHaveTextContent('Built-in'))
      expect(screen.queryByTestId('engine-notice')).toBeNull()
      expect(window.localStorage.getItem('squid:assistant:engine:v1:7')).toContain(MAC.id)
    })

    it('showsComputersThatCannotAnswerDisabledWithTheirReason', async () => {
      renderDrawer()
      await waitFor(() => expect(runners.listAssistantRunners).toHaveBeenCalled())

      fireEvent.click(trigger())

      const group = await screen.findByRole('group', { name: 'Office desktop' })
      expect(group).toHaveTextContent(/Offline · last seen/)
      expect(within(group).getByRole('menuitemradio')).toBeDisabled()
    })

    it('readsTheComputersAgainWhenTheMenuOpens', async () => {
      renderDrawer()
      await waitFor(() => expect(runners.listAssistantRunners).toHaveBeenCalledTimes(1))

      fireEvent.click(trigger())

      await waitFor(() => expect(runners.listAssistantRunners).toHaveBeenCalledTimes(2))
    })
  })

  describe('when the built-in assistant is not set up', () => {
    it('opensTheDrawerAndDefaultsToAComputerWhenThereIsOne', async () => {
      renderDrawer(ONLY_LOCAL)

      await waitFor(() => expect(trigger()).toHaveTextContent("Antigravity · Mars's MacBook"))
      expect(screen.queryByTestId('assistant-no-engine')).toBeNull()

      await sendMessage('hi')
      await waitFor(() => expect(api.createAssistantConversation).toHaveBeenCalledWith(1, MAC_ENGINE))
    })

    it('explainsBothWaysToStartWhenThereIsNoComputer_AndTheComposerWaits', async () => {
      runners.listAssistantRunners.mockResolvedValue([])
      renderDrawer(ONLY_LOCAL)

      const panel = await screen.findByTestId('assistant-no-engine')
      expect(panel).toHaveTextContent('The built-in assistant is not set up on this Squid yet.')
      expect(panel).toHaveTextContent('Use your own computer')
      expect(panel).toHaveTextContent('ask an administrator to set up the built-in assistant')
      expect(box()).toBeDisabled()
      expect(box()).toHaveAttribute('placeholder', 'Connect your computer to start')
      expect(trigger()).toHaveTextContent('Connect your computer')
      expect(screen.queryByTestId('starter-prompts')).toBeNull()
    })

    it('opensMyComputerAndGetsOutOfTheWay', async () => {
      runners.listAssistantRunners.mockResolvedValue([])
      renderDrawer(ONLY_LOCAL)

      fireEvent.click(await screen.findByRole('button', { name: 'Connect your computer' }))

      expect(screen.getByTestId('where')).toHaveTextContent('/users/me?tab=my-computer')
      expect(closed).toBe(1)
    })

    it('pointsAdministratorsToTheModelSettings', async () => {
      permissions.admin = true
      runners.listAssistantRunners.mockResolvedValue([])
      renderDrawer(ONLY_LOCAL)

      expect(await screen.findByRole('link', { name: 'Open AI Agent settings' })).toBeInTheDocument()
    })

    it('saysNoneOfTheComputersCanAnswerWhenTheyAreAllOffline', async () => {
      runners.listAssistantRunners.mockResolvedValue([{ ...MAC, online: false }])
      renderDrawer(ONLY_LOCAL)

      expect(await screen.findByTestId('assistant-no-engine')).toHaveTextContent('None of your computers can answer right now.')
      expect(await screen.findByTestId('engine-notice')).toHaveTextContent('None of your computers can answer right now.')
      expect(box()).toBeDisabled()
    })
  })

  describe('when an administrator switched computers off', () => {
    it('keepsBuiltInAndSaysItInThePicker_WithoutReadingComputers', async () => {
      renderDrawer(LOCAL_OFF)

      fireEvent.click(trigger())

      expect(await screen.findByTestId('engine-local-off')).toHaveTextContent('Switched off by an administrator.')
      expect(runners.listAssistantRunners).not.toHaveBeenCalled()
      expect(trigger()).toHaveTextContent('Built-in')
    })

    it('saysAConversationOnAComputerCannotContinue', async () => {
      await openLocalConversationWith(LOCAL_OFF)

      expect(await screen.findByTestId('engine-notice')).toHaveTextContent('switched off answering with your own computer')
    })

    async function openLocalConversationWith(availability: conversations.AssistantAvailability) {
      api.listAssistantConversations.mockResolvedValue({ items: [LOCAL_CONVERSATION], totalCount: 1 })
      api.getAssistantConversation.mockResolvedValue({ ...LOCAL_CONVERSATION, messages: [userMessage(1, 'hi')] })
      renderDrawer(availability)
      fireEvent.click(await screen.findByRole('button', { name: 'Conversations' }))
      fireEvent.click(await within(await screen.findByTestId('conversation-sidebar')).findByText('On my Mac'))
    }
  })

  describe('a conversation on a computer', () => {
    it('showsItsEngineAsAFixedLabelAndOffersANewConversationInOneClick_WithTheChoiceOpen', async () => {
      await openLocalConversation()

      expect(screen.getByTestId('conversation-engine')).toHaveTextContent("Antigravity · Mars's MacBook")
      expect(screen.queryByTestId('engine-picker')).toBeNull()

      fireEvent.click(screen.getByRole('button', { name: 'Use another engine' }))

      expect(await screen.findByRole('menu', { name: 'Agent engine' })).toBeInTheDocument()
      expect(screen.queryByTestId('conversation-engine')).toBeNull()
      expect(box()).toHaveValue('')
    })

    it('doesNotSendAnEngineForAMessageInAnExistingConversation', async () => {
      await openLocalConversation()
      await sendMessage('and yesterday?')

      await waitFor(() => expect(api.sendAssistantMessage).toHaveBeenCalledWith('lc1', 'and yesterday?'))
      expect(api.createAssistantConversation).not.toHaveBeenCalled()
    })

    it('saysCalmlyThatTheComputerIsOffline_FromTheFreshList', async () => {
      runners.listAssistantRunners.mockResolvedValue([{ ...MAC, online: false }])
      await openLocalConversation()

      const notice = await screen.findByTestId('engine-notice')
      expect(notice).toHaveTextContent("Mars's MacBook is offline.")
      expect(notice).toHaveTextContent('waits for it for about 2 minutes')
      expect(screen.getByTestId('conversation-engine')).toHaveTextContent('Offline')
      expect(box()).not.toBeDisabled()
    })

    it('saysWhenTheComputerWasRemoved', async () => {
      runners.listAssistantRunners.mockResolvedValue([])
      await openLocalConversation()

      expect(await screen.findByTestId('engine-notice')).toHaveTextContent('was removed')
    })

    it('saysWaitingForYourComputerWhileTheRunIsQueuedAndThinkingOnceItStarts', async () => {
      await openLocalConversation()
      await sendMessage('hi')
      await waitFor(() => expect(followRun).toHaveBeenCalled())

      expect(screen.getByTestId('working-indicator')).toHaveTextContent('Waiting for your computer…')
      expect(screen.getByTestId('waiting-notice')).toBeInTheDocument()

      await emit('run.started', { attempt: 1 })

      expect(screen.getByTestId('working-indicator')).toHaveTextContent('Thinking…')
      expect(screen.queryByTestId('waiting-notice')).toBeNull()
    })

    it('neverSaysWaitingForYourComputerOnABuiltInRun', async () => {
      api.createAssistantConversation.mockResolvedValue({ ...LOCAL_CONVERSATION, engine: { kind: 'builtin' } })
      renderDrawer()
      await sendMessage('hi')
      await waitFor(() => expect(followRun).toHaveBeenCalled())

      expect(screen.getByTestId('working-indicator')).toHaveTextContent('Thinking…')
    })
  })

  describe('when a run on a computer fails', () => {
    async function failWith(kind: string) {
      await openLocalConversation()
      await sendMessage('hi')
      await waitFor(() => expect(followRun).toHaveBeenCalled())
      await endRunWith(kind)

      return screen.findByTestId('end-failed')
    }

    it.each([
      ['RunnerOffline', /did not pick this up in time/, ['Try again', 'Manage computers', 'Continue with Built-in']],
      ['RunnerRevoked', /computer was removed/, ['Manage computers', 'Continue with Built-in']],
      ['HarnessNotSignedIn', /Antigravity is not signed in for Squid yet/, ['Try again', 'Manage computers']],
      ['HarnessCrashed', /Antigravity stopped unexpectedly/, ['Try again', 'Continue with Built-in']],
      ['HarnessUnavailable', /Antigravity could not be started/, ['Try again', 'Manage computers', 'Continue with Built-in']],
      ['HarnessLimitReached', /usage limit/, ['Try again', 'Continue with Built-in']],
      ['HarnessFailed', /Antigravity could not finish this answer/, ['Try again', 'Continue with Built-in']],
    ])('saysWhatToDoAboutA_%s', async (kind, sentence, buttons) => {
      const note = await failWith(kind)

      expect(note).toHaveTextContent(sentence)
      expect(stepButtons(note)).toEqual(buttons)
    })

    it('showsTheSignInCommandWithACopyButtonWhenTheToolNeedsSigningIn', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined)
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
      const note = await failWith('HarnessNotSignedIn')

      expect(within(note).getByTestId('end-command')).toHaveTextContent('npx github:SolarifyDev/squid-agent-plugins sign-in antigravity')
      fireEvent.click(within(note).getByRole('button', { name: 'Copy the command' }))
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('npx github:SolarifyDev/squid-agent-plugins sign-in antigravity'))
    })

    it.each([
      ['check', 'Run a quick safety check once, on that computer:', 'check antigravity'],
      ['install-adapter', 'Install the small add-on for this tool on that computer:', 'install antigravity'],
      ['sign-in', 'Run this on that computer to sign in:', 'sign-in antigravity'],
    ])('showsTheCommandForWhatTheToolNeedsNow_%s', async (action, intro, command) => {
      runners.listAssistantRunners.mockResolvedValue([{ ...MAC, harnesses: [{ id: 'antigravity', displayName: 'Antigravity', ready: false, problem: null, action }] }])
      const note = await failWith('HarnessFailed')

      await waitFor(() => expect(within(note).getByTestId('end-command')).toHaveTextContent(`npx github:SolarifyDev/squid-agent-plugins ${command}`))
      expect(note).toHaveTextContent(intro)
      expect(within(note).getByRole('button', { name: 'Manage computers' })).toBeInTheDocument()
    })

    it('showsNoCommandForAFailureWhenTheToolHasNothingToDo', async () => {
      const note = await failWith('HarnessFailed')

      expect(within(note).queryByTestId('end-command')).toBeNull()
    })

    it('triesAgainWithTheSameQuestion', async () => {
      const note = await failWith('HarnessCrashed')
      api.sendAssistantMessage.mockClear()

      fireEvent.click(within(note).getByRole('button', { name: 'Try again' }))

      await waitFor(() => expect(api.sendAssistantMessage).toHaveBeenCalledWith('lc1', QUESTION))
    })

    it('opensMyComputerAndGetsOutOfTheWay', async () => {
      const note = await failWith('RunnerRevoked')

      fireEvent.click(within(note).getByRole('button', { name: 'Manage computers' }))

      expect(screen.getByTestId('where')).toHaveTextContent('/users/me?tab=my-computer')
      expect(closed).toBe(1)
    })

    it('continuesWithBuiltInInANewConversationWithTheQuestionInTheBoxButNotSent', async () => {
      const note = await failWith('HarnessFailed')
      api.sendAssistantMessage.mockClear()
      api.createAssistantConversation.mockClear()

      fireEvent.click(within(note).getByRole('button', { name: 'Continue with Built-in' }))

      await waitFor(() => expect(box()).toHaveValue(QUESTION))
      expect(screen.getByTestId('engine-picker')).toHaveTextContent('Built-in')
      expect(screen.queryByTestId('conversation-engine')).toBeNull()
      expect(api.createAssistantConversation).not.toHaveBeenCalled()
      expect(api.sendAssistantMessage).not.toHaveBeenCalled()

      fireEvent.keyDown(box(), { key: 'Enter' })
      await waitFor(() => expect(api.createAssistantConversation).toHaveBeenCalledWith(1))
    })

    it('doesNotOfferBuiltInWhenItIsNotSetUp', async () => {
      api.listAssistantConversations.mockResolvedValue({ items: [LOCAL_CONVERSATION], totalCount: 1 })
      api.getAssistantConversation.mockResolvedValue({ ...LOCAL_CONVERSATION, messages: [userMessage(1, 'hi')] })
      renderDrawer(ONLY_LOCAL)
      fireEvent.click(await screen.findByRole('button', { name: 'Conversations' }))
      fireEvent.click(await within(await screen.findByTestId('conversation-sidebar')).findByText('On my Mac'))
      await screen.findByTestId('conversation-engine')
      await sendMessage('hi')
      await waitFor(() => expect(followRun).toHaveBeenCalled())
      await endRunWith('HarnessCrashed')

      const note = await screen.findByTestId('end-failed')
      expect(within(note).queryByRole('button', { name: 'Continue with Built-in' })).toBeNull()
      expect(within(note).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })

    it('readsTheFailureOfAFinishedRunWhenTheConversationIsReopened', async () => {
      await openLocalConversation({ lastRun: { id: 'r0', status: 'Failed', errorKind: 'RunnerOffline' } })

      expect(await screen.findByTestId('end-failed')).toHaveTextContent(/did not pick this up in time/)
    })
  })

  describe('a model failure is unchanged', () => {
    it('keepsThePlainRetryAndNoComputerSteps', async () => {
      renderDrawer()
      await sendMessage('hi')
      await waitFor(() => expect(followRun).toHaveBeenCalled())
      await endRunWith('ModelUnreachable')

      const note = await screen.findByTestId('end-failed')
      expect(within(note).getByRole('button', { name: /Retry/ })).toBeInTheDocument()
      expect(within(note).queryByRole('button', { name: 'Manage computers' })).toBeNull()
      expect(within(note).queryByRole('button', { name: 'Continue with Built-in' })).toBeNull()
    })
  })
})
