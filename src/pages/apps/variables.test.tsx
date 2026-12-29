import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import type { AppDetail, AppVariable, AppVariableInput, PublishAppCommand } from 'pages/apis/apps'
import type { AppSetup } from 'pages/apis/appSetups'
import type { PackageFacts, PackageVariable } from 'pages/apis/builtInPackages'
import AppPage from './detail'
import NewApp from './new'
import PublishingPage from './publishing'
import { startPublish, stateOfStarted } from './setups'
import { inputsOf, missingIn, namedIn, newRow, rowProblem, rowsOf, withValues } from './variables'

const SECRET = 'postgres://shop:do-not-keep-me@db/shop'

let permissions: string[] = []
const getApp = vi.fn()
const getVariables = vi.fn()
const recommend = vi.fn()
const startSetup = vi.fn()
const getSetup = vi.fn()
const upload = vi.fn()

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ loaded: true, permissions, hasPermission: (p: string) => permissions.includes(p) }) }))
vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { id: 3, slug: 'Spaces-3', name: 'Default' } }) }))
vi.mock('pages/apis/apps', () => ({
  getApp: (...args: unknown[]) => getApp(...args),
  getAppVariables: (...args: unknown[]) => getVariables(...args),
  listAppServers: () => Promise.resolve([{ id: 41, name: 'web', available: true }]),
  publishApp: vi.fn(),
  goBackTo: vi.fn(),
  getAppSteps: () => Promise.resolve(null),
}))
vi.mock('pages/apis/appSetups', () => ({
  startAppSetup: (...args: unknown[]) => startSetup(...args),
  getAppSetup: (...args: unknown[]) => getSetup(...args),
  listOpenAppSetups: () => Promise.resolve([]),
  cancelAppSetup: vi.fn(),
  appSetupEventsPath: (id: number) => `/v2/apps/setups/${id}/events`,
}))
vi.mock('pages/apis/builtInPackages', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/builtInPackages')>()), getRecipeRecommendations: (...args: unknown[]) => recommend(...args) }))
vi.mock('./uploadProject', () => ({ projectNameOf: () => 'shop', uploadProject: () => upload(), discardProject: vi.fn() }))
vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: () => Promise.reject(new ApiError('Not found', 404, 404)) }))
vi.mock('pages/project-access/ProjectAccess', () => ({ ProjectAccess: () => null }))
vi.mock('pages/project-access/ShareProject', () => ({ ShareButton: () => null }))
vi.mock('pages/apis/serverTask', () => ({ getServerTaskDetails: () => new Promise(() => {}), serverTaskEventsPath: () => '' }))
vi.mock('utils/followLive', async (importActual) => ({ ...(await importActual<typeof import('utils/followLive')>()), followLive: vi.fn(() => new Promise(() => {})) }))

