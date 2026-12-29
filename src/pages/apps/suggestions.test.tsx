import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import { followLive, type FollowLiveRequest, type LiveOutcome } from 'utils/followLive'
import type { PublishAppCommand } from 'pages/apis/apps'
import type { PackageAdvice, PackageProposal, PackageVariable } from 'pages/apis/builtInPackages'
import NewApp from './new'
import { failureOf, quoteOf, reasonOf, standingOf, type PublishForm, type Suggestion } from './suggestions'
import { newRow, rowsOf, withSuggested } from './variables'

const getAdvice = vi.fn()
const askAdvice = vi.fn()
const cancelAdvice = vi.fn()
const startSetup = vi.fn()
const upload = vi.fn()

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ loaded: true, permissions: [], hasPermission: () => true }) }))
vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { id: 3, slug: 'Spaces-3', name: 'Default' } }) }))
vi.mock('pages/apis/apps', () => ({ listLeftFiles: () => Promise.resolve(null), listLeftDatabases: () => Promise.resolve(null), listAppServers: () => Promise.resolve([{ id: 41, name: 'web', available: true }]), publishApp: vi.fn() }))
vi.mock('pages/apis/appSetups', () => ({ startAppSetup: (...args: unknown[]) => startSetup(...args), listOpenAppSetups: () => Promise.resolve([]) }))
vi.mock('pages/apis/builtInPackages', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/builtInPackages')>()),
  getPackageAdvice: (...args: unknown[]) => getAdvice(...args),
  askForPackageAdvice: (...args: unknown[]) => askAdvice(...args),
  cancelPackageAdvice: (...args: unknown[]) => cancelAdvice(...args),
}))
vi.mock('./uploadProject', () => ({ projectNameOf: () => 'shop', uploadProject: () => upload(), discardProject: vi.fn() }))
vi.mock('utils/followLive', async (importActual) => ({ ...(await importActual<typeof import('utils/followLive')>()), followLive: vi.fn() }))

const known = (name: string, over: Partial<PackageVariable> = {}): PackageVariable => ({ name, kind: 'Default', secret: false, buildTime: false, namesLocalhost: false, needsPerson: false, ...over })
const proposal = (over: Partial<PackageProposal> = {}): PackageProposal => ({ id: 'p1', kind: 'port', value: '8080', reason: 'The server listens there.', file: 'server.js', line: 12, quote: 'app.listen(8080)', ...over })
const LEVEL = proposal({ id: 'p2', kind: 'variable', name: 'LOG_LEVEL', value: 'info' })
const DATABASE = proposal({ id: 'p3', kind: 'variable', name: 'DATABASE_URL', value: null, isSecret: true })
const RECEIVER = { available: true, provider: 'api.example.com', model: 'model-1' }
const NOBODY_ASKED: PackageAdvice = { ...RECEIVER, id: null, status: null, proposals: [] }
const answered = (...proposals: PackageProposal[]): PackageAdvice => ({ ...RECEIVER, id: 5, status: 'Done', proposals })
const RUNNING: PackageAdvice = { ...RECEIVER, id: 5, status: 'Running', proposals: [] }
const failed = (resultCode: string | null, over: Partial<PackageAdvice> = {}): PackageAdvice => ({ ...RECEIVER, id: 5, status: 'Failed', resultCode, proposals: [], ...over })

const project = (variables: PackageVariable[] = [], port: string | null = '3000') => ({ packageId: 'shop', version: '1.0.0', sha256: 'sha', isNew: true, recommendations: { selection: { candidates: [{ kind: 'dockerfile', passesVariables: true }] }, facts: { values: port ? { 'dockerfile.expose.port': port } : {}, variables } } })

let live: FollowLiveRequest
let end: (outcome: LiveOutcome) => void

beforeEach(() => {
  for (const mock of [getAdvice, askAdvice, cancelAdvice, startSetup, upload]) mock.mockReset()
  getAdvice.mockResolvedValue(NOBODY_ASKED)
  startSetup.mockResolvedValue({ id: 12 })
  vi.mocked(followLive).mockReset().mockImplementation((request) => { live = request; return new Promise((resolve) => { end = resolve }) })
})

afterEach(cleanup)

