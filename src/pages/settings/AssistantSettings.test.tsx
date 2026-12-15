import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import * as api from 'pages/apis/assistantModel'
import { ApiError } from 'utils/request'
import { message } from 'antd'
import { AssistantSettings } from './AssistantSettings'

vi.mock('pages/apis/assistantModel', () => ({
  getAssistantModelSettings: vi.fn(),
  getAssistantModelFormats: vi.fn(),
  saveAssistantModelSettings: vi.fn(),
  testAssistantModelConnection: vi.fn(),
}))

const mocked = vi.mocked(api)

const LIMITS: api.AssistantModelLimits = { maxConcurrentConversations: 3, maxTurnsPerRun: 25, maxOutputTokensPerTurn: 4096, maxRunDurationSeconds: 300 }
const FORMAT: api.AssistantModelFormat = {
  kind: 'openai-chat',
  displayName: 'OpenAI chat',
  fields: [
    { key: 'endpoint', label: 'Endpoint', kind: 'Text', required: true, default: 'https://api.openai.com/v1' },
    { key: 'apiKey', label: 'API key', kind: 'Secret', required: true },
    { key: 'model', label: 'Model', kind: 'Text', required: true },
  ],
}
const SAVED: api.AssistantModelSettings = { enabled: false, format: 'openai-chat', endpoint: 'https://api.openai.com/v1', apiKeyConfigured: true, model: 'gpt-x', limits: LIMITS, testedSuccessfully: false }

