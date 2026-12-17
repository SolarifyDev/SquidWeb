import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import * as api from 'pages/apis/assistantModel'
import { ApiError } from 'utils/request'
import { message } from 'antd'
import * as engineApi from 'pages/apis/assistantEngineSettings'
import { AssistantSettings } from './AssistantSettings'

vi.mock('pages/apis/assistantEngineSettings', () => ({ getAssistantEngineSettings: vi.fn().mockResolvedValue({ allowLocalEngines: true }), saveAssistantEngineSettings: vi.fn() }))
vi.mock('pages/apis/assistantModel', () => ({
  getAssistantModelSettings: vi.fn(),
  getAssistantModelFormats: vi.fn(),
  saveAssistantModelSettings: vi.fn(),
  testAssistantModelConnection: vi.fn(),
}))

const mocked = vi.mocked(api)

const LIMITS: api.AssistantModelLimits = { maxConcurrentConversations: 3, maxTurnsPerRun: 25, maxOutputTokensPerTurn: 4096, maxRunDurationSeconds: 300 }
const NO_OPTIONS: api.AssistantModelOptions = { maxRunMinutes: null, maxSteps: null, maxOutputTokens: null, contextWindowTokens: null, maxConcurrentRuns: null, extraRequestFields: null }
const DESCRIPTORS: api.AssistantModelOptionDescriptor[] = [
  { key: 'maxRunMinutes', label: 'Max run time (minutes)', kind: 'Integer', helpText: 'The longest one run may take.', defaultText: 'No limit', defaultValue: null, min: 1, max: 1440 },
  { key: 'maxSteps', label: 'Max model calls per run', kind: 'Integer', helpText: 'The most times one run may call the model.', defaultText: '200', defaultValue: 200, min: 1, max: 1000 },
  { key: 'maxOutputTokens', label: 'Max output tokens per call', kind: 'Integer', helpText: 'The most tokens in one answer.', defaultText: 'Not sent', defaultValue: null, min: 256, max: 200000 },
  { key: 'contextWindowTokens', label: 'Context window (tokens)', kind: 'Integer', helpText: 'The model context window.', defaultText: '128000', defaultValue: 128000, min: 8000, max: 2000000 },
  { key: 'maxConcurrentRuns', label: 'Max concurrent runs (per replica)', kind: 'Integer', helpText: 'Runs at the same time.', defaultText: '10', defaultValue: 10, min: 1, max: 100 },
  { key: 'extraRequestFields', label: 'Extra request fields', kind: 'JsonObject', helpText: 'A JSON object merged into every request body.', defaultText: 'Nothing added', maxLength: 8192 },
]
const FORMAT: api.AssistantModelFormat = {
  kind: 'openai-chat',
  displayName: 'OpenAI chat',
  options: DESCRIPTORS,
  fields: [
    { key: 'endpoint', label: 'Endpoint', kind: 'Text', required: true, default: 'https://api.openai.com/v1' },
    { key: 'apiKey', label: 'API key', kind: 'Secret', required: true },
    { key: 'model', label: 'Model', kind: 'Text', required: true },
  ],
}
const SAVED: api.AssistantModelSettings = { enabled: false, format: 'openai-chat', endpoint: 'https://api.openai.com/v1', apiKeyConfigured: true, model: 'gpt-x', options: NO_OPTIONS, testedSuccessfully: false }

