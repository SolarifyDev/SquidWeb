import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as modelApi from 'pages/apis/assistantModel'
import type { AssistantRunner } from 'pages/apis/assistantRunner'
import { DEFAULT_ASSISTANT_ENGINE, localEngineOptions, type AssistantEngine } from './assistantEngine'
import EnginePicker, { type EngineComputers } from './EnginePicker'

vi.mock('pages/apis/assistantModel', () => ({ getAssistantModelSettings: vi.fn() }))
const permissions = vi.hoisted(() => ({ admin: false }))
vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => permissions.admin }) }))

const SETTINGS = (model: string) => ({
  enabled: true,
  format: 'openai-chat',
  endpoint: 'https://example.invalid',
  apiKeyConfigured: true,
  model,
  limits: { maxConcurrentConversations: 2, maxTurnsPerRun: 12, maxOutputTokensPerTurn: 4096, maxRunDurationSeconds: 120 },
  testedSuccessfully: true,
})

describe('EnginePicker', () => {
  beforeEach(() => {
    permissions.admin = false
  })

  afterEach(() => {
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('showsBuiltInWithoutModelNameForNonAdminsAndSkipsAdminApiCall', () => {
    render(<EnginePicker value={DEFAULT_ASSISTANT_ENGINE} onChange={vi.fn()} active />)

    expect(screen.getByRole('button', { name: /Engine: Built-in/i })).toHaveTextContent('Built-in')
    expect(modelApi.getAssistantModelSettings).not.toHaveBeenCalled()
  })

  it('showsBuiltInWithConfiguredModelNameForAdminsAndRefreshesOnReopenWithoutCachingFailures', async () => {
    permissions.admin = true
    vi.mocked(modelApi.getAssistantModelSettings)
      .mockRejectedValueOnce(new Error('transient error'))
      .mockResolvedValueOnce(SETTINGS('metis-coder'))
      .mockResolvedValueOnce(SETTINGS('claude-sonnet'))

    const { rerender } = render(<EnginePicker value={DEFAULT_ASSISTANT_ENGINE} onChange={vi.fn()} active />)
    await waitFor(() => expect(modelApi.getAssistantModelSettings).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: /Engine:/i })).toHaveTextContent('Built-in')

    // Close and reopen: failed read was NOT cached, so it retries and loads metis-coder.
    rerender(<EnginePicker value={DEFAULT_ASSISTANT_ENGINE} onChange={vi.fn()} active={false} />)
    rerender(<EnginePicker value={DEFAULT_ASSISTANT_ENGINE} onChange={vi.fn()} active />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Engine:/i })).toHaveTextContent('Built-in · metis-coder'))

    // Close and reopen again after settings changed: refreshes to claude-sonnet.
    rerender(<EnginePicker value={DEFAULT_ASSISTANT_ENGINE} onChange={vi.fn()} active={false} />)
    rerender(<EnginePicker value={DEFAULT_ASSISTANT_ENGINE} onChange={vi.fn()} active />)
    await waitFor(() => expect(screen.getByRole('button', { name: /Engine:/i })).toHaveTextContent('Built-in · claude-sonnet'))
  })

  it('listsDisabledComingSoonToolsOnAServerThatCannotPairComputersYet', async () => {
    render(<EnginePicker value={DEFAULT_ASSISTANT_ENGINE} onChange={vi.fn()} active />)

    fireEvent.click(screen.getByRole('button', { name: /Engine:/i }))

    expect(await screen.findByText('My computer')).toBeInTheDocument()
    expect(screen.getByText('Coming soon: runs the agent on your own computer')).toBeInTheDocument()

    for (const harness of ['Claude Code', 'Codex', 'Gemini CLI']) {
      const option = screen.getByRole('menuitemradio', { name: new RegExp(harness) })
      expect(option).toHaveAttribute('aria-disabled', 'true')
      expect(option).toBeDisabled()
    }
  })

  it('keepsTheComingSoonListOnAServerThatCannotPairComputers_AndOffersNoChoiceButBuiltIn', async () => {
    const onChange = vi.fn()
    render(<EnginePicker value={DEFAULT_ASSISTANT_ENGINE} onChange={onChange} active />)

    fireEvent.click(screen.getByRole('button', { name: /Engine:/i }))

    expect(await screen.findByText('Coming soon')).toBeInTheDocument()
    expect(screen.queryByText('Connect your computer')).toBeNull()
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Built-in/ }))
    expect(onChange).toHaveBeenCalledWith({ kind: 'builtin' })
  })

  describe('with computers', () => {
    const BUILTIN: AssistantEngine = { kind: 'builtin' }
    const MAC: AssistantEngine = { kind: 'local', runnerId: 'r1', harness: 'antigravity' }
    const runner = (over: Partial<AssistantRunner> = {}): AssistantRunner => ({
      id: 'r1', name: "Mars's MacBook", platform: 'darwin-arm64', online: true, lastSeenDate: null, createdDate: '2026-12-10T00:00:00Z',
      harnesses: [{ id: 'antigravity', displayName: 'Antigravity', ready: true, problem: null }], ...over,
    })
    const computers = (runners: AssistantRunner[], over: Partial<EngineComputers> = {}): EngineComputers => ({
      availability: { builtin: true, localEngines: true },
      options: localEngineOptions(runners),
      loaded: true,
      onOpen: vi.fn(),
      onOpenMyComputer: vi.fn(),
      ...over,
    })
    const open = () => fireEvent.click(screen.getByRole('button', { name: /Engine:/i }))

    it('listsEachToolOfEachComputerWithItsOnlineState_AndChoosesOne', async () => {
      const onChange = vi.fn()
      render(<EnginePicker value={BUILTIN} onChange={onChange} computers={computers([runner()])} />)
      open()

      const item = await screen.findByRole('menuitemradio', { name: /Antigravity · Mars's MacBook/ })
      expect(item).toHaveTextContent('Online')
      fireEvent.click(item)

      expect(onChange).toHaveBeenCalledWith(MAC)
    })

    it('showsUnusableToolsDisabledWithTheReason', async () => {
      const offline = runner({ id: 'r2', name: 'Office desktop', online: false, lastSeenDate: '2026-12-15T10:00:00Z' })
      const signedOut = runner({ id: 'r3', name: 'Laptop', harnesses: [{ id: 'antigravity', displayName: 'Antigravity', ready: false, problem: 'Not signed in for Squid yet' }] })
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([offline, signedOut])} />)
      open()

      const offlineItem = await screen.findByRole('menuitemradio', { name: /Office desktop/ })
      expect(offlineItem).toBeDisabled()
      expect(offlineItem).toHaveTextContent(/Offline · last seen/)

      const signedOutItem = screen.getByRole('menuitemradio', { name: /Laptop/ })
      expect(signedOutItem).toBeDisabled()
      expect(signedOutItem).toHaveTextContent('Not signed in for Squid yet')
    })

    it('showsTheEngineInUseOnTheTriggerWithTheTotalLabel', () => {
      render(<EnginePicker value={MAC} onChange={vi.fn()} computers={computers([runner()])} />)

      expect(screen.getByTestId('engine-picker')).toHaveTextContent("Antigravity · Mars's MacBook")
    })

    it('offersToConnectAComputerWhenThereIsNone', async () => {
      const set = computers([])
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={set} />)
      open()

      fireEvent.click(await screen.findByRole('menuitem', { name: 'Connect your computer' }))

      expect(set.onOpenMyComputer).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('menu')).toBeNull()
    })

    it('offersToManageComputersWhenThereAreSome', async () => {
      const set = computers([runner()])
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={set} />)
      open()

      fireEvent.click(await screen.findByRole('menuitem', { name: 'Manage my computers' }))

      expect(set.onOpenMyComputer).toHaveBeenCalledTimes(1)
    })

    it('saysWhenAnAdministratorSwitchedComputersOff_AndListsNone', async () => {
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([runner()], { availability: { builtin: true, localEngines: false } })} />)
      open()

      expect(await screen.findByTestId('engine-local-off')).toHaveTextContent('Switched off by an administrator.')
      expect(screen.queryByRole('menuitemradio', { name: /Antigravity/ })).toBeNull()
    })

    it('disablesBuiltInWithAReasonWhenItIsNotSetUp_AndShowsConnectForNoEngineAtAll', async () => {
      render(<EnginePicker value={null} onChange={vi.fn()} computers={computers([], { availability: { builtin: false, localEngines: true } })} />)

      expect(screen.getByTestId('engine-picker')).toHaveTextContent('Connect your computer')
      open()

      const builtin = await screen.findByRole('menuitemradio', { name: /Built-in/ })
      expect(builtin).toBeDisabled()
      expect(builtin).toHaveTextContent('Not set up on this server yet')
    })

    it('saysItIsLookingWhileTheComputersAreRead', async () => {
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([], { loaded: false })} />)
      open()

      expect(await screen.findByText('Looking for your computers…')).toBeInTheDocument()
    })

    it('readsTheComputersAgainEachTimeTheMenuOpens', () => {
      const set = computers([runner()])
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={set} />)

      open()
      expect(set.onOpen).toHaveBeenCalledTimes(1)
    })

    it('opensWhenAskedFromOutsideOnceAndSaysSo', async () => {
      const handled = vi.fn()
      const { rerender } = render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([runner()])} openRequested onOpenHandled={handled} />)

      expect(await screen.findByRole('menu', { name: 'Agent engine' })).toBeInTheDocument()
      expect(handled).toHaveBeenCalledTimes(1)

      rerender(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([runner()])} openRequested={false} onOpenHandled={handled} />)
      expect(handled).toHaveBeenCalledTimes(1)
    })

    it('supportsArrowKeyNavigationSkippingDisabledToolsAndEscapeClosesMenuReturningFocusToTrigger', async () => {
      const offline = runner({ id: 'r2', name: 'Office desktop', online: false })
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([runner(), offline])} />)

      const trigger = screen.getByRole('button', { name: /Engine:/i })
      fireEvent.click(trigger)

      const menu = await screen.findByRole('menu', { name: 'Agent engine' })
      const builtinItem = screen.getByRole('menuitemradio', { name: /Built-in/ })
      const macItem = screen.getByRole('menuitemradio', { name: /Mars's MacBook/ })
      const manage = screen.getByRole('menuitem', { name: 'Manage my computers' })

      await waitFor(() => expect(document.activeElement).toBe(builtinItem))
      fireEvent.keyDown(menu, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(macItem)
      fireEvent.keyDown(menu, { key: 'ArrowDown' })
      expect(document.activeElement).toBe(manage)
      fireEvent.keyDown(menu, { key: 'ArrowUp' })
      expect(document.activeElement).toBe(macItem)

      fireEvent.keyDown(menu, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('menu', { name: 'Agent engine' })).toBeNull())
      expect(document.activeElement).toBe(trigger)
    })
  })
})