const PUBLISHER = ['FeedView', 'FeedEdit', 'MachineView', 'ProjectCreate', 'ProcessEdit', 'ReleaseCreate', 'ReleaseEdit', 'DeploymentCreate', 'ProjectView']
const known = (name: string, over: Partial<PackageVariable> = {}): PackageVariable => ({ name, kind: 'Person', secret: false, buildTime: false, namesLocalhost: false, needsPerson: false, ...over })
const stored = (name: string, over: Partial<AppVariable> = {}): AppVariable => ({ name, value: 'info', isSensitive: false, isFromVariablesPage: false, inUse: true, ...over })
const version = (over: object = {}) => ({ releaseId: 2, deploymentId: 20, taskId: 200, version: '1.0.1', state: 'Failed', at: new Date().toISOString(), isOnline: false, canGoBackTo: false, packageSha256: 'sha-1', ...over })
const detail = (over: Partial<AppDetail> = {}): AppDetail => ({ projectId: 7, name: 'Shop', slug: 'shop', packageId: 'shop', kind: 'dockerfile', status: 'Online', version: '1.0.0', servers: [], canPublish: true, canUpload: true, environmentId: 5, lastTaskId: 200, versions: [version(), version({ releaseId: 1, deploymentId: 10, version: '1.0.0', isOnline: true, packageSha256: 'sha-0' })], ...over })
const FAILED: Partial<AppDetail> = { status: 'NeedsAttention', problem: { code: 'exited_at_start', detail: '1', version: '1.0.1', help: { actions: ['change_field', 'new_version', 'open_log'], who: 'publisher', fields: ['variables'] } } }
const running = (over: Partial<AppSetup> = {}): AppSetup => ({ id: 12, projectId: null, name: 'Shop', packageId: 'shop', version: '1.0.0', status: 'Running', items: [{ code: 'prepare', state: 'Active', actions: [] }], ...over })
const refused = (over: Partial<AppSetup> = {}) => running({ status: 'Failed', resultCode: 'unexpected_error', help: { actions: ['retry'], who: 'publisher' }, ...over })
const NEW_APP: PublishAppCommand = { spaceId: 3, name: 'Shop', machineId: 41, packageId: 'shop', version: '1.0.0', packageSha256: 'sha' }

let leave: () => void

const Where = () => {
  const { pathname, state } = useLocation()
  const navigate = useNavigate()
  leave = () => navigate('/')

  return <output data-testid="where">{JSON.stringify({ pathname, state })}</output>
}

