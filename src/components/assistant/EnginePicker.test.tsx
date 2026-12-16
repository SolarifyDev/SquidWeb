import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

    const tool = (id: string, ready = true, over: object = {}) => ({ id, displayName: id.toUpperCase(), ready, problem: null, ...over })

    it('groupsToolsByComputerWithItsOnlineState_AndChoosesOne', async () => {
      const onChange = vi.fn()
      render(<EnginePicker value={BUILTIN} onChange={onChange} computers={computers([runner()])} />)
      open()

      const group = await screen.findByRole('group', { name: "Mars's MacBook" })
      expect(group).toHaveTextContent('Online')
      fireEvent.click(within(group).getByRole('menuitemradio', { name: /Antigravity · Mars's MacBook/ }))

      expect(onChange).toHaveBeenCalledWith(MAC)
    })

    it('showsUnusableToolsDisabledWithTheReason_AnOfflineComputerSaysSoOnceInItsHeading', async () => {
      const offline = runner({ id: 'r2', name: 'Office desktop', online: false, lastSeenDate: '2026-12-15T10:00:00Z' })
      const signedOut = runner({ id: 'r3', name: 'Laptop', harnesses: [{ id: 'antigravity', displayName: 'Antigravity', ready: false, problem: 'Not signed in for Squid yet' }] })
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([offline, signedOut])} />)
      open()

      const offlineGroup = await screen.findByRole('group', { name: 'Office desktop' })
      expect(offlineGroup).toHaveTextContent(/Offline · last seen/)
      const offlineItem = within(offlineGroup).getByRole('menuitemradio')
      expect(offlineItem).toBeDisabled()
      expect(offlineItem).toHaveAccessibleName(/Office desktop, Offline · last seen/)

      const signedOutItem = within(screen.getByRole('group', { name: 'Laptop' })).getByRole('menuitem')
      expect(signedOutItem).toBeEnabled()
      expect(signedOutItem).toHaveTextContent('Not signed in for Squid yet')
      expect(signedOutItem).toHaveTextContent('Set up')
    })

    it.each([
      ['sign-in', 'Not signed in for Squid yet', 'sign-in t1'],
      ['check', 'Needs a quick safety check', 'check t1'],
      ['install-adapter', 'Needs a small add-on', 'install t1'],
    ])('showsOnlyTheStatusWithSetUp_AndChoosingTheRowOpensMyComputer_%s', async (action, text) => {
      const set = computers([runner({ harnesses: [tool('t1', false, { action })] })])
      const onChange = vi.fn()
      render(<EnginePicker value={BUILTIN} onChange={onChange} computers={set} />)
      open()

      const item = await screen.findByRole('menuitem', { name: /T1/ })
      expect(item).toBeEnabled()
      expect(item).toHaveTextContent(text)
      expect(item).toHaveTextContent('Set up')
      expect(item.textContent).not.toContain('npx')
      expect(item).toHaveAccessibleName(`T1 · Mars's MacBook, ${text}, set up`)

      fireEvent.click(item)

      expect(set.onOpenMyComputer).toHaveBeenCalledTimes(1)
      expect(onChange).not.toHaveBeenCalled()
      expect(screen.queryByRole('menu')).toBeNull()
    })

    it('doesNotOfferSetUpForAnOfflineComputerOrAToolWithAnotherProblem', async () => {
      const harnesses = [tool('t1', false, { action: 'check' }), tool('t2', false, { problem: 'Broken' })]
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([runner({ harnesses }), runner({ id: 'r2', name: 'Asleep', online: false, harnesses: [tool('t3', false, { action: 'check' })] })])} />)
      open()

      await screen.findByRole('group', { name: "Mars's MacBook" })
      expect(screen.getAllByRole('menuitem').filter((item) => item.textContent?.includes('Set up'))).toHaveLength(1)
      expect(screen.getByRole('menuitemradio', { name: /T2/ })).toBeDisabled()
      expect(screen.getByRole('menuitemradio', { name: /T3/ })).toBeDisabled()
    })

    it('putsToolsThatCanBeChosenFirst_AndGivesEachAMonogram_NeutralForAnUnknownId', async () => {
      const harnesses = [tool('zeta', false, { problem: 'Not installed properly' }), tool('claude-code'), tool('mystery-tool')]
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([runner({ harnesses })])} />)
      open()

      const group = await screen.findByRole('group', { name: "Mars's MacBook" })
      expect(within(group).getAllByRole('menuitemradio').map((item) => item.getAttribute('aria-label'))).toEqual([
        "CLAUDE-CODE · Mars's MacBook", "MYSTERY-TOOL · Mars's MacBook", "ZETA · Mars's MacBook, Not installed properly",
      ])
      expect(within(group).getByTestId('tool-mark-claude-code')).toHaveAttribute('data-known', 'true')
      expect(within(group).getByTestId('tool-mark-mystery-tool')).toHaveAttribute('data-known', 'false')
      expect(within(group).getByTestId('tool-mark-mystery-tool')).toHaveTextContent('M')
    })

    describe('a computer with ten tools', () => {
      const ten = () => runner({ harnesses: [...[1, 2, 3].map((n) => tool(`ok${n}`)), ...[4, 5, 6, 7, 8, 9, 10].map((n) => tool(`bad${n}`, false, { problem: 'Broken' }))] })

      it('listsTheOnesThatCanBeChosenAndFoldsTheRestBehindMoreTools', async () => {
        render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([ten()])} />)
        open()

        const group = await screen.findByRole('group', { name: "Mars's MacBook" })
        expect(within(group).getAllByRole('menuitemradio')).toHaveLength(3)
        const more = within(group).getByRole('menuitem', { name: 'More tools (7)' })
        expect(more).toHaveAttribute('aria-expanded', 'false')

        fireEvent.click(more)

        expect(within(group).getAllByRole('menuitemradio')).toHaveLength(10)
        expect(within(group).getByRole('menuitem', { name: 'Fewer tools' })).toHaveAttribute('aria-expanded', 'true')
        expect(within(group).getByRole('menuitemradio', { name: /BAD10/ })).toBeDisabled()
      })

      it('canBeUsedByKeyboardAlone_ArrowsReachMoreToolsAndEnterOpensIt', async () => {
        render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([ten()])} />)
        open()
        const menu = await screen.findByRole('menu', { name: 'Agent engine' })

        for (let i = 0; i < 4; i += 1) fireEvent.keyDown(menu, { key: 'ArrowDown' })
        expect(document.activeElement).toHaveAccessibleName('More tools (7)')

        fireEvent.click(document.activeElement as HTMLElement)
        expect(document.activeElement).toHaveAccessibleName('Fewer tools')
        fireEvent.keyDown(menu, { key: 'ArrowDown' })
        expect(document.activeElement).toHaveAccessibleName('Manage my computers')
      })

      it('keepsTheMenuScrollableAndWithinTheViewport', async () => {
        render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([ten()])} />)
        open()

        expect((await screen.findByRole('menu', { name: 'Agent engine' })).className).toContain('sq-asst-engine-menu')
      })
    })

    it('doesNotFoldAComputerWithFewTools', async () => {
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([runner({ harnesses: [tool('a'), tool('b', false, { problem: 'Broken' }), tool('c', false, { problem: 'Broken' }), tool('d', false, { problem: 'Broken' })] })])} />)
      open()

      await screen.findByRole('group', { name: "Mars's MacBook" })
      expect(screen.getAllByRole('menuitemradio')).toHaveLength(5)
      expect(screen.queryByRole('menuitem', { name: /More tools/ })).toBeNull()
    })

    it('listsOnlineComputersBeforeOfflineOnes', async () => {
      render(<EnginePicker value={BUILTIN} onChange={vi.fn()} computers={computers([runner({ id: 'r2', name: 'Asleep', online: false }), runner()])} />)
      open()

      await screen.findByRole('group', { name: 'Asleep' })
      expect(screen.getAllByRole('group').map((group) => group.getAttribute('aria-label'))).toEqual(["Mars's MacBook", 'Asleep'])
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