async function renderPage(settings = SAVED) {
  mocked.getAssistantModelSettings.mockResolvedValue(settings)
  mocked.getAssistantModelFormats.mockResolvedValue([FORMAT])
  render(<AssistantSettings />)
  await screen.findByText('Enable the assistant')
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let successToast: MockInstance<any[], any>

describe('AssistantSettings', () => {
  beforeEach(() => {
    successToast = vi.spyOn(message, 'success').mockImplementation((() => {}) as never)
    mocked.saveAssistantModelSettings.mockImplementation(async (command) => ({ ...SAVED, ...command, apiKeyConfigured: true, testedSuccessfully: true }))
  })

  afterEach(() => {
    successToast.mockRestore()
    vi.resetAllMocks()
    document.body.innerHTML = ''
  })

  it('rendersTheFormatsFieldsAndShowsTheStoredKeyAsConfigured', async () => {
    await renderPage()

    expect(screen.getByLabelText(/Endpoint/)).toHaveValue('https://api.openai.com/v1')
    expect(screen.getByLabelText(/^Model\*?$/)).toHaveValue('gpt-x')
    expect(screen.getByPlaceholderText(/Unchanged/)).toHaveValue('')
    expect(screen.getByLabelText('Max turns per run')).toHaveValue('25')
  })

  it('doesNotSendTheKeyUnlessItWasTyped', async () => {
    await renderPage()

    click('Save')

    await waitFor(() => expect(mocked.saveAssistantModelSettings).toHaveBeenCalled())
    const command = mocked.saveAssistantModelSettings.mock.calls[0][0]
    expect('apiKey' in command).toBe(false)
    expect(command).toMatchObject({ enabled: false, format: 'openai-chat', endpoint: 'https://api.openai.com/v1', model: 'gpt-x', limits: LIMITS })
  })

  it('sendsTheKeyWhenTypedForBothTestAndSave', async () => {
    mocked.testAssistantModelConnection.mockResolvedValue({ passed: true, checks: [] })
    await renderPage()

    fireEvent.change(screen.getByPlaceholderText(/Unchanged/), { target: { value: 'sk-new' } })
    click('Test connection')
    await waitFor(() => expect(mocked.testAssistantModelConnection).toHaveBeenCalledWith({ format: 'openai-chat', endpoint: 'https://api.openai.com/v1', model: 'gpt-x', apiKey: 'sk-new' }))

    fireEvent.change(screen.getByPlaceholderText(/Unchanged/), { target: { value: 'sk-new' } })
    click('Save')
    await waitFor(() => expect(mocked.saveAssistantModelSettings.mock.calls[0][0]).toMatchObject({ apiKey: 'sk-new' }))
  })

  it('showsEachCheckWithItsReasonAndTheFixForAFailure', async () => {
    mocked.testAssistantModelConnection.mockResolvedValue({
      passed: false,
      checks: [
        { name: 'Reach the endpoint', passed: true, reason: 'The endpoint answered.' },
        { name: 'Authenticate', passed: false, reason: 'The provider refused the key.', suggestion: 'Enter a valid API key.' },
      ],
    })
    await renderPage()

    click('Test connection')

    const result = within(await screen.findByTestId('test-result'))
    expect(result.getByText('Some checks failed.')).toBeInTheDocument()
    expect(result.getByText('The endpoint answered.')).toBeInTheDocument()
    expect(result.getByText('The provider refused the key.')).toBeInTheDocument()
    expect(result.getByText('Fix: Enter a valid API key.')).toBeInTheDocument()
    expect(result.getAllByRole('img', { name: 'Passed' })).toHaveLength(1)
    expect(result.getAllByRole('img', { name: 'Failed' })).toHaveLength(1)
  })

  it('pointsAtTheTestButtonWhenTheServerRefusesToEnableWithoutAPassingTest', async () => {
    mocked.saveAssistantModelSettings.mockRejectedValue(new ApiError('server words', 409, 409, { errorKind: 'AssistantModelNotTested' }))
    await renderPage()

    fireEvent.click(screen.getByLabelText('Enable the assistant'))
    expect(screen.getByText('Run Test connection before saving with the assistant enabled.')).toBeInTheDocument()
    click('Save')

    expect(await screen.findByText(/run Test connection for exactly these settings first/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Test connection' })).toHaveAttribute('data-highlight', 'true')
    expect(successToast).not.toHaveBeenCalled()
  })

  it('highlightsTheKeyFieldWhenTheKeyMustBeEnteredAgain', async () => {
    mocked.saveAssistantModelSettings.mockRejectedValue(new ApiError('server words', 400, 400, { errorKind: 'AssistantModelKeyNeedsReentry' }))
    await renderPage()

    click('Save')

    expect(await screen.findByText('Enter the API key again')).toBeInTheDocument()
    expect(screen.getByText(/the stored key cannot be reused/)).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/Unchanged/)).toHaveAttribute('aria-invalid', 'true')
  })

  it('showsTheServersMessageForAKindItDoesNotKnow', async () => {
    mocked.saveAssistantModelSettings.mockRejectedValue(new ApiError('Reload them and try again', 409, 409, { errorKind: 'AssistantModelSettingsConcurrentChange' }))
    await renderPage()

    click('Save')

    expect(await screen.findByText('Reload them and try again')).toBeInTheDocument()
  })

  it('stopsTheHintOnceTheTestPassed_AndSavesEnabled', async () => {
    mocked.testAssistantModelConnection.mockResolvedValue({ passed: true, checks: [{ name: 'Reach', passed: true, reason: 'ok' }] })
    await renderPage()

    fireEvent.click(screen.getByLabelText('Enable the assistant'))
    click('Test connection')
    await screen.findByText('Every check passed.')
    expect(screen.queryByText('Run Test connection before saving with the assistant enabled.')).toBeNull()

    click('Save')

    await waitFor(() => expect(mocked.saveAssistantModelSettings.mock.calls[0][0]).toMatchObject({ enabled: true }))
    await waitFor(() => expect(successToast).toHaveBeenCalledWith('Settings saved.'))
  })

  it('requiresAKeyWhenNoneIsStored', async () => {
    await renderPage({ ...SAVED, apiKeyConfigured: false })

    click('Save')

    expect(await screen.findByText('API key is required')).toBeInTheDocument()
    expect(mocked.saveAssistantModelSettings).not.toHaveBeenCalled()
  })

  it('keepsTheActionRowAboveEveryMessageSoTheButtonsNeverMove', async () => {
    mocked.testAssistantModelConnection.mockResolvedValue({ passed: true, checks: [{ name: 'Reach', passed: true, reason: 'ok' }] })
    await renderPage()
    const test = screen.getByRole('button', { name: 'Test connection' })

    click('Test connection')
    const result = await screen.findByTestId('test-result')

    expect(test.compareDocumentPosition(result) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('showsALoadFailure', async () => {
    mocked.getAssistantModelSettings.mockRejectedValue(new Error('Forbidden'))
    mocked.getAssistantModelFormats.mockResolvedValue([])
    render(<AssistantSettings />)

    expect(await screen.findByText('Forbidden')).toBeInTheDocument()
  })
})