function show(pathname: string, state?: object) {
  return render(
    <MemoryRouter initialEntries={[{ pathname, state }]}>
      <Where />
      <Routes>
        <Route path="/" element={<p>Elsewhere</p>} />
        <Route path="/:spaceId/apps/new" element={<NewApp />} />
        <Route path="/:spaceId/apps/publishing/:setupId" element={<PublishingPage />} />
        <Route path="/:spaceId/apps/:projectId" element={<AppPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const where = () => screen.getByTestId('where').textContent ?? ''
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const sent = () => startSetup.mock.lastCall![0] as PublishAppCommand
const nothingKept = (value = SECRET) => {
  expect(where()).not.toContain(value)
  expect(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).not.toContain(value)
}

beforeEach(() => {
  permissions = PUBLISHER
  for (const mock of [getApp, getVariables, recommend, startSetup, getSetup, upload]) mock.mockReset()
  getApp.mockResolvedValue(detail())
  getVariables.mockResolvedValue({ canEdit: true, items: [] })
  recommend.mockResolvedValue({ facts: { values: {} } })
  startSetup.mockResolvedValue({ id: 12 })
  getSetup.mockResolvedValue(running())
})

afterEach(cleanup)

describe('the rows', () => {
  it('whatTheAppHas_ComesFirst_AndIsNotNamedTwice_AndNamesOfTheBuildAreLeftOut', () => {
    const rows = rowsOf([known('LOG_LEVEL'), known('DATABASE_URL', { secret: true }), known('VITE_API', { buildTime: true })], [stored('LOG_LEVEL'), stored('FROM_PAGE', { isFromVariablesPage: true }), stored('OF_PART', { part: 'api' })])

    expect(rows.map(({ name, isSensitive, value }) => [name, isSensitive, value])).toEqual([['LOG_LEVEL', false, 'info'], ['DATABASE_URL', true, '']])
  })

  it('whatTheVariablesPageGives_IsNotAskedFor_WhileWhatOnlyOnePartHas_Is', () => {
    const needed = { needsPerson: true }
    const rows = rowsOf([known('DATABASE_URL', needed), known('API_KEY', needed)], [stored('database_url', { isFromVariablesPage: true }), stored('API_KEY', { isFromVariablesPage: true, part: 'api' })])

    expect(rows.map(({ name }) => name)).toEqual(['API_KEY'])
    expect(missingIn(rows)).toEqual(['API_KEY'])
  })

  it('onlyWhatChanges_IsSent', () => {
    const rows = rowsOf([known('EMPTY'), known('KEY', { secret: true })], [stored('SAME'), stored('OTHER'), stored('GONE'), stored('HIDDEN', { isSensitive: true, value: null }), stored('NOW_SECRET')])
    const by: Record<string, object> = { OTHER: { value: 'debug' }, GONE: { remove: true }, KEY: { generate: true }, NOW_SECRET: { isSensitive: true } }

    expect(inputsOf(rows.map((row) => ({ ...row, ...by[row.name] })))).toEqual([
      { name: 'OTHER', value: 'debug', isSensitive: false },
      { name: 'GONE', remove: true },
      { name: 'NOW_SECRET', value: 'info', isSensitive: true },
      { name: 'KEY', isSensitive: true, generate: true },
    ])
  })

  it.each([
    ['without a name', { value: 'x' }, 'Give it a name.'],
    ['with a space', { name: 'A B', value: 'x' }, 'A name has no spaces and no =, and does not start with #.'],
    ['there already', { name: 'log_level', value: 'x' }, 'log_level is in the list already.'],
    ['without a value', { name: 'A' }, 'Give A a value, or leave it out.'],
    ['nothing typed', {}, null],
    ['right', { name: 'A', value: 'x' }, null],
  ])('oneOfTheirOwn_%s', (_, by, problem) => {
    const row = { ...newRow(), ...by }

    expect(rowProblem(row, [...rowsOf([], [stored('LOG_LEVEL')]), row])).toBe(problem)
  })

  it('aStoredValueThatIsEmptied_IsNotSent', () => {
    const [row] = rowsOf([], [stored('LOG_LEVEL')])

    expect(rowProblem({ ...row, value: '' }, [row])).toBe('Give LOG_LEVEL a value, or take it away.')
    expect(rowProblem({ ...row, value: '', remove: true }, [row])).toBeNull()
  })

  it('onlyWhatIsNeededAndHasNothing_IsMissing', () => {
    const needed = { needsPerson: true }
    const rows = rowsOf([known('HAS', needed), known('NEEDED', needed), known('TYPED', needed), known('OPTIONAL')], [stored('HAS')])

    expect(missingIn(rows.map((row) => (row.name === 'TYPED' ? { ...row, value: 'x' } : row)))).toEqual(['NEEDED'])
  })
})

describe('the port of an app', () => {
  const PORT = known('PORT', { kind: 'Platform', value: '3000' })
  const factsOf = (values: Record<string, string>, ...variables: PackageVariable[]) => ({ schemaVersion: 1, values, variables }) as unknown as PackageFacts
  const NAMED = { 'port.named': 'true' }

  it.each([
    ['of a project that Squid builds', NAMED, PORT, 'build', false, 'always'],
    ['of a project with its own Dockerfile', NAMED, PORT, 'dockerfile', false, 'unless-the-image-does'],
    ['on a server that sets none', {}, PORT, 'dockerfile', false, undefined],
    ['of an app of several parts', NAMED, PORT, 'dockerfile', true, undefined],
    ['of an app that Squid does not run', NAMED, PORT, 'static-site', false, undefined],
    ['that a person has to give', NAMED, known('PORT'), 'dockerfile', false, undefined],
    ['of something else', NAMED, known('API_PORT', { kind: 'Platform' }), 'build', false, undefined],
  ] as const)('%s', (_, values, variable, kind, hasParts, given) => {
    expect(namedIn(factsOf(values, variable), kind, hasParts)).toEqual([given ? { ...variable, givenBySquid: given } : variable])
  })

  const settings = async (over: Partial<AppDetail>, values: Record<string, string>) => {
    getApp.mockResolvedValue(detail(over))
    recommend.mockResolvedValue({ facts: factsOf(values, PORT) })
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByText('Settings'))
    fireEvent.click(await screen.findByRole('button', { name: 'Show 1 more your project can use' }))
  }

  it.each([
    ['build', 'Leave it empty, and Squid sets it to the port of your app.'],
    ['dockerfile', 'Leave it empty, and Squid sets it to the port of your app, if your image does not set one.'],
  ])('isSaidInTheSettings_UntilOneIsTyped: %s', async (kind, text) => {
    await settings({ kind }, NAMED)
    expect(screen.getByText(text)).toBeInTheDocument()

    type('PORT', '5000')
    expect(screen.queryByText(/Squid sets it/)).toBeNull()
  })

  it('isNotSaidOnAServerThatSetsNone', async () => {
    await settings({}, {})

    expect(screen.getByLabelText('PORT')).toBeInTheDocument()
    expect(screen.queryByText(/Squid sets it/)).toBeNull()
  })

  it('isNotSaidForAnAppOfSeveralParts', async () => {
    await settings({ parts: [{ name: 'web', public: true }, { name: 'worker' }] as AppDetail['parts'] }, NAMED)

    expect(screen.getByLabelText('PORT')).toBeInTheDocument()
    expect(screen.queryByText(/Squid sets it/)).toBeNull()
  })

  it('isNotSaidOfOneThatIsStored', async () => {
    getApp.mockResolvedValue(detail())
    getVariables.mockResolvedValue({ canEdit: true, items: [stored('PORT', { value: '', isSensitive: true })] })
    recommend.mockResolvedValue({ facts: factsOf(NAMED, PORT) })
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByText('Settings'))

    expect(await screen.findByLabelText('PORT')).toBeInTheDocument()
    expect(screen.queryByText(/Squid sets it/)).toBeNull()
  })

  it('isSaidForANewApp', async () => {
    upload.mockResolvedValue({ packageId: 'shop', version: '1.0.0', sha256: 'sha', isNew: true, recommendations: { inspected: true, facts: factsOf({ ...NAMED, 'dockerfile.expose.port': '8080' }, PORT), selection: { candidates: [{ kind: 'dockerfile', score: 1, reasons: [], passesVariables: true }] } } })
    show('/Spaces-3/apps/new', { content: { kind: 'archive', file: new File(['x'], 'shop.zip') } })
    fireEvent.click(await screen.findByRole('button', { name: 'Show run details' }))
    press('Show 1 more your project can use')

    expect(screen.getByText(/if your image does not set one\./)).toBeInTheDocument()
  })
})

describe('a new app', () => {
  const project = (variables: PackageVariable[], passesVariables: boolean | undefined = true) => ({ packageId: 'shop', version: '1.0.0', sha256: 'sha', isNew: true, recommendations: { inspected: true, facts: { values: { 'dockerfile.expose.port': '8080' }, variables }, selection: { candidates: [{ kind: 'dockerfile', score: 1, reasons: [], passesVariables }], validKinds: [] } } })
  const review = async (variables: PackageVariable[], passes?: boolean) => {
    upload.mockResolvedValue(project(variables, passes))
    show('/Spaces-3/apps/new', { content: { kind: 'archive', file: new File(['x'], 'shop.zip') } })
    await screen.findByText('Check and publish')
    await screen.findByLabelText(/web/)
  }

  it('whatItNeeds_IsAskedFromTheStart_WithWhereItIsNamed', async () => {
    await review([known('DATABASE_URL', { secret: true, needsPerson: true, namesLocalhost: true, source: { file: '.env.example', line: 3 } }), known('THEME', { value: 'light' }), known('VITE_API', { buildTime: true })])

    expect(screen.getByLabelText('DATABASE_URL')).toBeInTheDocument()
    expect(screen.getByText(/Your project needs it\. Named in \.env\.example, line 3\. The example there says localhost/)).toBeInTheDocument()
    expect(screen.getByText('DATABASE_URL has no value. The app may not start without it.')).toBeInTheDocument()
    expect(screen.getByText(/^VITE_API is read while your app is built, so a value given here would come too late\. If everybody may see its value, put it into the \.env\.production file/)).toBeInTheDocument()
    expect(screen.queryByLabelText('THEME')).toBeNull()
    expect(screen.queryByRole('button', { name: /random/ })).toBeNull()

    press('Show 1 more your project can use')
    expect(screen.getByLabelText('THEME')).toHaveAttribute('placeholder', 'For example light')
  })

  it('withoutAValue_ItIsPublishedAllTheSame', async () => {
    await review([known('DATABASE_URL', { secret: true, needsPerson: true })])
    press('Publish')

    await waitFor(() => expect(startSetup).toHaveBeenCalled())
    expect(sent()).not.toHaveProperty('variables')
  })

  it('aSecret_IsSent_AndKeptNowhere', async () => {
    await review([known('DATABASE_URL', { secret: true, needsPerson: true })])
    type('DATABASE_URL', SECRET)
    expect(screen.queryByText(/has no value/)).toBeNull()
    press('Publish')

    await waitFor(() => expect(where()).toContain('/apps/publishing/12'))
    expect(sent().variables).toEqual([{ name: 'DATABASE_URL', value: SECRET, isSensitive: true }])
    expect(where()).toContain('DATABASE_URL')
    nothingKept()
  })

  it('aRandomSecret_IsOffered_NeverChosen', async () => {
    await review([known('SESSION_KEY', { secret: true, kind: 'RandomSecret' })])
    press('Publish')
    await waitFor(() => expect(startSetup).toHaveBeenCalled())
    expect(sent()).not.toHaveProperty('variables')
    cleanup()

    await review([known('SESSION_KEY', { secret: true, kind: 'RandomSecret' })])
    press('Make a random secret for SESSION_KEY')
    expect(screen.getByText(/not for the password of a database/)).toBeInTheDocument()
    press('Publish')
    await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(2))
    expect(sent().variables).toEqual([{ name: 'SESSION_KEY', isSensitive: true, generate: true }])
  })

  it('nothingAskedFor_StaysBehindTheRunDetails', async () => {
    await review([known('THEME')])

    expect(screen.queryByText('Variables')).toBeNull()
    press('Show run details')
    expect(screen.getByText('Variables')).toBeInTheDocument()
  })

  it('aServerThatWouldIgnoreThem_IsNotGivenAny', async () => {
    await review([known('DATABASE_URL', { needsPerson: true })], false)
    press('Show run details')

    expect(screen.queryByText('Variables')).toBeNull()
    expect(screen.queryByText(/has no value/)).toBeNull()
  })

  it('oneThatCannotBeSent_StopsThePublish', async () => {
    await review([])
    press('Show run details')
    press('Add a variable')
    fireEvent.change(screen.getByLabelText('Name of the variable'), { target: { value: 'A B' } })
    press('Publish')

    expect(await screen.findByText(/A name has no spaces/)).toBeInTheDocument()
    expect(startSetup).not.toHaveBeenCalled()
  })
})

