import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installMemoryStorage } from 'components/assistant/testStorage'
import { ApiError } from 'utils/request'
import * as api from 'pages/apis/assistantRunner'
import { PAIRING_CREATE, RUNNERS_LIST } from 'pages/apis/assistantRunnerExamples'
import { ConnectComputerDialog } from './ConnectComputerDialog'
import { PAIRING_POLL_MS, TOOLS_WAIT_MS } from './useComputerPairing'

vi.mock('pages/apis/assistantRunner', () => ({ createAssistantRunnerPairing: vi.fn(), listAssistantRunners: vi.fn() }))
const create = vi.mocked(api.createAssistantRunnerPairing)
const list = vi.mocked(api.listAssistantRunners)

const START = Date.parse('2026-12-16T10:00:00Z')
const KNOWN = RUNNERS_LIST.items.map((runner) => runner.id)
const NEW_COMPUTER: api.AssistantRunner = { id: 'new-1', name: 'Work laptop', platform: 'darwin-arm64', version: '0.1.0', online: true, lastSeenDate: null, createdDate: '2026-12-16T10:02:00Z', harnesses: [] }
const WITH_TOOL = { ...NEW_COMPUTER, harnesses: [{ id: 'antigravity', displayName: 'Antigravity', version: '1.5.31', ready: true, problem: null }] }
const NOT_SIGNED_IN = { ...NEW_COMPUTER, harnesses: [{ id: 'antigravity', displayName: 'Antigravity', version: '1.5.31', ready: false, problem: 'Not signed in for Squid yet' }] }

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

function renderDialog(over: Partial<Parameters<typeof ConnectComputerDialog>[0]> = {}) {
  const props = { open: true, knownIds: KNOWN, onConnected: vi.fn(), onClose: vi.fn(), ...over }
  const view = render(<ConnectComputerDialog {...props} />)

  return { ...view, props, rerenderWith: (next: Partial<typeof props>) => view.rerender(<ConnectComputerDialog {...props} {...next} />) }
}