async function review(variables?: PackageVariable[], port?: string | null, given: object = { content: { kind: 'archive', file: new File(['x'], 'shop.zip') } }) {
  upload.mockResolvedValue(project(variables, port))
  const page = render(
    <MemoryRouter initialEntries={[{ pathname: '/Spaces-3/apps/new', state: given }]}>
      <Routes><Route path="/:spaceId/apps/new" element={<NewApp />} /><Route path="*" element={<p>Elsewhere</p>} /></Routes>
    </MemoryRouter>,
  )
  await screen.findByText('Check and publish')
  await screen.findByRole('button', { name: 'Publish' })
  await act(async () => {})

  return page
}

const card = () => screen.queryByRole('region', { name: 'Suggestions' })
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const ASK = 'Ask AI to look at this project'
const publish = async () => {
  press('Publish')
  await waitFor(() => expect(startSetup).toHaveBeenCalled())

  return startSetup.mock.lastCall![0] as PublishAppCommand
}

describe('before anybody asks', () => {
  it.each([['aServerWithoutAdvice', () => Promise.reject(new ApiError('Not found', 404, 404))], ['nothingToAsk', () => Promise.resolve({ available: false })], ['anOldFailureAndNothingToAsk', () => Promise.resolve(failed('model_refused', { available: false }))]])('%s_ShowsNoCard', async (_, answer) => {
    getAdvice.mockImplementation(answer)
    await review()

    expect(getAdvice).toHaveBeenCalledWith('shop', '1.0.0')
    expect(card()).toBeNull()
  })

  it('aRepository_HasNoStoredFilesToAskAbout', async () => {
    await review(undefined, undefined, { sourceAddress: 'https://github.com/acme/shop' })

    expect(getAdvice).not.toHaveBeenCalled()
    expect(card()).toBeNull()
  })

  it('whatIsSentAndToWhom_IsSaid_AndNothingIsAskedByItself', async () => {
    await review()

    expect(screen.getByText("Sends the project's file names and chosen files, with secrets hidden, to api.example.com (model-1).")).toBeInTheDocument()
    expect(askAdvice).not.toHaveBeenCalled()
    expect(followLive).not.toHaveBeenCalled()
  })
})