describe('the settings of an app', () => {
  const settings = async (items: AppVariable[], app: Partial<AppDetail> = {}, canEdit = true) => {
    getApp.mockResolvedValue(detail(app))
    getVariables.mockResolvedValue({ canEdit, items })
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('tab', { name: 'Settings' }).catch(() => screen.getByText('Settings')))
  }

  it.each([['the one that is online', {}, '1.0.0', 'sha-0'], ['after a failure the one that failed', FAILED, '1.0.1', 'sha-1']])('publishesAgain_%s_AndSaysWhich', async (_, app, wanted, sha) => {
    await settings([stored('LOG_LEVEL')], app)
    fireEvent.change((await screen.findAllByLabelText('LOG_LEVEL')).at(-1)!, { target: { value: 'debug' } })

    expect(screen.getByText(`Publishes version ${wanted} with these settings.`)).toBeInTheDocument()
    press('Save and publish again')
    await waitFor(() => expect(startSetup).toHaveBeenCalled())
    expect(sent()).toMatchObject({ projectId: 7, version: wanted, packageSha256: sha, variables: [{ name: 'LOG_LEVEL', value: 'debug', isSensitive: false }] })
    await waitFor(() => expect(getSetup).toHaveBeenCalled())
    nothingKept('debug')
  })

  it('takingOneAway_IsSaidByName_BeforeItIsPublished', async () => {
    await settings([stored('LOG_LEVEL')])
    await screen.findByLabelText('LOG_LEVEL')
    expect(screen.getByRole('button', { name: 'Save and publish again' })).toBeDisabled()
    press('Take LOG_LEVEL away')

    expect(screen.getByText('LOG_LEVEL is taken away when you publish. Your app no longer gets it.')).toBeInTheDocument()
    expect(startSetup).not.toHaveBeenCalled()
    press('Save and publish again')
    await waitFor(() => expect(startSetup).toHaveBeenCalled())
    expect(sent().variables).toEqual([{ name: 'LOG_LEVEL', remove: true }])
  })

  it('aStoredSecret_IsNeverShown_AndStaysUnlessReplaced', async () => {
    await settings([stored('TOKEN', { isSensitive: true, value: null })])

    expect(await screen.findByLabelText('TOKEN')).toHaveValue('')
    expect(screen.getByLabelText('TOKEN')).toHaveAttribute('placeholder', 'Set. Type to replace it')
    expect(screen.getByRole('checkbox', { name: 'TOKEN is a secret' })).toBeDisabled()
  })

  it('oneFromTheVariablesPage_IsOnlyShown_AndLeadsThere', async () => {
    await settings([stored('SHARED', { isFromVariablesPage: true, value: 'x' }), stored('OF_PART', { part: 'api', value: 'y' })])

    expect(await screen.findByRole('link', { name: 'Open the Variables page' })).toHaveAttribute('href', '/Spaces-3/projects/shop/variables')
    expect(screen.getByText('Only for the part api of the app.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /away/ })).toBeNull()

    press('Give this app its own value')
    expect(screen.getByText(/For the place this app runs in only/)).toBeInTheDocument()
    type('SHARED', 'mine')
    press('Save and publish again')
    await waitFor(() => expect(startSetup).toHaveBeenCalled())
    expect(sent().variables).toEqual([{ name: 'SHARED', value: 'mine', isSensitive: false }])
  })

  it('oneTheOnlineVersionDoesNotUse_CanBePublishedAsItIs', async () => {
    await settings([stored('LOG_LEVEL', { inUse: false })])

    expect(await screen.findByText('Your app gets it from the next publish on.')).toBeInTheDocument()
    press('Save and publish again')
    await waitFor(() => expect(startSetup).toHaveBeenCalled())
    expect(sent()).not.toHaveProperty('variables')
  })

  it.each([[true, 'Version 1.0.0, which is online, has it.'], [false, 'Your app gets it from the next publish on.'], [null, 'It cannot be told whether version 1.0.0, which is online, has this value yet.']])('whetherItIsOnline_%s_IsSaidAsItIsKnown', async (inUse, sentence) => {
    await settings([stored('LOG_LEVEL', { inUse })])

    expect(await screen.findByText(sentence)).toBeInTheDocument()
  })

  it('anAppThatWasNeverDeployed_IsNotCalledForbidden', async () => {
    await settings([], { versions: [], version: null, status: 'NotOnline', lastTaskId: null }, false)

    expect(await screen.findByText(/Nothing of this app was deployed yet/)).toBeInTheDocument()
    expect(screen.queryByText(/not change them|may not see/)).toBeNull()
  })

  it('whoMayOnlySeeThem_GetsNoFields', async () => {
    await settings([stored('LOG_LEVEL')], {}, false)

    expect(await screen.findByText(/You may see the variables of this app, not change them/)).toBeInTheDocument()
    expect(screen.queryByLabelText('LOG_LEVEL')).toBeNull()
    expect(screen.queryByRole('button', { name: /Add a variable/ })).toBeNull()
  })

  it.each([[403, /You may not see the variables of this app/], [500, /could not be loaded/]])('refusedWith%s_IsOneSentence', async (status, sentence) => {
    getVariables.mockReset()
    await settings([])
    cleanup()
    getVariables.mockRejectedValue(new ApiError('no', status, status))
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByText('Settings'))

    expect(await screen.findByText(sentence)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add a variable/ })).toBeNull()
  })

  it('anOlderServer_HasNoVariables', async () => {
    getVariables.mockRejectedValue(new ApiError('Not found', 404, 404))
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByText('Settings'))

    await waitFor(() => expect(screen.queryByText('Variables')).toBeNull())
    expect(screen.getByLabelText('Port')).toBeInTheDocument()
  })
})

