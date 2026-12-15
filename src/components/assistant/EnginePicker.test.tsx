import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as modelApi from 'pages/apis/assistantModel'
import { DEFAULT_ASSISTANT_ENGINE } from './assistantEngine'
import EnginePicker from './EnginePicker'
import { clearBuiltinModelCache } from './useBuiltinModelName'

vi.mock('pages/apis/assistantModel', () => ({ getAssistantModelSettings: vi.fn() }))
const permissions = vi.hoisted(() => ({ admin: false }))
vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ hasPermission: () => permissions.admin }) }))

describe('EnginePicker', () => {
  beforeEach(() => {
    permissions.admin = false
    clearBuiltinModelCache()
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

  it('showsBuiltInWithConfiguredModelNameForAdmins', async () => {
    permissions.admin = true
    vi.mocked(modelApi.getAssistantModelSettings).mockResolvedValue({
      enabled: true,
      format: 'openai-chat',
      endpoint: 'https://example.invalid',
      apiKeyConfigured: true,
      model: 'metis-coder',
      limits: { maxConcurrentConversations: 2, maxTurnsPerRun: 12, maxOutputTokensPerTurn: 4096, maxRunDurationSeconds: 120 },
      testedSuccessfully: true,
    })

    render(<EnginePicker value={DEFAULT_ASSISTANT_ENGINE} onChange={vi.fn()} active />)

    await waitFor(() => expect(screen.getByRole('button', { name: /Engine:/i })).toHaveTextContent('Built-in · metis-coder'))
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
})
