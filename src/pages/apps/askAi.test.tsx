import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import { followLive, type FollowLiveRequest, type LiveOutcome } from 'utils/followLive'
import type { AppDetail, AppVariable, FailureAdvice, PublishAppCommand } from 'pages/apis/apps'
import type { PackageProposal, PackageVariable } from 'pages/apis/builtInPackages'
import AppPage from './detail'
import PublishingPage from './publishing'
import { failureOf } from './suggestions'

const getApp = vi.fn()
const getVariables = vi.fn()
const recommend = vi.fn()
const getAdvice = vi.fn()
const askAdvice = vi.fn()
const cancelAdvice = vi.fn()
const startSetup = vi.fn()
const getSetup = vi.fn()
const openSetups = vi.fn()

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ loaded: true, permissions: [], hasPermission: () => true }) }))
vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { id: 3, slug: 'Spaces-3', name: 'Default' } }) }))
vi.mock('pages/apis/apps', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/apps')>()),
  getApp: (...args: unknown[]) => getApp(...args),
  getAppVariables: (...args: unknown[]) => getVariables(...args),
  getAppSteps: () => Promise.resolve(null),
  getFailureAdvice: (...args: unknown[]) => getAdvice(...args),
  askForFailureAdvice: (...args: unknown[]) => askAdvice(...args),
  cancelFailureAdvice: (...args: unknown[]) => cancelAdvice(...args),
}))
vi.mock('pages/apis/appSetups', () => ({ startAppSetup: (...args: unknown[]) => startSetup(...args), getAppSetup: (...args: unknown[]) => getSetup(...args), listOpenAppSetups: () => openSetups(), cancelAppSetup: vi.fn(), appSetupEventsPath: () => '' }))
vi.mock('pages/apis/builtInPackages', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/builtInPackages')>()), getRecipeRecommendations: (...args: unknown[]) => recommend(...args) }))
vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: () => Promise.reject(new ApiError('Not found', 404, 404)) }))
vi.mock('pages/project-access/ProjectAccess', () => ({ ProjectAccess: () => null }))
vi.mock('pages/project-access/ShareProject', () => ({ ShareButton: () => null }))
vi.mock('pages/apis/serverTask', () => ({ getServerTaskDetails: () => new Promise(() => {}), serverTaskEventsPath: () => '/task' }))
vi.mock('utils/followLive', async (importActual) => ({ ...(await importActual<typeof import('utils/followLive')>()), followLive: vi.fn() }))

const TEXT = 'Reason: error_status\nPort: 3000\n1| <b>boom</b> **bold**\n2| listening on 8080\n3| hunter-of-the-output'
const RECEIVER = { available: true, provider: 'api.example.com', model: 'model-1' }
const NOBODY_ASKED: FailureAdvice = { ...RECEIVER, text: TEXT, textSha256: 'sha-text', id: null, status: null, proposals: [] }
const RUNNING: FailureAdvice = { ...RECEIVER, textSha256: 'sha-text', id: 5, status: 'Running', proposals: [] }
const failedWith = (resultCode: string, over: Partial<FailureAdvice> = {}): FailureAdvice => ({ ...NOBODY_ASKED, id: 5, status: 'Failed', resultCode, ...over })
const proposal = (over: Partial<PackageProposal> = {}): PackageProposal => ({ id: 'p1', kind: 'port', value: '8080', reason: 'The app listens there.', file: null, line: 2, quote: 'listening on 8080', ...over })
const PAGE = proposal({ id: 'p2', kind: 'healthPath', value: '/health' })
const LEVEL = proposal({ id: 'p3', kind: 'variable', name: 'LOG_LEVEL', value: 'info' })
const DATABASE = proposal({ id: 'p4', kind: 'variable', name: 'DATABASE_URL', value: 'never-fill-this', isSecret: true })
const answered = (proposals: PackageProposal[] = [], over: Partial<FailureAdvice> = {}): FailureAdvice => ({ ...NOBODY_ASKED, id: 5, status: 'Done', explanation: { text: 'It listens on <i>another</i> port.', line: 2, quote: 'listening on 8080' }, proposals, ...over })
const stored = (name: string, over: Partial<AppVariable> = {}): AppVariable => ({ name, value: 'debug', isSensitive: false, isFromVariablesPage: false, inUse: true, ...over })