describe('ConnectComputerDialog', () => {
  let restoreStorage: () => void

  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(START)
    restoreStorage = installMemoryStorage()
    create.mockResolvedValue({ ...PAIRING_CREATE, expiresAt: new Date(START + 10 * 60_000).toISOString() })
    list.mockResolvedValue(RUNNERS_LIST.items)
  })

  afterEach(() => {
    restoreStorage()
    vi.useRealTimers()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('makesNothingWhileClosed', async () => {
    renderDialog({ open: false })
    await advance(10_000)

    expect(create).not.toHaveBeenCalled()
    expect(list).not.toHaveBeenCalled()
  })

  it('showsTheFullCommandWithTheServerAddressAndCode_AndTheStepsInOrder', async () => {
    renderDialog()
    await flush()

    expect(screen.getByTestId('connect-command')).toHaveTextContent(`npx github:SolarifyDev/squid-agent-plugins connect --server ${window.location.origin} --code ABCD-1234`)
    const steps = screen.getAllByRole('listitem').map((item) => item.textContent)
    expect(steps[0]).toMatch(/^Run it in a terminal/)
    expect(steps[1]).toMatch(/^Sign in once when the AI tool asks you to/)
    expect(steps[2]).toMatch(/^Keep that window open/)
  })

  it('listsTheSupportedToolsCompactly', async () => {
    renderDialog()
    await flush()

    expect(screen.getByTestId('supported-tools')).toHaveTextContent(/Works with.*Claude Code.*Codex.*Gemini CLI.*Antigravity.*GitHub Copilot.*and other tools/)
  })

  it('answersWhetherItIsSafeNextToTheCommand', async () => {
    renderDialog()
    await flush()

    fireEvent.click(screen.getByRole('button', { name: /Is it safe to run this/ }))
    expect(screen.getByText('Squid cannot control your computer')).toBeInTheDocument()
    expect(screen.getByTestId('connect-command')).toBeInTheDocument()
  })

  it('copiesTheCommand', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderDialog()
    await flush()

    fireEvent.click(screen.getByRole('button', { name: 'Copy the connect command' }))
    await flush()

    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('--code ABCD-1234'))
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('tellsThePersonWhenTheCommandCouldNotBeCopied', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) }, configurable: true })
    renderDialog()
    await flush()

    fireEvent.click(screen.getByRole('button', { name: 'Copy the connect command' }))
    await flush()

    expect(screen.getByText(/Could not copy/)).toBeInTheDocument()
  })

  it('countsDownToTheEndOfTheCode', async () => {
    renderDialog()
    await flush()
    expect(screen.getByTestId('pairing-countdown')).toHaveTextContent('Code valid · 10m 00s left')

    await advance(61_000)

    expect(screen.getByTestId('pairing-countdown')).toHaveTextContent('8m 59s left')
  })

  it('saysTheCodeExpired_StopsLookingAndOffersANewOne', async () => {
    renderDialog()
    await flush()

    await advance(10 * 60_000 + 1000)

    expect(screen.getByText('This code has expired.')).toBeInTheDocument()
    expect(screen.queryByText('Waiting for your computer to connect…')).toBeNull()
    list.mockClear()
    await advance(30_000)
    expect(list).not.toHaveBeenCalled()

    create.mockResolvedValue({ code: 'WXYZ-9876', expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() })
    fireEvent.click(screen.getByRole('button', { name: 'New code' }))
    await flush()

    expect(screen.getByTestId('connect-command')).toHaveTextContent('--code WXYZ-9876')
    expect(screen.queryByText('This code has expired.')).toBeNull()
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('makesANewCodeOnRequestBeforeTheOldOneEnds', async () => {
    renderDialog()
    await flush()
    create.mockResolvedValue({ code: 'NEWC-0DE1', expiresAt: new Date(START + 20 * 60_000).toISOString() })

    fireEvent.click(screen.getByRole('button', { name: 'New code' }))
    await flush()

    expect(screen.getByTestId('connect-command')).toHaveTextContent('--code NEWC-0DE1')
  })

  it('noticesTheNewComputerByItself_AndShowsItsToolsReady', async () => {
    const { props } = renderDialog()
    await flush()
    expect(screen.getByText('Waiting for your computer to connect…')).toBeInTheDocument()

    list.mockResolvedValue([...RUNNERS_LIST.items, WITH_TOOL])
    await advance(PAIRING_POLL_MS)

    expect(screen.getByTestId('pairing-connected')).toHaveTextContent('Work laptop is connected')
    expect(screen.getByTestId('tool-antigravity')).toHaveTextContent('Ready')
    expect(props.onConnected).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument()
    expect(screen.queryByTestId('connect-command')).toBeNull()
  })

  it('keepsLookingForTheToolsAfterTheComputerAppears', async () => {
    renderDialog()
    await flush()
    list.mockResolvedValue([...RUNNERS_LIST.items, NEW_COMPUTER])
    await advance(PAIRING_POLL_MS)
    expect(screen.getByText('Looking for AI tools on this computer…')).toBeInTheDocument()

    list.mockResolvedValue([...RUNNERS_LIST.items, WITH_TOOL])
    await advance(PAIRING_POLL_MS)

    expect(screen.getByTestId('tool-antigravity')).toHaveTextContent('Ready')
    expect(screen.queryByText('Looking for AI tools on this computer…')).toBeNull()
  })

  it('findsTheComputerEvenAfterThePageListsItToo', async () => {
    const { rerenderWith } = renderDialog()
    await flush()
    list.mockResolvedValue([...RUNNERS_LIST.items, NEW_COMPUTER])
    await advance(PAIRING_POLL_MS)

    rerenderWith({ knownIds: [...KNOWN, NEW_COMPUTER.id] })
    list.mockResolvedValue([...RUNNERS_LIST.items, WITH_TOOL])
    await advance(PAIRING_POLL_MS)

    expect(screen.getByTestId('tool-antigravity')).toHaveTextContent('Ready')
  })

  it('saysSoWhenNoToolShowsUpInTime', async () => {
    renderDialog()
    await flush()
    list.mockResolvedValue([...RUNNERS_LIST.items, NEW_COMPUTER])

    await advance(PAIRING_POLL_MS)
    await advance(TOOLS_WAIT_MS + PAIRING_POLL_MS)

    expect(screen.getByText(/No supported AI tool was found on this computer yet/)).toBeInTheDocument()
    list.mockClear()
    await advance(20_000)
    expect(list).not.toHaveBeenCalled()
  })

  it('showsAToolThatNeedsSigningInWithItsCommand', async () => {
    renderDialog()
    await flush()

    list.mockResolvedValue([...RUNNERS_LIST.items, NOT_SIGNED_IN])
    await advance(PAIRING_POLL_MS)

    expect(screen.getByTestId('tool-antigravity')).toHaveTextContent('Not signed in for Squid yet')
    expect(screen.getByTestId('tool-antigravity')).toHaveTextContent('npx github:SolarifyDev/squid-agent-plugins sign-in antigravity')
  })

  it('stopsAskingTheServerOnceTheToolsAreFound', async () => {
    renderDialog()
    await flush()
    list.mockResolvedValue([...RUNNERS_LIST.items, WITH_TOOL])
    await advance(PAIRING_POLL_MS)
    list.mockClear()

    await advance(30_000)

    expect(list).not.toHaveBeenCalled()
  })

  it('keepsLookingWhenASingleLookFails', async () => {
    renderDialog()
    await flush()
    list.mockRejectedValueOnce(new Error('blip'))
    await advance(PAIRING_POLL_MS)
    list.mockResolvedValue([...RUNNERS_LIST.items, WITH_TOOL])
    await advance(PAIRING_POLL_MS)

    expect(screen.getByTestId('pairing-connected')).toBeInTheDocument()
  })

  it('stopsPollingTheMomentTheDialogIsClosed_AndDropsTheCode', async () => {
    const { rerenderWith } = renderDialog()
    await flush()
    await advance(PAIRING_POLL_MS)
    expect(list).toHaveBeenCalledTimes(1)

    rerenderWith({ open: false })
    list.mockClear()
    await advance(30_000)

    expect(list).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('ABCD-1234')
  })

  it('showsWhyACodeCouldNotBeMade_AndTriesAgain', async () => {
    create.mockRejectedValueOnce(new ApiError('x', 409, 409, { errorKind: 'RunnerLimitReached' }))
    renderDialog()
    await flush()

    expect(screen.getByRole('alert')).toHaveTextContent(/most computers allowed/)
    expect(list).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await flush()
    expect(screen.getByTestId('connect-command')).toBeInTheDocument()
  })

  describe('the code is shown nowhere but the command', () => {
    it('isNotInTheUrlStorageOrTheConsole_AndNotInTheDomOutsideTheCommand', async () => {
      const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
      const href = window.location.href
      create.mockRejectedValueOnce(new ApiError('boom', 500, 500, {}))
      const { unmount } = renderDialog()
      await flush()
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      await flush()
      await advance(PAIRING_POLL_MS * 2)

      expect(window.location.href).toBe(href)
      expect(JSON.stringify(window.localStorage)).not.toContain('ABCD')
      expect(window.localStorage.length).toBe(0)
      expect(window.sessionStorage?.length ?? 0).toBe(0)
      expect(document.cookie).not.toContain('ABCD')
      for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain('ABCD-1234')

      const holders = [...document.body.querySelectorAll('*')].filter((element) => element.children.length === 0 && element.textContent?.includes('ABCD-1234'))
      expect(holders).toHaveLength(1)
      expect(holders[0]).toBe(screen.getByTestId('connect-command'))
      expect([...document.body.querySelectorAll('*')].some((element) => [...element.attributes].some((attribute) => attribute.value.includes('ABCD-1234')))).toBe(false)

      unmount()
      spies.forEach((spy) => spy.mockRestore())
    })

    it('isNotKeptInTheDomAfterTheDialogIsClosed', async () => {
      const { rerenderWith } = renderDialog()
      await flush()
      rerenderWith({ open: false })
      await flush()

      expect(document.body.innerHTML).not.toContain('ABCD-1234')
    })

    it('isRequestedWithoutAnythingInTheUrl', async () => {
      renderDialog()
      await flush()

      expect(create).toHaveBeenCalledWith()
    })
  })
})