describe('an app that stopped when it started', () => {
  it('getsWhatItMisses_OnTheSpot', async () => {
    getApp.mockResolvedValue(detail(FAILED))
    recommend.mockImplementation((packageId: string, asked: string) => Promise.resolve({ facts: { values: {}, variables: packageId === 'shop' && asked === '1.0.1' ? [known('DATABASE_URL', { secret: true, needsPerson: true })] : [known('OLD', { needsPerson: true })] } }))
    show('/Spaces-3/apps/7')

    const repair = within(await screen.findByRole('region', { name: 'Variables of the app' }))
    fireEvent.change(repair.getByLabelText('DATABASE_URL'), { target: { value: SECRET } })
    expect(repair.queryByLabelText('OLD')).toBeNull()
    fireEvent.click(repair.getByRole('button', { name: 'Publish version 1.0.1 again' }))

    await waitFor(() => expect(where()).toContain('/apps/publishing/12'))
    expect(sent()).toMatchObject({ version: '1.0.1', packageSha256: 'sha-1', variables: [{ name: 'DATABASE_URL', value: SECRET, isSensitive: true }] })
    nothingKept()
  })

  it('withoutWhatItsFilesName_WhatItHasIsStillShown', async () => {
    getApp.mockResolvedValue(detail(FAILED))
    getVariables.mockResolvedValue({ canEdit: true, items: [stored('LOG_LEVEL')] })
    recommend.mockRejectedValue(new ApiError('Gone', 404, 404))
    show('/Spaces-3/apps/7')

    expect(await screen.findByLabelText('LOG_LEVEL')).toBeInTheDocument()
  })

  it('aRefusal_KeepsWhatWasTyped', async () => {
    getApp.mockResolvedValue(detail(FAILED))
    getVariables.mockResolvedValue({ canEdit: true, items: [stored('LOG_LEVEL')] })
    startSetup.mockRejectedValue(new ApiError('Not now', 409, 409))
    show('/Spaces-3/apps/7')
    fireEvent.change(await screen.findByLabelText('LOG_LEVEL'), { target: { value: 'debug' } })
    press('Publish version 1.0.1 again')

    expect(await screen.findByText('Not now')).toBeInTheDocument()
    expect(screen.getByLabelText('LOG_LEVEL')).toHaveValue('debug')
  })

  it('aFailureThatNoVariableHelps_AsksForNone', async () => {
    getApp.mockResolvedValue(detail({ ...FAILED, problem: { ...FAILED.problem!, code: 'port_taken', help: { actions: ['retry'], who: 'server' } } }))
    show('/Spaces-3/apps/7')

    await screen.findByRole('button', { name: 'Publish again' })
    expect(screen.queryByRole('region', { name: 'Variables of the app' })).toBeNull()
    expect(getVariables).not.toHaveBeenCalled()
  })
})