const version = (over: object = {}) => ({ releaseId: 2, deploymentId: 20, taskId: 200, version: '1.0.1', state: 'Failed', at: new Date().toISOString(), isOnline: false, canGoBackTo: false, packageSha256: 'sha-1', ...over })
const app = (actions = ['change_field', 'ask_ai'], over: Partial<AppDetail> = {}): AppDetail => ({
  projectId: 7, name: 'Shop', slug: 'shop', packageId: 'shop', kind: 'dockerfile', status: 'NeedsAttention', version: '1.0.0', servers: [], canPublish: true, canUpload: true, environmentId: 5, lastTaskId: 200, containerPort: 3000, healthPath: '/',
  versions: [version(), version({ releaseId: 1, deploymentId: 10, version: '1.0.0', isOnline: true })], problem: { code: 'error_status', version: '1.0.1', help: { actions, fields: ['healthPath', 'containerPort'], who: 'publisher' } }, ...over,
})

let adviceStreams: FollowLiveRequest[]
let end: (outcome: LiveOutcome) => void

beforeEach(() => {
  for (const mock of [getApp, getVariables, recommend, getAdvice, askAdvice, cancelAdvice, startSetup, getSetup, openSetups]) mock.mockReset()
  openSetups.mockResolvedValue([])
  getApp.mockResolvedValue(app())
  getVariables.mockResolvedValue({ canEdit: true, items: [] })
  recommend.mockResolvedValue({ facts: { values: {} } })
  getAdvice.mockResolvedValue(NOBODY_ASKED)
  startSetup.mockResolvedValue({ id: 13 })
  adviceStreams = []
  vi.mocked(followLive).mockReset().mockImplementation((request) => {
    if (!request.path.includes('/advice/')) return new Promise(() => {})
    adviceStreams.push(request)

    return new Promise((resolve) => { end = resolve })
  })
})

afterEach(() => { cleanup(); vi.useRealTimers() })

const Where = () => <output data-testid="where">{JSON.stringify(useLocation())}</output>