async function renderPage(settings: api.AssistantModelSettings = SAVED, format: api.AssistantModelFormat = FORMAT) {
  mocked.getAssistantModelSettings.mockResolvedValue(settings)
  mocked.getAssistantModelFormats.mockResolvedValue([format])
  render(<AssistantSettings />)
  await screen.findByText('Enable the assistant')
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const advancedHeader = () => screen.getByRole('button', { name: /^Advanced/ })
const openAdvanced = () => fireEvent.click(advancedHeader())
const field = (label: string) => screen.getByLabelText(label)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let successToast: MockInstance<any[], any>

describe('AssistantSettings', () => {
  beforeEach(() => {
    vi.mocked(engineApi.getAssistantEngineSettings).mockResolvedValue({ allowLocalEngines: true })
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
  })

  it('doesNotSendTheKeyUnlessItWasTyped', async () => {
    await renderPage()

    click('Save')

    await waitFor(() => expect(mocked.saveAssistantModelSettings).toHaveBeenCalled())
    const command = mocked.saveAssistantModelSettings.mock.calls[0][0]
    expect('apiKey' in command).toBe(false)
    expect(command).toMatchObject({ enabled: false, format: 'openai-chat', endpoint: 'https://api.openai.com/v1', model: 'gpt-x', options: NO_OPTIONS })
    expect('limits' in command).toBe(false)
  })

  it('sendsTheKeyWhenTypedForBothTestAndSave', async () => {
    mocked.testAssistantModelConnection.mockResolvedValue({ passed: true, checks: [] })
    await renderPage()

    fireEvent.change(screen.getByPlaceholderText(/Unchanged/), { target: { value: 'sk-new' } })
    click('Test connection')
    await waitFor(() => expect(mocked.testAssistantModelConnection).toHaveBeenCalledWith({ format: 'openai-chat', endpoint: 'https://api.openai.com/v1', model: 'gpt-x', apiKey: 'sk-new', options: NO_OPTIONS }, expect.any(AbortSignal)))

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

  describe('Advanced section', () => {
    it('isCollapsedByDefault_WithTheSettingsOutOfTheWay', async () => {
      await renderPage()

      expect(advancedHeader()).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByLabelText('Max model calls per run')).toBeNull()
    })

    it('rendersEverySettingFromTheDescriptors_WithVisibleHelpAndTheDefaultAsPlaceholder', async () => {
      await renderPage()
      openAdvanced()

      for (const descriptor of DESCRIPTORS) {
        expect(field(descriptor.label)).toBeInTheDocument()
        expect(screen.getByText(descriptor.helpText!)).toBeInTheDocument()
      }
      expect(field('Max run time (minutes)')).toHaveAttribute('placeholder', 'No limit')
      expect(field('Max model calls per run')).toHaveAttribute('placeholder', '200')
      expect(field('Extra request fields')).toHaveAttribute('placeholder', 'Nothing added')
      expect(screen.getByText('Empty uses the default: No limit')).toBeInTheDocument()
      expect(screen.getByText('Empty uses the default: 200')).toBeInTheDocument()
    })

    it('neverFillsADefaultInAsAValue', async () => {
      await renderPage()
      openAdvanced()

      expect(field('Max model calls per run')).toHaveValue('')
      expect(field('Context window (tokens)')).toHaveValue('')
      expect(field('Extra request fields')).toHaveValue('')
    })

    it('showsAValueTheServerHolds_AndAnObjectAsText', async () => {
      await renderPage({ ...SAVED, options: { ...NO_OPTIONS, maxSteps: 50, extraRequestFields: { temperature: 0.2 } } })
      openAdvanced()

      expect(field('Max model calls per run')).toHaveValue('50')
      expect((field('Extra request fields') as HTMLTextAreaElement).value).toContain('"temperature": 0.2')
    })

    it('showsAnExampleOfTheJsonObjectNextToTheField', async () => {
      await renderPage()
      openAdvanced()

      expect(screen.getByText('{"temperature": 0.2}')).toBeInTheDocument()
    })

    it('rendersASettingTheServerAddsLaterWithoutAWebChange', async () => {
      const added: api.AssistantModelOptionDescriptor = { key: 'maxToolCalls', label: 'Max tool calls', kind: 'Integer', helpText: 'Tool calls per run.', defaultText: '40', min: 1, max: 99 }
      await renderPage({ ...SAVED, options: { ...NO_OPTIONS, maxToolCalls: null } }, { ...FORMAT, options: [...DESCRIPTORS, added] })
      openAdvanced()

      fireEvent.change(field('Max tool calls'), { target: { value: '12' } })
      click('Save')

      await waitFor(() => expect(mocked.saveAssistantModelSettings.mock.calls[0][0].options).toMatchObject({ maxToolCalls: 12, maxSteps: null }))
    })

    it('showsAKindItDoesNotKnowReadOnly_AndKeepsItOnSave', async () => {
      const unknown: api.AssistantModelOptionDescriptor = { key: 'idleSeconds', label: 'Idle seconds', kind: 'Duration', helpText: 'Some new thing.', defaultText: 'Never' }
      await renderPage({ ...SAVED, options: { ...NO_OPTIONS, idleSeconds: 'PT5M' } }, { ...FORMAT, options: [...DESCRIPTORS, unknown] })
      expect(advancedHeader()).toHaveTextContent('Advanced · 1 changed')
      openAdvanced()

      expect(field('Idle seconds')).toHaveAttribute('readonly')
      expect(field('Idle seconds')).toHaveValue('PT5M')
      click('Save')

      await waitFor(() => expect(mocked.saveAssistantModelSettings.mock.calls[0][0].options).toMatchObject({ idleSeconds: 'PT5M' }))
    })

    it('countsTheSettingsThatDifferFromTheDefaults_InTheHeader', async () => {
      await renderPage()
      expect(advancedHeader()).toHaveTextContent(/^Advanced$/)

      openAdvanced()
      fireEvent.change(field('Max model calls per run'), { target: { value: '50' } })
      expect(advancedHeader()).toHaveTextContent('Advanced · 1 changed')

      fireEvent.change(field('Extra request fields'), { target: { value: '{"temperature": 0.2}' } })
      expect(advancedHeader()).toHaveTextContent('Advanced · 2 changed')

      fireEvent.change(field('Max model calls per run'), { target: { value: '' } })
      expect(advancedHeader()).toHaveTextContent('Advanced · 1 changed')
    })

    it('countsFromTheStartForSettingsTheServerAlreadyHolds', async () => {
      await renderPage({ ...SAVED, options: { ...NO_OPTIONS, maxRunMinutes: 30, maxSteps: 50 } })

      expect(advancedHeader()).toHaveTextContent('Advanced · 2 changed')
    })

    it('resetsEverySettingToTheDefaultWithOneAction_AndSendsNulls', async () => {
      await renderPage({ ...SAVED, options: { ...NO_OPTIONS, maxRunMinutes: 30, extraRequestFields: { a: 1 } } })
      openAdvanced()

      click('Reset to defaults')

      expect(field('Max run time (minutes)')).toHaveValue('')
      expect(field('Extra request fields')).toHaveValue('')
      expect(advancedHeader()).toHaveTextContent(/^Advanced$/)
      click('Save')
      await waitFor(() => expect(mocked.saveAssistantModelSettings.mock.calls[0][0].options).toEqual(NO_OPTIONS))
    })

    it('sendsTheSameOptionsOnTestAndOnSave_SoEnablingIsNotRefusedAsNotTested', async () => {
      mocked.testAssistantModelConnection.mockResolvedValue({ passed: true, checks: [] })
      await renderPage()
      openAdvanced()
      fireEvent.change(field('Max run time (minutes)'), { target: { value: '30' } })
      fireEvent.change(field('Extra request fields'), { target: { value: '{"temperature": 0.2}' } })

      click('Test connection')
      await waitFor(() => expect(mocked.testAssistantModelConnection).toHaveBeenCalled())
      click('Save')
      await waitFor(() => expect(mocked.saveAssistantModelSettings).toHaveBeenCalled())

      const tested = mocked.testAssistantModelConnection.mock.calls[0][0].options
      const saved = mocked.saveAssistantModelSettings.mock.calls[0][0].options
      expect(tested).toEqual({ ...NO_OPTIONS, maxRunMinutes: 30, extraRequestFields: { temperature: 0.2 } })
      expect(saved).toEqual(tested)
    })

    it('asksForANewTestWhenASettingChangesAfterATestPassed', async () => {
      mocked.testAssistantModelConnection.mockResolvedValue({ passed: true, checks: [] })
      await renderPage()
      fireEvent.click(screen.getByLabelText('Enable the assistant'))
      click('Test connection')
      await screen.findByText('Every check passed.')
      expect(screen.queryByText('Run Test connection before saving with the assistant enabled.')).toBeNull()

      openAdvanced()
      fireEvent.change(field('Max model calls per run'), { target: { value: '50' } })

      expect(screen.getByText('Run Test connection before saving with the assistant enabled.')).toBeInTheDocument()
      expect(screen.queryByText('Every check passed.')).toBeNull()
    })

    it('checksJsonWhenTheFieldIsLeft_AndSaysWhereItFails', async () => {
      await renderPage()
      openAdvanced()

      fireEvent.change(field('Extra request fields'), { target: { value: '{\n  "a": 1,\n  "b": }' } })
      expect(screen.queryByText(/Not valid JSON/)).toBeNull()
      fireEvent.blur(field('Extra request fields'))

      expect(await screen.findByText(/Not valid JSON at line 3, column 8/)).toBeInTheDocument()
      expect(field('Extra request fields')).toHaveAttribute('aria-invalid', 'true')

      fireEvent.change(field('Extra request fields'), { target: { value: '{"a": 1}' } })
      fireEvent.blur(field('Extra request fields'))
      await waitFor(() => expect(screen.queryByText(/Not valid JSON/)).toBeNull())
    })

    it('refusesJsonThatIsNotAnObject', async () => {
      await renderPage()
      openAdvanced()

      fireEvent.change(field('Extra request fields'), { target: { value: '[1, 2]' } })
      fireEvent.blur(field('Extra request fields'))

      expect(await screen.findByText(/Must be a JSON object/)).toBeInTheDocument()
    })

    it('doesNotSendWhileASettingIsInvalid_AndOpensTheSectionThatHoldsTheError', async () => {
      await renderPage()
      openAdvanced()
      fireEvent.change(field('Max run time (minutes)'), { target: { value: '5000' } })
      openAdvanced()
      expect(advancedHeader()).toHaveAttribute('aria-expanded', 'false')

      click('Save')

      await waitFor(() => expect(advancedHeader()).toHaveAttribute('aria-expanded', 'true'))
      expect(screen.getByText(/Enter a whole number from 1 to 1440/)).toBeInTheDocument()
      expect(mocked.saveAssistantModelSettings).not.toHaveBeenCalled()

      click('Test connection')
      expect(mocked.testAssistantModelConnection).not.toHaveBeenCalled()
    })

    it('staysClosedWhenNothingInItHasAnError', async () => {
      await renderPage()
      fireEvent.change(screen.getByLabelText(/Endpoint/), { target: { value: '' } })

      click('Save')

      await screen.findByText('Endpoint is required')
      expect(advancedHeader()).toHaveAttribute('aria-expanded', 'false')
    })

    it('putsAServerComplaintOnTheSettingItNames_AndOpensTheSection', async () => {
      mocked.saveAssistantModelSettings.mockRejectedValue(new ApiError('"Extra request fields" may not contain "model"', 400, 400, {}))
      await renderPage()

      click('Save')

      await waitFor(() => expect(advancedHeader()).toHaveAttribute('aria-expanded', 'true'))
      expect(field('Extra request fields')).toHaveAttribute('aria-invalid', 'true')
    })

    it('keepsWhatWasTypedWhenTheSectionIsCollapsedAndOpenedAgain', async () => {
      await renderPage()
      openAdvanced()
      fireEvent.change(field('Max model calls per run'), { target: { value: '50' } })

      openAdvanced()
      openAdvanced()

      expect(field('Max model calls per run')).toHaveValue('50')
    })

    it('showsTheSavedValuesAfterASave', async () => {
      mocked.saveAssistantModelSettings.mockImplementation(async (command) => ({ ...SAVED, ...command, options: { ...command.options, maxSteps: 51 } }))
      await renderPage()
      openAdvanced()
      fireEvent.change(field('Max model calls per run'), { target: { value: '50' } })

      click('Save')

      await waitFor(() => expect(field('Max model calls per run')).toHaveValue('51'))
    })
  })

  describe('an older server', () => {
    const OLD_FORMAT: api.AssistantModelFormat = { ...FORMAT, options: undefined as never }
    const OLD_SETTINGS = { ...SAVED, options: undefined, limits: LIMITS }

    it('loadsAndHasNoAdvancedSection', async () => {
      await renderPage(OLD_SETTINGS, OLD_FORMAT)

      expect(screen.getByLabelText(/Endpoint/)).toHaveValue('https://api.openai.com/v1')
      expect(screen.queryByRole('button', { name: /^Advanced/ })).toBeNull()
    })

    it('savesTheBasicFieldsAndSendsTheLimitsBackUnchanged_WithNoOptions', async () => {
      await renderPage(OLD_SETTINGS, OLD_FORMAT)
      fireEvent.change(screen.getByLabelText(/^Model\*?$/), { target: { value: 'gpt-y' } })

      click('Save')

      await waitFor(() => expect(mocked.saveAssistantModelSettings).toHaveBeenCalled())
      const command = mocked.saveAssistantModelSettings.mock.calls[0][0]
      expect(command).toMatchObject({ model: 'gpt-y', limits: LIMITS })
      expect('options' in command).toBe(false)
    })

    it('testsWithoutOptions', async () => {
      mocked.testAssistantModelConnection.mockResolvedValue({ passed: true, checks: [] })
      await renderPage(OLD_SETTINGS, OLD_FORMAT)

      click('Test connection')

      await waitFor(() => expect(mocked.testAssistantModelConnection).toHaveBeenCalled())
      expect('options' in mocked.testAssistantModelConnection.mock.calls[0][0]).toBe(false)
    })
  })

  describe('a plain http endpoint', () => {
    const typeEndpoint = (endpoint: string) => fireEvent.change(screen.getByLabelText(/Endpoint/), { target: { value: endpoint } })

    it('warnsThatTheKeyAndConversationsTravelUnencrypted_WhenAKeyIsStored', async () => {
      await renderPage()

      typeEndpoint('http://llm.example.com/v1')

      expect(screen.getByText(/travel unencrypted/)).toBeInTheDocument()
    })

    it('stillAllowsSaving', async () => {
      await renderPage()
      typeEndpoint('http://llm.example.com/v1')

      click('Save')

      await waitFor(() => expect(mocked.saveAssistantModelSettings).toHaveBeenCalled())
    })

    it.each(['http://localhost:11434/v1', 'http://127.0.0.1:8000/v1', 'https://api.example.com/v1'])('doesNotWarnFor %s', async (endpoint) => {
      await renderPage()

      typeEndpoint(endpoint)

      expect(screen.queryByText(/travel unencrypted/)).toBeNull()
    })

    it('doesNotWarnWhenNoKeyIsSet', async () => {
      await renderPage({ ...SAVED, apiKeyConfigured: false })

      typeEndpoint('http://llm.example.com/v1')

      expect(screen.queryByText(/travel unencrypted/)).toBeNull()
    })

    it('warnsOnceAKeyIsTyped', async () => {
      await renderPage({ ...SAVED, apiKeyConfigured: false })
      typeEndpoint('http://llm.example.com/v1')

      fireEvent.change(screen.getByLabelText(/API key/), { target: { value: 'sk-1' } })

      expect(screen.getByText(/travel unencrypted/)).toBeInTheDocument()
    })
  })

  describe('a slow connection test', () => {
    // The page renders on real timers; the clock is faked only once it is up, so the waiting helpers keep working.
    afterEach(() => { vi.useRealTimers() })

    const pendingTest = () => {
      let signal: AbortSignal | undefined
      mocked.testAssistantModelConnection.mockImplementation((_command, given) => {
        signal = given
        return new Promise((_resolve, reject) => given?.addEventListener('abort', () => reject(Object.assign(new Error('canceled'), { code: 'ERR_CANCELED', name: 'CanceledError' }))))
      })
      return () => signal
    }

    it('showsTheElapsedTimeAndACancelButtonWhileItRuns', async () => {
      pendingTest()
      await renderPage()
      vi.useFakeTimers()

      click('Test connection')
      expect(screen.getByRole('button', { name: 'Cancel test' })).toBeInTheDocument()
      expect(screen.getByText(/Testing the connection… 0 s/)).toBeInTheDocument()

      await act(async () => { await vi.advanceTimersByTimeAsync(65000) })

      expect(screen.getByText(/Testing the connection… 1 min 5 s/)).toBeInTheDocument()
      expect(screen.getByText(/can take up to 5 minutes/)).toBeInTheDocument()
    })

    it('cancelsTheRequest_AndLetsTheTestBeRunAgain', async () => {
      const signalOf = pendingTest()
      await renderPage()
      click('Test connection')

      click('Cancel test')
      await act(async () => { await Promise.resolve() })

      expect(signalOf()?.aborted).toBe(true)
      expect(screen.queryByRole('button', { name: 'Cancel test' })).toBeNull()
      expect(screen.getByText('Test cancelled.')).toBeInTheDocument()
      expect(screen.queryByText(/Failed to test/)).toBeNull()
      expect(await screen.findByRole('button', { name: /Test connection/ })).toBeEnabled()
    })

    it('ignoresAnAnswerThatArrivesAfterCancelling', async () => {
      let resolve: (value: api.AssistantModelTestResult) => void = () => {}
      mocked.testAssistantModelConnection.mockImplementation(() => new Promise((done) => { resolve = done }))
      await renderPage()
      click('Test connection')
      click('Cancel test')

      await act(async () => { resolve({ passed: true, checks: [] }) })

      expect(screen.queryByText('Every check passed.')).toBeNull()
    })
  })
  describe('the switch for people\'s own computers', () => {
    it('isShownAboveTheModelSettingsAndSavesWithoutTouchingThem', async () => {
      vi.mocked(engineApi.getAssistantEngineSettings).mockResolvedValue({ allowLocalEngines: true })
      vi.mocked(engineApi.saveAssistantEngineSettings).mockResolvedValue({ allowLocalEngines: false })
      await renderPage()

      const toggle = await screen.findByRole('switch', { name: 'Allow people to use their own computer' })
      fireEvent.click(toggle)

      await waitFor(() => expect(engineApi.saveAssistantEngineSettings).toHaveBeenCalledWith(false))
      expect(mocked.saveAssistantModelSettings).not.toHaveBeenCalled()
    })

    it('savingTheModelSettingsNeverSendsTheSwitch', async () => {
      await renderPage()

      click('Save')

      await waitFor(() => expect(mocked.saveAssistantModelSettings).toHaveBeenCalled())
      expect(engineApi.saveAssistantEngineSettings).not.toHaveBeenCalled()
    })

    it('worksWhenNoModelIsConfigured_EvenWhenTheModelSettingsCannotBeLoaded', async () => {
      vi.mocked(engineApi.getAssistantEngineSettings).mockResolvedValue({ allowLocalEngines: false })
      mocked.getAssistantModelSettings.mockRejectedValue(new Error('No model yet'))
      mocked.getAssistantModelFormats.mockResolvedValue([])
      render(<AssistantSettings />)

      expect(await screen.findByText('No model yet')).toBeInTheDocument()
      expect(await screen.findByRole('switch', { name: 'Allow people to use their own computer' })).not.toBeChecked()
    })
  })
})