describe('the values that were given', () => {
  const VARIABLES: AppVariableInput[] = [{ name: 'DATABASE_URL', value: SECRET, isSensitive: true }, { name: 'KEY', generate: true }]
  const started = async (id: number, variables = VARIABLES) => {
    startSetup.mockResolvedValue({ id })

    return stateOfStarted(await startPublish({ ...NEW_APP, variables }))
  }
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)))

  it('areSentAgain_FromTheSamePage', async () => {
    const state = await started(21)
    getSetup.mockResolvedValue(refused({ id: 21 }))
    startSetup.mockResolvedValue({ id: 22 })
    show('/Spaces-3/apps/publishing/21', state)
    fireEvent.click(await screen.findByRole('button', { name: 'Publish again' }))

    await waitFor(() => expect(where()).toContain('/apps/publishing/22'))
    expect(sent().variables).toEqual(VARIABLES)
    nothingKept()
    await settle()
    expect(withValues({ ...NEW_APP, variables: [{ name: 'DATABASE_URL' }] }, 21).lost).toBe(true)
    expect(withValues({ ...NEW_APP, variables: [{ name: 'DATABASE_URL' }] }, 22).lost).toBe(false)
  })

  it('areAskedForAgain_OnceTheyAreGone', async () => {
    const state = JSON.parse(JSON.stringify(await started(23)))
    getSetup.mockResolvedValue(refused({ id: 23 }))
    show('/Spaces-3/apps/publishing/23', state)
    await screen.findByRole('button', { name: 'Publish again' })
    act(() => leave())
    await settle()
    cleanup()

    show('/Spaces-3/apps/publishing/23', state)
    expect(await screen.findByText(/^Variables were given with this publish/)).toBeInTheDocument()
    const calls = startSetup.mock.calls.length
    press('Publish again')
    expect(await screen.findByText('Give DATABASE_URL a value, or leave it out.')).toBeInTheDocument()
    expect(startSetup).toHaveBeenCalledTimes(calls)

    type('DATABASE_URL', 'postgres://again')
    press('Publish again')
    await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(calls + 1))
    expect(sent().variables).toEqual([{ name: 'DATABASE_URL', value: 'postgres://again', isSensitive: true }, { name: 'KEY', isSensitive: true, generate: true }])
  })

  it('areNotLeftOutSilently_ByTheAnswerToAnotherQuestion', async () => {
    const state = JSON.parse(JSON.stringify(await started(26)))
    const scripts = refused({ id: 26, resultCode: 'package_scripts_not_run', resultDetail: 'deploy.sh' })
    getSetup.mockResolvedValue(scripts)
    show('/Spaces-3/apps/publishing/26', state)
    expect(await screen.findByRole('button', { name: /without/i })).toBeInTheDocument()
    act(() => leave())
    await settle()
    cleanup()

    show('/Spaces-3/apps/publishing/26', state)
    expect(await screen.findByText(/Publish it again, and Squid asks/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /without/i })).toBeNull()
  })

  it.each([[true, 1], [false, 0], [undefined, 0]])('inAnotherBrowser_ThatThereWereSome_%s_IsSaid', async (hadVariables, times) => {
    getSetup.mockResolvedValue(refused({ id: 27, hadVariables }))
    show('/Spaces-3/apps/publishing/27')

    await screen.findByRole('alert')
    expect(screen.queryAllByText(/^Variables were given with this publish/)).toHaveLength(times)
    expect(screen.queryByRole('button', { name: 'Publish again' })).toBeNull()
  })

  it('goOnceThePublishWorked', async () => {
    const state = await started(24)
    getSetup.mockResolvedValue(running({ id: 24, status: 'Succeeded' }))
    show('/Spaces-3/apps/publishing/24', state)

    await waitFor(() => expect(withValues(state.command as PublishAppCommand, 24).lost).toBe(true))
  })

  it('areNotNeeded_WhereNoneWasTyped', async () => {
    const state = await started(25, [{ name: 'KEY', generate: true }, { name: 'OLD', remove: true }])

    expect(withValues(state.command as PublishAppCommand, 999).lost).toBe(false)
  })
})