function show(pathname = '/Spaces-3/apps/7') {
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <Where />
      <Routes>
        <Route path="/:spaceId/apps/publishing/:setupId" element={<PublishingPage />} />
        <Route path="/:spaceId/apps/:projectId" element={<AppPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const ASK = 'Ask AI why'
const SEND = 'Send this to api.example.com'
const button = (name: string | RegExp) => screen.queryByRole('button', { name })
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const text = () => screen.queryByRole('region', { name: 'The whole text that is sent' })
const dialog = () => screen.getByRole('dialog')

async function open() {
  const page = show()
  fireEvent.click(await screen.findByRole('button', { name: ASK }))
  await screen.findByRole('dialog')
  await act(async () => {})

  return page
}

async function openAnswer(...proposals: PackageProposal[]) {
  getAdvice.mockResolvedValue(answered(proposals))
  await open()
}

describe('the action', () => {
  it.each([
    ['a server that does not say it', app(['change_field'])],
    ['a server without help', app([], { problem: { code: 'error_status', version: '1.0.1' } })],
    ['an action of a newer server', app(['ask_somebody'])],
    ['somebody who may only look', app(undefined, { canPublish: false })],
    ['a publish that goes on', app(undefined, { status: 'Publishing' })],
  ])('isNotThere_For_%s_AndNothingIsRead', async (_, shown) => {
    getApp.mockResolvedValue(shown)
    show()
    await screen.findByText('Recent versions')

    expect(button(ASK)).toBeNull()
    expect(getAdvice).not.toHaveBeenCalled()
  })

  it('isNotThere_WhileAnotherPublishIsOpen', async () => {
    openSetups.mockResolvedValue([{ ...run([]), status: 'Running' }])
    show()
    await screen.findByText('Recent versions')

    expect(button(ASK)).toBeNull()
  })

  const run = (actions: string[]) => ({ id: 12, projectId: 7, name: 'Shop', packageId: 'shop', version: '1.0.1', status: 'Failed', taskId: 200, resultCode: 'error_status', help: { actions, who: 'publisher' }, items: [{ code: 'prepare', state: 'Failed', actions: [] }] })

  it('onARun_LeadsToTheDialogOfTheApp', async () => {
    getSetup.mockResolvedValue(run(['ask_ai']))
    show('/Spaces-3/apps/publishing/12')
    fireEvent.click(await screen.findByRole('link', { name: ASK }))

    expect(await screen.findByRole('dialog')).toHaveTextContent('Ask AI why it failed')
    await waitFor(() => expect(text()).not.toBeNull())
    expect(JSON.parse(screen.getByTestId('where').textContent!)).toMatchObject({ pathname: '/Spaces-3/apps/7', state: null })
    expect(askAdvice).not.toHaveBeenCalled()
  })

  it('onARun_IsNotThere_WithoutTheServerSayingIt', async () => {
    getSetup.mockResolvedValue(run(['retry']))
    show('/Spaces-3/apps/publishing/12')
    await screen.findByRole('link', { name: 'Open the app' })
    await act(async () => {})

    expect(screen.queryByRole('link', { name: ASK })).toBeNull()
  })
})

describe('before anything is sent', () => {
  it('opening_SendsNothing_AndShowsToWhomItGoes_TheWholeText_AndWhatToLookFor', async () => {
    await open()

    expect(getAdvice.mock.calls).toEqual([[7, 200]])
    expect(askAdvice).not.toHaveBeenCalled()
    expect(followLive).not.toHaveBeenCalledWith(expect.objectContaining({ path: expect.stringContaining('/advice/') }))
    expect(text()!.textContent).toBe(TEXT)
    expect(text()).toHaveAttribute('tabindex', '0')

    const said = dialog().textContent!
    const places = ['api.example.com (model-1)', TEXT, 'read it before you send it', SEND].map((part) => said.indexOf(part))
    expect(places).not.toContain(-1)
    expect([...places].sort((a, b) => a - b)).toEqual(places)
  })

  it('markup_IsShownAsItIs', async () => {
    await open()

    expect(text()!.children).toHaveLength(0)
    expect(text()).toHaveTextContent('<b>boom</b> **bold**')
  })

  it('aLongText_IsNotCut', async () => {
    const long = 'line of the output\n'.repeat(2_000)
    getAdvice.mockResolvedValue({ ...NOBODY_ASKED, text: long })
    await open()

    expect(text()!.textContent).toBe(long)
  })

  it.each([
    ['it is on its way', () => new Promise(() => {}), 'Getting what would be sent…'],
    ['it is missing', () => Promise.resolve({ ...NOBODY_ASKED, text: null }), 'The text could not be read, so nothing can be sent.'],
    ['its sum is missing', () => Promise.resolve({ ...NOBODY_ASKED, textSha256: null }), 'The text could not be read, so nothing can be sent.'],
    ['it is refused', () => Promise.reject(new ApiError('You may not read this log.', 403, 403)), 'You may not read this log.'],
    ['nobody can be asked', () => Promise.resolve({ available: false, text: null }), 'The AI cannot be asked here any more.'],
    ['it cannot be shown safely', () => Promise.resolve({ ...RECEIVER, available: false, text: null }), 'There is nothing Squid can safely show you and send.'],
  ])('withoutTheText_NothingCanBeSent: %s', async (_, answer, said) => {
    getAdvice.mockImplementation(answer)
    await open()

    expect(dialog()).toHaveTextContent(said)
    expect(button(/^Send/)).toBeNull()
  })
})

describe('sending', () => {
  it('namesTheReceiverAndTheTextOnTheScreen_AndReadsTheAnswerOnceItIsOver', async () => {
    askAdvice.mockResolvedValue(RUNNING)
    await open()
    press(SEND)

    expect(await screen.findByText(/The AI is looking at it/)).toHaveFocus()
    expect(askAdvice.mock.calls).toEqual([[7, 200, { provider: 'api.example.com', model: 'model-1', textSha256: 'sha-text' }]])
    expect(adviceStreams.map(({ path }) => path)).toEqual(['/v2/apps/7/failures/200/advice/events'])
    expect(button(/^Send/)).toBeNull()

    getAdvice.mockResolvedValue(answered([proposal()]))
    await act(async () => end('finished'))

    expect(await screen.findByText('Port 8080')).toBeInTheDocument()
    expect(button(/^Send/)).toBeNull()
  })

  it.each([
    ['text', { text: 'another text', textSha256: 'sha-2' }, 'The text is another one by now, so nothing was sent.', SEND],
    ['provider', { provider: 'other.example.com' }, 'The AI model was changed in the meantime, so nothing was sent.', 'Send this to other.example.com'],
    ['model', { model: 'model-2' }, 'The AI model was changed in the meantime, so nothing was sent.', SEND],
  ])('another_%s_ByNow_IsShown_AndNotSentByItself', async (_, change, said, send) => {
    const now = { ...NOBODY_ASKED, ...change }
    await open()
    getAdvice.mockResolvedValue(now)
    askAdvice.mockRejectedValueOnce(new ApiError('refused', 409, 200, { code: 409, msg: 'refused', data: null, errorKind: 'advice_text_changed' })).mockResolvedValue(RUNNING)
    press(SEND)

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(said)
    expect(text()!.textContent).toBe(now.text)
    expect(dialog()).toHaveTextContent(`${now.provider} (${now.model})`)
    expect(text()).toHaveFocus()
    expect(askAdvice).toHaveBeenCalledTimes(1)

    press(send)
    await screen.findByText(/The AI is looking at it/)
    expect(askAdvice.mock.lastCall![2]).toEqual({ provider: now.provider, model: now.model, textSha256: now.textSha256 })
  })

  it('aRequestThatGotLost_IsNotSaidToHaveSentNothing', async () => {
    await open()
    getAdvice.mockResolvedValue({ ...NOBODY_ASKED, textSha256: 'sha-2' })
    askAdvice.mockRejectedValue(new Error('Network Error'))
    press(SEND)

    expect(await within(dialog()).findByRole('alert')).toHaveTextContent(/^Network Error$/)
  })

  it('stopping_StopsIt_AndTheTextIsThereToBeSentAgain', async () => {
    getAdvice.mockResolvedValueOnce(RUNNING).mockResolvedValue(failedWith('cancelled'))
    cancelAdvice.mockResolvedValue(failedWith('cancelled', { text: undefined }))
    await open()
    press('Stop')

    expect(await screen.findByText('It was stopped. Nothing more is sent.')).toBeInTheDocument()
    expect(cancelAdvice.mock.calls).toEqual([[7, 200]])
    expect(adviceStreams[0].signal.aborted).toBe(true)
    expect(text()!.textContent).toBe(TEXT)
    expect(button(SEND)).toBeEnabled()
    expect(askAdvice).not.toHaveBeenCalled()
  })

  it('closing_LeavesTheQuestionOpen_AndEndsFollowing', async () => {
    getAdvice.mockResolvedValue(RUNNING)
    await open()
    expect(adviceStreams).toHaveLength(1)
    press('Close')

    await waitFor(() => {
      // Its content goes once it has faded out, which only a browser would do.
      document.querySelector('.ant-modal')?.dispatchEvent(new Event('animationend', { bubbles: true }))
      expect(adviceStreams[0].signal.aborted).toBe(true)
    })
    expect(cancelAdvice).not.toHaveBeenCalled()
  })

  it.each([['text_changed', true], ['provider_changed', true], ['model_refused', true], ['model_unreachable', true], ['model_timed_out', true], ['answer_unusable', true], ['cancelled', true], ['a_later_one', true], ['not_available', false], ['stopped', false]])('%s_IsSaidInWords_WithTheTextWhereAskingAgainHelps_%s', async (code, again) => {
    getAdvice.mockResolvedValue(failedWith(code))
    await open()

    expect(within(dialog()).getByRole('status')).toHaveTextContent(failureOf(failedWith(code)).text)
    expect(text() !== null).toBe(again)
    expect(button(SEND) !== null).toBe(again)
  })

  it('theCodeOfAnotherText_HasItsOwnWords', () => {
    expect(failureOf(failedWith('text_changed')).text).toMatch(/nothing was sent/)
  })
})

describe('the answer', () => {
  it('isMarkedAsTheWordsOfTheAI_WithTheLineItRestsOn_AndIsTextOnly', async () => {
    await openAnswer(proposal())

    expect(dialog()).toHaveTextContent('The AI says: It listens on <i>another</i> port.')
    expect(dialog()).toHaveTextContent('Line 2: listening on 8080')
    expect(dialog().querySelector('i')).toBeNull()
    expect(askAdvice).not.toHaveBeenCalled()
  })

  it('withNothingInIt_SaysSo', async () => {
    getAdvice.mockResolvedValue(answered([proposal({ kind: 'dockerfile', value: 'Dockerfile' }), proposal({ kind: 'later' })], { explanation: null }))
    await open()

    expect(dialog()).toHaveTextContent('The AI found no reason in what it was sent.')
  })

  it('usingOne_ShowsWhatItReplaces_FillsTheSettings_AndPublishesNothing', async () => {
    await openAnswer(proposal(), PAGE, proposal({ id: 'p9', kind: 'later', value: 'unknown-kind' }))

    expect(dialog()).toHaveTextContent('It would replace 3000')
    expect(dialog()).not.toHaveTextContent('unknown-kind')
    expect(within(dialog()).queryByRole('button', { name: /publish/i })).toBeNull()
    press('Use it: Port 8080')
    press('Use it: Page to check: /health')
    expect(screen.getAllByText('Filled in under Settings. You can still change it.')[1]).toHaveFocus()
    press('Look at it in Settings')

    expect(await screen.findByLabelText('Port')).toHaveValue('8080')
    expect(screen.getByLabelText('Page to check')).toHaveValue('/health')
    expect(screen.getByText(/Nothing is published until you do it/)).toHaveFocus()
    expect(startSetup).not.toHaveBeenCalled()

    press('Save and publish again')
    await waitFor(() => expect(startSetup).toHaveBeenCalled())
    expect(startSetup.mock.lastCall![0]).toMatchObject({ version: '1.0.1', containerPort: 8080, healthPath: '/health' })
  })

  it('aPort_OfAnAppOfSeveralParts_FillsThePublicOne', async () => {
    getApp.mockResolvedValue(app(undefined, { parts: [{ name: 'web', port: 3000, public: true }, { name: 'worker' }] }))
    await openAnswer(proposal())
    press('Use it: Port 8080')
    press('Look at it in Settings')
    press('Save and publish again')
    await waitFor(() => expect(startSetup).toHaveBeenCalled())

    const sent = startSetup.mock.lastCall![0] as PublishAppCommand
    expect(sent.containerPort).toBeUndefined()
    expect(sent.parts).toEqual([expect.objectContaining({ name: 'web', port: 8080, public: true }), expect.objectContaining({ name: 'worker' })])
    expect(sent.parts![1].port).toBeUndefined()
  })

  it('closingWithTheCross_TakesWhatWasUsedAlong_AndNothingWhenNothingWas', async () => {
    await openAnswer(proposal())
    press('Close')
    expect(screen.queryByLabelText('Port')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: ASK }))
    press('Use it: Port 8080')
    press('Close')
    expect(await screen.findByLabelText('Port')).toHaveValue('8080')

    // What is left there is left as before.
    fireEvent.click(screen.getByText('Overview'))
    fireEvent.click(screen.getByText('Settings'))
    expect(screen.getByLabelText('Port')).toHaveValue('3000')
  })

  it('aVariable_FillsItsRow_BesideTheOthers', async () => {
    getVariables.mockResolvedValue({ canEdit: true, items: [stored('LOG_LEVEL'), stored('OTHER')] })
    await openAnswer(LEVEL)

    expect(dialog()).toHaveTextContent('It would replace debug')
    press(/^Use it: Variable LOG_LEVEL/)
    press('Look at it in Settings')
    expect(await screen.findByLabelText('LOG_LEVEL')).toHaveValue('info')
    expect(await screen.findByLabelText('OTHER')).toHaveValue('debug')
    press('Save and publish again')
    await waitFor(() => expect((startSetup.mock.lastCall?.[0] as PublishAppCommand)?.variables).toEqual([{ name: 'LOG_LEVEL', value: 'info', isSensitive: false }]))
  })

  it('theValueOfASecret_IsNeitherShownNorFilled', async () => {
    await openAnswer(DATABASE)
    expect(dialog()).not.toHaveTextContent('never-fill-this')
    press('Use it: Variable DATABASE_URL, a secret')
    press('Look at it in Settings')

    expect(await screen.findByLabelText('DATABASE_URL')).toHaveValue('')
    expect(button('Save and publish again')).toBeDisabled()
  })

  it('aVariableTheProjectNames_ButTheAppHasNoValueOf_CanBeUsed', async () => {
    recommend.mockResolvedValue({ facts: { values: {}, variables: [{ name: 'DATABASE_URL', kind: 'Service', secret: true, buildTime: false, namesLocalhost: false, needsPerson: true }] } })
    await openAnswer(DATABASE)
    expect(dialog()).not.toHaveTextContent('Your app has this already.')
    press('Use it: Variable DATABASE_URL, a secret')
    press('Look at it in Settings')

    expect(await screen.findAllByLabelText('DATABASE_URL')).toHaveLength(1)
    expect(screen.getByLabelText('DATABASE_URL')).toHaveValue('')
  })

  const inBuild: PackageVariable = { name: 'LOG_LEVEL', kind: 'Default', secret: false, buildTime: true, namesLocalhost: false, needsPerson: false }

  it.each([
    ['a port of an app without one', proposal(), {}, app(undefined, { kind: 'static-site' })],
    ['variables they may not change', LEVEL, { canEdit: false, items: [] }, app()],
    ['one from the Variables page', LEVEL, { canEdit: true, items: [stored('LOG_LEVEL', { isFromVariablesPage: true })] }, app()],
    ['a secret the app has', LEVEL, { canEdit: true, items: [stored('LOG_LEVEL', { isSensitive: true, value: null })] }, app()],
    ['one that is read while it is built', LEVEL, { canEdit: true, items: [] }, app()],
    ['what the app has already', proposal({ value: '3000' }), {}, app()],
  ])('whatCannotBeFilledIn_IsShownWithoutTheButton: %s', async (what, suggestion, variables, shown) => {
    getApp.mockResolvedValue(shown)
    getVariables.mockResolvedValue({ canEdit: true, items: [], ...variables })
    if (what.includes('built')) recommend.mockResolvedValue({ facts: { values: {}, variables: [inBuild] } })
    await openAnswer(suggestion)

    expect(within(dialog()).getByRole('listitem')).toHaveTextContent(/This cannot be filled in from here\.|Your app has this already\./)
    expect(button(/^Use it/)).toBeNull()
  })

  it('aLaterFailure_IsNotAskedAbout_NorGetsWhatWasTakenForTheOneBefore', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const later = async (taskId: number) => {
      getApp.mockResolvedValue(app(undefined, { lastTaskId: taskId }))
      await act(() => vi.advanceTimersByTimeAsync(31_000))
    }

    await openAnswer(proposal())
    await later(201)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(getAdvice).toHaveBeenCalledTimes(1)

    press(ASK)
    fireEvent.click(await screen.findByRole('button', { name: 'Use it: Port 8080' }))
    press('Look at it in Settings')
    expect(await screen.findByLabelText('Port')).toHaveValue('8080')
    await later(202)
    expect(screen.getByLabelText('Port')).toHaveValue('3000')
  })

  it('nothingOfTheTextOrTheAnswer_IsKeptOrPutIntoTheAddress', async () => {
    await openAnswer(LEVEL, PAGE)
    press(/^Use it: Variable LOG_LEVEL/)
    press('Look at it in Settings')
    await screen.findByLabelText('LOG_LEVEL')

    const kept = screen.getByTestId('where').textContent + JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
    for (const part of ['hunter-of-the-output', 'LOG_LEVEL', '8080', 'sha-text']) expect(kept).not.toContain(part)
  })
})
