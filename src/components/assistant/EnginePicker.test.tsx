import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as modelApi from 'pages/apis/assistantModel'
import { DEFAULT_ASSISTANT_ENGINE } from './assistantEngine'
import EnginePicker from './EnginePicker'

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

  it('listsDisabledMyComputerHarnessesWithComingSoonExplanation', async () => {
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

  it('supportsArrowKeyNavigationAndEscapeClosesMenuReturningFocusToTrigger', async () => {
    const onChange = vi.fn()
    render(
      <EnginePicker
        value={DEFAULT_ASSISTANT_ENGINE}
        onChange={onChange}
        active
        localOptions={[
          { id: 'claude-code', name: 'Claude Code', available: true },
          { id: 'codex', name: 'Codex', available: false },
          { id: 'gemini-cli', name: 'Gemini CLI', available: true },
        ]}
      />,
    )

    const trigger = screen.getByRole('button', { name: /Engine:/i })
    fireEvent.click(trigger)

    const menu = await screen.findByRole('menu', { name: 'Agent engine' })
    const builtinItem = screen.getByRole('menuitemradio', { name: /Built-in/ })
    const claudeItem = screen.getByRole('menuitemradio', { name: /Claude Code/ })
    const geminiItem = screen.getByRole('menuitemradio', { name: /Gemini CLI/ })

    await waitFor(() => expect(document.activeElement).toBe(builtinItem))

    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(claudeItem)

    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(geminiItem)

    fireEvent.keyDown(menu, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(claudeItem)

    fireEvent.keyDown(menu, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu', { name: 'Agent engine' })).toBeNull())
    expect(document.activeElement).toBe(trigger)
  })
})
