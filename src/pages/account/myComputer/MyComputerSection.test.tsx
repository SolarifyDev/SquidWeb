import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as conversations from 'pages/apis/assistantConversation'
import * as api from 'pages/apis/assistantRunner'
import { AVAILABILITY, RUNNERS_LIST_TWO } from 'pages/apis/assistantRunnerExamples'
import { ApiError } from 'utils/request'
import { MyComputerSection } from './MyComputerSection'

vi.mock('pages/apis/assistantConversation', async (importOriginal) => ({ ...(await importOriginal<object>()), getAssistantAvailability: vi.fn() }))
vi.mock('pages/apis/assistantRunner', () => ({ createAssistantRunnerPairing: vi.fn(), listAssistantRunners: vi.fn(), deleteAssistantRunner: vi.fn() }))
const availability = vi.mocked(conversations.getAssistantAvailability)
const list = vi.mocked(api.listAssistantRunners)
const remove = vi.mocked(api.deleteAssistantRunner)
const create = vi.mocked(api.createAssistantRunnerPairing)

const ON: conversations.AssistantAvailability = { ...AVAILABILITY, supportsLocal: true }
const MAC = RUNNERS_LIST_TWO.items[0]
const OFFICE = RUNNERS_LIST_TWO.items[1]

describe('MyComputerSection', () => {
  beforeEach(() => {
    availability.mockResolvedValue(ON)
    list.mockResolvedValue(RUNNERS_LIST_TWO.items.map((runner) => ({ ...runner })))
    create.mockResolvedValue({ code: 'ABCD-1234', expiresAt: new Date(Date.now() + 600_000).toISOString() })
  })
  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('showsOneSentenceAndConnectWhenThereIsNoComputer', async () => {
    list.mockResolvedValue([])
    render(<MyComputerSection />)

    const empty = await screen.findByTestId('my-computer-empty')
    expect(empty).toHaveTextContent('Pair your own computer, and the AI tool on it (Claude Code, Codex, Gemini CLI, Antigravity, Copilot and others) answers your assistant conversations, using your own subscription.')
    expect(within(empty).getByTestId('supported-tools')).toHaveTextContent(/Works with.*Claude Code.*Codex.*Gemini CLI.*Antigravity.*GitHub Copilot.*and other tools/)
    expect(within(empty).getByRole('button', { name: 'Connect a computer' })).toBeEnabled()
  })

  it('explainsHowItWorksAndWhatItCannotDo_OpenBeforeTheFirstComputer', async () => {
    list.mockResolvedValue([])
    render(<MyComputerSection />)

    const safety = await screen.findByTestId('computer-safety')
    expect(within(safety).getByRole('button', { name: /Is it safe to run this/ })).toHaveAttribute('aria-expanded', 'true')
    expect(safety).toHaveTextContent('Squid cannot control your computer')
    expect(safety).toHaveTextContent('Your files and terminal are off limits')
    expect(safety).toHaveTextContent("go to your AI tool's provider")
    expect(within(safety).getByRole('link', { name: 'read the code' })).toHaveAttribute('href', 'https://github.com/SolarifyDev/squid-agent-plugins')
  })

  it('keepsTheSafetyExplanationFoldedOnceAComputerIsConnected', async () => {
    render(<MyComputerSection />)

    const toggle = within(await screen.findByTestId('computer-safety')).getByRole('button', { name: /Is it safe to run this/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Your files and terminal are off limits')).toBeNull()

    fireEvent.click(toggle)
    expect(screen.getByText('Your files and terminal are off limits')).toBeInTheDocument()
  })

  it('listsEachComputerWithNameOnlineStateKindAndTools', async () => {
    render(<MyComputerSection />)

    const mac = await screen.findByTestId(`computer-${MAC.id}`)
    expect(mac).toHaveTextContent("Mars's MacBook")
    expect(within(mac).getByTestId(`computer-${MAC.id}-status`)).toHaveTextContent('Online')
    expect(mac).toHaveTextContent('Mac (Apple silicon)')
    expect(within(mac).getByTestId('tool-antigravity')).toHaveTextContent('Ready')

    const office = screen.getByTestId(`computer-${OFFICE.id}`)
    expect(within(office).getByTestId(`computer-${OFFICE.id}-status`)).toHaveTextContent(/Offline · last seen/)
    expect(office).toHaveTextContent('Windows')
  })

  it('showsAToolThatIsNotSignedInWithTheCommandToFixIt', async () => {
    render(<MyComputerSection />)

    const tool = within(await screen.findByTestId(`computer-${OFFICE.id}`)).getByTestId('tool-antigravity')
    expect(tool).toHaveTextContent('Not signed in for Squid yet')
    expect(tool).toHaveTextContent('npx github:SolarifyDev/squid-agent-plugins sign-in antigravity')
    expect(within(tool).getByRole('button', { name: 'Copy the sign-in command for Antigravity' })).toBeInTheDocument()
  })

  it('showsAnotherProblemInTheComputersOwnWords_WithoutASignInCommand', async () => {
    list.mockResolvedValue([{ ...MAC, harnesses: [{ id: 'antigravity', displayName: 'Antigravity', ready: false, problem: 'Antigravity is not installed (no "agy" command found)' }] }])
    render(<MyComputerSection />)

    const tool = await screen.findByTestId('tool-antigravity')
    expect(tool).toHaveTextContent('Antigravity is not installed')
    expect(tool).not.toHaveTextContent('sign-in antigravity')
  })

  it('saysWhenAComputerFoundNoTool', async () => {
    list.mockResolvedValue([{ ...MAC, harnesses: [] }])
    render(<MyComputerSection />)

    expect(await screen.findByText(/No AI tool found on this computer yet/)).toBeInTheDocument()
  })

  it('asksBeforeRemoving_SaysAnswersStop_AndRemovesOnConfirm', async () => {
    remove.mockResolvedValue(undefined)
    render(<MyComputerSection />)

    fireEvent.click(await screen.findByRole('button', { name: "Remove Mars's MacBook" }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent("Mars's MacBook")
    expect(dialog).toHaveTextContent('any answer it is working on now stops')
    expect(remove).not.toHaveBeenCalled()

    list.mockResolvedValue([RUNNERS_LIST_TWO.items[1]])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))

    await waitFor(() => expect(remove).toHaveBeenCalledWith(MAC.id))
    await waitFor(() => expect(screen.queryByTestId(`computer-${MAC.id}`)).toBeNull())
  })

  it('doesNothingWhenRemovingIsCancelled', async () => {
    render(<MyComputerSection />)

    fireEvent.click(await screen.findByRole('button', { name: "Remove Mars's MacBook" }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))

    expect(remove).not.toHaveBeenCalled()
  })

  it('treatsAComputerThatIsAlreadyGoneAsRemoved_AndShowsOtherFailures', async () => {
    remove.mockRejectedValueOnce(new ApiError('Not found', 404, 404, {})).mockRejectedValueOnce(new Error('network down'))
    render(<MyComputerSection />)

    fireEvent.click(await screen.findByRole('button', { name: "Remove Mars's MacBook" }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByRole('button', { name: 'Remove Office desktop' }))
    const dialogs = await screen.findAllByRole('dialog')
    fireEvent.click(within(dialogs[dialogs.length - 1]).getByRole('button', { name: 'Remove' }))

    expect(await screen.findByText('network down')).toBeInTheDocument()
  })

  it('opensTheConnectDialogAndReadsTheListAgainWhenItCloses', async () => {
    render(<MyComputerSection />)
    await screen.findByTestId(`computer-${MAC.id}`)
    list.mockClear()

    fireEvent.click(screen.getByRole('button', { name: 'Connect a computer' }))
    expect(await screen.findByTestId('connect-command')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(list).toHaveBeenCalled())
  })

  it('readsTheListAgainOnItsOwnSoSleepingComputersShowAsOffline', async () => {
    vi.useFakeTimers()
    render(<MyComputerSection />)
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    list.mockClear()

    await act(async () => { await vi.advanceTimersByTimeAsync(16_000) })
    vi.useRealTimers()

    expect(list).toHaveBeenCalledTimes(1)
  })

  it('saysAnAdministratorSwitchedItOff_KeepsComputersListedAndDisablesConnect', async () => {
    availability.mockResolvedValue({ ...ON, localEngines: false })
    render(<MyComputerSection />)

    expect(await screen.findByTestId('local-off')).toHaveTextContent('An administrator switched off answering with your own computer')
    expect(screen.getByTestId(`computer-${MAC.id}`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Connect a computer' })).toBeDisabled()
  })

  it('saysSoOnAServerThatCannotPairComputers_AndAsksForNothing', async () => {
    availability.mockResolvedValue({ available: true, builtin: true, localEngines: false, supportsLocal: false })
    render(<MyComputerSection />)

    expect(await screen.findByText(/cannot answer on your own computer yet/)).toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()
  })

  it('saysSoWhenAvailabilityCannotBeRead', async () => {
    availability.mockRejectedValue(new ApiError('Not Found', 404, 404, {}))
    render(<MyComputerSection />)

    expect(await screen.findByText(/cannot answer on your own computer yet/)).toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()
  })

  it('showsWhyTheListCouldNotBeReadAndTriesAgain', async () => {
    list.mockRejectedValueOnce(new Error('network down'))
    render(<MyComputerSection />)

    expect(await screen.findByText('network down')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByTestId(`computer-${MAC.id}`)).toBeInTheDocument()
  })
  describe('many tools', () => {
    const t = (id: string, ready: boolean, over: object = {}) => ({ id, displayName: `Tool ${id}`, version: '1.0', ready, problem: null, ...over })

    it('listsReadyToolsFirstAndEachProblemWithItsOneNextStep', async () => {
      const harnesses = [
        t('a', false, { action: 'check' }), t('b', true), t('c', false, { action: 'install-adapter' }), t('d', true),
        t('e', false, { action: 'sign-in' }), t('f', false, { problem: 'Tool f is not installed' }), t('g', true),
      ]
      list.mockResolvedValue([{ ...MAC, harnesses }])
      render(<MyComputerSection />)

      const card = await screen.findByTestId(`computer-${MAC.id}`)
      const order = within(card).getAllByTestId(/^tool-[a-g]$/).map((row) => row.getAttribute('data-testid'))
      expect(order).toEqual(['tool-b', 'tool-d', 'tool-g', 'tool-a', 'tool-c', 'tool-e', 'tool-f'])

      expect(within(card).getByTestId('tool-a')).toHaveTextContent('Needs a quick safety check')
      expect(within(card).getByTestId('tool-a')).toHaveTextContent('Run a quick safety check once, on that computer:')
      expect(within(card).getByTestId('tool-a')).toHaveTextContent('npx github:SolarifyDev/squid-agent-plugins check a')
      expect(within(card).getByTestId('tool-c')).toHaveTextContent('Needs a small add-on')
      expect(within(card).getByTestId('tool-c')).toHaveTextContent('npx github:SolarifyDev/squid-agent-plugins install c')
      expect(within(card).getByTestId('tool-e')).toHaveTextContent('npx github:SolarifyDev/squid-agent-plugins sign-in e')
      expect(within(card).getByTestId('tool-f')).toHaveTextContent('Tool f is not installed')
      expect(within(card).getByTestId('tool-f')).not.toHaveTextContent('npx github')
      expect(within(card).getByTestId('tool-mark-a')).toHaveAttribute('data-known', 'false')
    })

    it('listsOnlineComputersFirst', async () => {
      list.mockResolvedValue([{ ...OFFICE, online: false }, { ...MAC }])
      render(<MyComputerSection />)

      const rows = (await screen.findByRole('list', { name: 'Your computers' })).children
      expect(rows[0]).toHaveTextContent("Mars's MacBook")
      expect(rows[1]).toHaveTextContent('Office desktop')
    })

    it('namesNoSingleToolAsTheOnlyOne', async () => {
      list.mockResolvedValue([])
      render(<MyComputerSection />)

      const empty = await screen.findByTestId('my-computer-empty')
      for (const name of ['Claude Code', 'Codex', 'Gemini CLI', 'Antigravity', 'Copilot']) expect(empty).toHaveTextContent(name)
    })
  })
})