describe('asking', () => {
  it('namesWhomThePersonAgreedTo_AndReadsTheAnswerOnceItIsOver', async () => {
    askAdvice.mockResolvedValue(RUNNING)
    await review()
    press(ASK)

    expect(await screen.findByText(/The AI is looking at your project/)).toBeInTheDocument()
    expect(askAdvice).toHaveBeenCalledWith('shop', '1.0.0', { spaceId: 3, packageSha256: 'sha', provider: 'api.example.com', model: 'model-1' })
    expect(live.path).toBe('/v2/packages/shop/versions/1.0.0/advice/events')
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled()

    getAdvice.mockResolvedValue(answered(proposal()))
    await act(async () => end('finished'))

    expect(await screen.findByText('Port 8080')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: ASK })).toBeNull()
  })

  it('aQuestionThatIsOpenAlready_IsFollowed', async () => {
    getAdvice.mockResolvedValue(RUNNING)
    await review()

    expect(card()).toHaveTextContent('The AI is looking at your project')
    expect(followLive).toHaveBeenCalledTimes(1)
  })

  it('leaving_EndsFollowing', async () => {
    getAdvice.mockResolvedValue(RUNNING)
    const page = await review()
    page.unmount()

    expect(live.signal.aborted).toBe(true)
  })

  it('stopping_StopsIt', async () => {
    getAdvice.mockResolvedValue(RUNNING)
    cancelAdvice.mockResolvedValue(failed('cancelled'))
    await review()
    press('Stop')

    expect(await screen.findByText('It was stopped. Nothing more is sent.')).toBeInTheDocument()
    expect(cancelAdvice).toHaveBeenCalledWith('shop', '1.0.0', 3)
    expect(live.signal.aborted).toBe(true)
    expect(screen.getByRole('button', { name: 'Ask again' })).toBeEnabled()
  })

  it('anotherModelByNow_IsNamedBeforeAnybodyAsksAgain', async () => {
    await review()
    getAdvice.mockResolvedValue({ ...NOBODY_ASKED, provider: 'other.example.com' })
    askAdvice.mockRejectedValue(new ApiError('Reload the page', 409, 409))
    press(ASK)

    expect(await screen.findByRole('alert')).toHaveTextContent('The AI model was changed in the meantime, so nothing was sent.')
    expect(screen.getByText(/to other\.example\.com \(model-1\)/)).toBeInTheDocument()
    expect(askAdvice).toHaveBeenCalledTimes(1)
  })

  it('aRefusal_IsSaidInTheWordsOfTheServer', async () => {
    askAdvice.mockRejectedValue(new ApiError('You asked 5 times in this space within an hour. Try again later.', 409, 409))
    await review()
    press(ASK)

    expect(await screen.findByRole('alert')).toHaveTextContent('You asked 5 times in this space within an hour. Try again later.')
  })

  it.each(['not_available', 'model_unreachable'])('switchedOffMeanwhile_%s_IsSaid_AndCannotBeAskedAgain', async (code) => {
    askAdvice.mockResolvedValue(failed(code, { available: false }))
    await review()
    press(ASK)

    expect(await screen.findByText(failureOf(failed(code)).text)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Ask/ })).toBeNull()
  })

  it('anAnswerThatMayNotBeRead_IsNotWaitedForForever', async () => {
    getAdvice.mockResolvedValueOnce(RUNNING).mockRejectedValue(new ApiError('Gone', 404, 404))
    await review()
    await act(async () => end('finished'))

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText(/The AI is looking/)).toBeNull()
  })

  it.each([['provider_changed', true], ['model_refused', true], ['model_unreachable', true], ['model_timed_out', true], ['answer_unusable', true], ['cancelled', true], ['a_later_one', true], ['constructor', true], [null, true], ['not_available', false], ['package_changed', false], ['package_unreadable', false], ['stopped', false]])('%s_HasWords_AndAskingAgainWhereItCanHelp_%s', async (code, again) => {
    getAdvice.mockResolvedValue(failed(code))
    await review()

    expect(card()).toHaveTextContent(failureOf(failed(code)).text)
    expect(failureOf(failed(code)).text).toMatch(/^[A-Z].+\.$/)
    expect(screen.queryAllByRole('button', { name: 'Ask again' })).toHaveLength(again ? 1 : 0)
  })
})

describe('an answer', () => {
  it('isShownAsTheWordsOfTheAI_WithItsPlace_AndAsTextOnly', async () => {
    getAdvice.mockResolvedValue(answered(proposal({ reason: 'See <a href="https://bad.example">this</a>' })))
    await review()

    expect(card()).toHaveTextContent('The AI says: See <a href="https://bad.example">this</a>')
    expect(card()).toHaveTextContent('server.js, line 12: app.listen(8080)')
    expect(within(card()!).queryByRole('link')).toBeNull()
  })

  it('usingOne_FillsTheForm_ShowsWhatItReplaces_AndPublishesNothing', async () => {
    getAdvice.mockResolvedValue(answered(proposal(), proposal({ id: 'p4', kind: 'healthPath', value: '/health' })))
    await review()

    expect(card()).toHaveTextContent('It would replace 3000')
    press('Use it: Port 8080')
    press('Use it: Page to check: /health')

    expect(screen.getByLabelText('Port')).toHaveValue('8080')
    expect(screen.getByLabelText('Page to check')).toHaveValue('/health')
    expect(screen.getAllByText('Filled in above. You can still change it.')).toHaveLength(2)
    expect(screen.getAllByText('Filled in above. You can still change it.')[1]).toHaveFocus()
    expect(startSetup).not.toHaveBeenCalled()
    expect(await publish()).toMatchObject({ containerPort: 8080, healthPath: '/health' })
  })

  it('whatWasTypedAfterwards_IsNotReplacedUnseen', async () => {
    getAdvice.mockResolvedValue(answered(proposal()))
    await review()
    press('Use it: Port 8080')
    fireEvent.change(screen.getByLabelText('Port'), { target: { value: '9000' } })

    expect(card()).toHaveTextContent('It would replace 9000')
    expect(screen.getByLabelText('Port')).toHaveValue('9000')
  })

  it('aVariableTheProjectNames_FillsItsRow_AndShowsIt', async () => {
    getAdvice.mockResolvedValue(answered(LEVEL))
    await review([known('LOG_LEVEL')])
    press(/^Use it: Variable LOG_LEVEL/)

    expect(screen.getAllByLabelText('LOG_LEVEL')).toHaveLength(1)
    expect(screen.getByLabelText('LOG_LEVEL')).toHaveValue('info')
    expect((await publish()).variables).toEqual([{ name: 'LOG_LEVEL', value: 'info', isSensitive: false }])
  })

  it('aSecret_IsAddedEmpty_AndTypedByThePerson', async () => {
    getAdvice.mockResolvedValue(answered(DATABASE))
    await review()
    press('Use it: Variable DATABASE_URL, a secret')

    expect(screen.getByText('Added above. Type its value there.')).toBeInTheDocument()
    expect(screen.getByLabelText('DATABASE_URL')).toHaveValue('')
    press('Publish')
    expect(screen.getByText('Give DATABASE_URL a value, or leave it out.')).toBeInTheDocument()
    expect(startSetup).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('DATABASE_URL'), { target: { value: 'postgres://db' } })
    expect((await publish()).variables).toEqual([{ name: 'DATABASE_URL', value: 'postgres://db', isSensitive: true }])
  })

  it.each([['nothing', []], ['whatTheFormHas', [proposal({ value: '3000' })]], ['whatThisPageCannotUse', [proposal({ kind: 'dockerfile', value: 'docker/Dockerfile' }), proposal({ kind: 'later' })]]])('with_%s_SaysThatThereIsNothingToFillIn', async (_, proposals) => {
    getAdvice.mockResolvedValue(answered(...proposals))
    await review()

    expect(card()).toHaveTextContent('There is nothing the AI can fill in here.')
  })
})

describe('what a suggestion would change', () => {
  const form = (over: Partial<PublishForm> = {}): PublishForm => ({ port: '3000', healthPath: '/', rows: [], buildTime: [], ...over })
  const typed = (over = {}) => ({ ...newRow('LOG_LEVEL'), value: 'debug', isSensitive: false, ...over })

  it.each([
    ['a website has no port', proposal(), form({ port: null }), null],
    ['no value', proposal({ value: null }), form(), null],
    ['a server that passes no variables', LEVEL, form({ rows: null }), null],
    ['read while it is built', LEVEL, form({ buildTime: ['log_level'] }), null],
    ['a new variable', LEVEL, form(), { state: 'open' }],
    ['the same value', LEVEL, form({ rows: [typed({ value: 'info' })] }), { state: 'held' }],
    ['another value, in sight', LEVEL, form({ rows: [typed()] }), { state: 'open', now: 'debug' }],
    ['the same name in other letters', LEVEL, form({ rows: [typed({ name: 'log_level' })] }), { state: 'open', now: 'debug' }],
    ['a secret somebody typed', LEVEL, form({ rows: [typed({ isSensitive: true })] }), { state: 'held' }],
    ['a random secret', LEVEL, form({ rows: [typed({ value: '', generate: true })] }), { state: 'held' }],
    ['without a value, in sight', DATABASE, form({ rows: rowsOf([known('DATABASE_URL', { needsPerson: true })]) }), { state: 'held' }],
    ['without a value, behind the button', DATABASE, form({ rows: rowsOf([known('DATABASE_URL')]) }), { state: 'open' }],
  ])('%s', (_, suggestion, now, expected) => expect(standingOf(suggestion, now)).toEqual(expected))

  it('aSecretStaysOne_AndAValueOnlyThePersonKnows_IsTreatedAsOne', () => {
    expect(withSuggested([typed({ isSensitive: true, value: '' })], 'LOG_LEVEL', 'info', false)[0]).toMatchObject({ isSensitive: true, value: 'info' })
    expect(withSuggested([typed()], 'LOG_LEVEL', null, true)[0]).toMatchObject({ isSensitive: true, value: 'debug' })
    expect(withSuggested([], 'API_HOST', null, false)[0]).toMatchObject({ isSensitive: true, value: '' })
  })

  it('longTexts_AreCut', () => {
    expect(reasonOf(proposal({ reason: 'a'.repeat(900) }) as Suggestion)).toHaveLength(300)
    expect(quoteOf(proposal({ quote: 'a'.repeat(900) }) as Suggestion)).toHaveLength(200)
  })
})
