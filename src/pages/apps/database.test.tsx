import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import type { AppDatabase, AppDetail, DatabaseWork } from 'pages/apis/apps'
import type { RecipeRecommendations } from 'pages/apis/builtInPackages'
import { findingOf, isAboutDatabase, PUBLISH_PERMISSIONS, variableNameError } from './appsModel'
import { sizeText } from './DatabaseCard'
import Apps from './index'
import AppPage from './detail'
import NewApp from './new'
import PublishingPage from './publishing'

let permissions: string[] = []
const api = vi.hoisted(() => ({ listApps: vi.fn(), getApp: vi.fn(), listAppServers: vi.fn(), publishApp: vi.fn(), goBackTo: vi.fn(), pushAppVersion: vi.fn(), deleteAppVersion: vi.fn(), getAppSteps: vi.fn(), getAppVariables: vi.fn(), listKeptFiles: vi.fn(), listLeftFiles: vi.fn(), listDatabases: vi.fn(), listLeftDatabases: vi.fn(), backUpDatabase: vi.fn(), restoreDatabase: vi.fn(), deleteDatabase: vi.fn(), dropDatabase: vi.fn(), forgetDatabase: vi.fn() }))
const recommend = vi.fn()
const mine = vi.fn()
const startSetup = vi.fn()

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ loaded: true, permissions, hasPermission: (p: string) => permissions.includes(p) }) }))
vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { id: 3, slug: 'Spaces-3', name: 'Default' } }) }))
vi.mock('pages/apis/apps', () => api)
vi.mock('pages/apis/appSetups', () => ({ startAppSetup: (...args: unknown[]) => startSetup(...args), getAppSetup: () => new Promise(() => {}), listOpenAppSetups: () => Promise.resolve([]), cancelAppSetup: vi.fn(), appSetupEventsPath: () => '' }))
vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: () => mine() }))
vi.mock('pages/project-access/ProjectAccess', () => ({ ProjectAccess: () => null }))
vi.mock('pages/project-access/ShareProject', () => ({ ShareButton: () => null }))
vi.mock('pages/apis/serverTask', () => ({ getServerTaskDetails: () => new Promise(() => {}), serverTaskEventsPath: () => '' }))
vi.mock('utils/followLive', async (importActual) => ({ ...(await importActual<typeof import('utils/followLive')>()), followLive: vi.fn(() => new Promise(() => {})) }))
vi.mock('pages/apis/builtInPackages', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/builtInPackages')>()),
  pushBuiltInPackage: () => Promise.resolve({ package: { packageId: 'shop', version: '1.0.0', sha256: 'sha' }, deduplicated: false }),
  listBuiltInPackages: () => Promise.resolve({ feedId: 1, packages: [], totalCount: 0 }),
  getRecipeRecommendations: () => recommend(),
  deleteBuiltInPackageVersion: () => Promise.resolve(),
}))

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()
const work = (over: Partial<DatabaseWork> = {}): DatabaseWork => ({ id: 30, kind: 'backup', state: 'done', canBeRestored: true, sizeBytes: 2_097_152, createdDate: ago(3), endedDate: ago(3), ...over })
const database = (over: Partial<AppDatabase> = {}): AppDatabase => ({ id: 9, projectId: 7, appName: 'Shop', kind: 'postgresql', version: 17, environmentId: 5, environmentName: 'Production', machineId: 41, machineName: 'web-1', serverIsGone: false, volume: 'squid-shop-p7-e5-database-data', lastGoodBackup: ago(3), backupHour: 18, work: [work()], ...over })
const detail = (over: Partial<AppDetail> = {}): AppDetail => ({ projectId: 7, name: 'Shop', slug: 'shop', packageId: 'shop', kind: 'dockerfile', status: 'Online', version: '1.0.1', servers: [{ id: 41, name: 'web-1' }], canPublish: true, canUpload: true, environmentId: 5, lastTaskId: 200, versions: [{ releaseId: 2, deploymentId: 20, taskId: 200, version: '1.0.1', state: 'Success', at: ago(1), isOnline: true, canGoBackTo: false, packageSha256: 'sha-1' }, { releaseId: 1, deploymentId: 10, taskId: 100, version: '1.0.0', state: 'Success', at: ago(9), isOnline: false, canGoBackTo: true }], ...over })
const needs = { key: 'service', value: 'postgresql', source: { file: 'package.json', line: 3 } }
const recommendations = (findings: object[] = [], kind = 'dockerfile', variables: object[] = []) => ({ selection: { candidates: [{ kind, score: 80, reasons: [], passesVariables: true, ...(kind === 'build' ? { build: { kind: 'static', dockerfile: '', choices: [], publicValues: [] } } : {}) }] }, facts: { values: { 'dockerfile.expose.port': '3000' }, findings, variables } }) as unknown as RecipeRecommendations

const MAKE = 'Make a PostgreSQL database for this app'
const HAS = 'The app has a PostgreSQL database made by Squid'
const NEEDS = /seems to need a PostgreSQL database/

function show(pathname: string) {
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <Routes>
        <Route path="/:spaceId/apps" element={<Apps />} />
        <Route path="/:spaceId/apps/new" element={<NewApp />} />
        <Route path="/:spaceId/apps/publishing/:setupId" element={<PublishingPage />} />
        <Route path="/:spaceId/apps/:projectId" element={<AppPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const drop = (input: HTMLElement) => {
  Object.defineProperty(input, 'files', { value: [new File(['PK'], 'shop.zip')], configurable: true })
  fireEvent.change(input)
}

async function openSettings() {
  show('/Spaces-3/apps/7')
  fireEvent.click(await screen.findByText('Settings'))
}

async function review(...found: Parameters<typeof recommendations>) {
  recommend.mockResolvedValue(recommendations(...found))
  show('/Spaces-3/apps/new')
  drop(screen.getByTestId('app-file-input'))
  await screen.findByRole('radio', { name: /web-1/ })
  await waitFor(() => expect(api.listLeftDatabases).toHaveBeenCalled())
}

const published = async () => {
  await waitFor(() => expect(api.publishApp).toHaveBeenCalled())

  return api.publishApp.mock.calls[0][0]
}

beforeEach(() => {
  // A question asked with Modal.confirm is outside the page, and would still be open in the next test.
  document.body.innerHTML = ''
  vi.resetAllMocks()
  permissions = [...PUBLISH_PERMISSIONS, 'ProjectDelete', 'ProjectEdit']
  mine.mockRejectedValue(new ApiError('Not found', 404, 404))
  startSetup.mockRejectedValue(new ApiError('Not found', 404, 404))
  api.listApps.mockResolvedValue([])
  api.getApp.mockResolvedValue(detail())
  api.getAppSteps.mockResolvedValue(null)
  api.getAppVariables.mockResolvedValue({ canEdit: true, items: [] })
  api.listAppServers.mockResolvedValue([{ id: 41, name: 'web-1', available: true }])
  api.publishApp.mockResolvedValue({ projectId: 7, environmentId: 5, releaseId: 2, deploymentId: 20, taskId: 200 })
  api.listKeptFiles.mockResolvedValue(null)
  api.listLeftFiles.mockResolvedValue(null)
  api.listDatabases.mockResolvedValue([])
  api.listLeftDatabases.mockResolvedValue([])
  for (const act of [api.backUpDatabase, api.restoreDatabase, api.deleteDatabase, api.dropDatabase, api.forgetDatabase, api.deleteAppVersion]) act.mockResolvedValue({})
})

describe('what is said', () => {
  it.each([['', true], ['DATABASE_URL', true], ['ConnectionStrings__Default', true], ['1URL', false], ['A-B', false], ['A B', false]])('the variable %j: usable %s', (value, usable) => {
    expect(variableNameError(value) === null).toBe(usable)
  })

  it.each([['DATABASE_URL', true], ['DB_HOST', true], ['PGHOST', true], ['MY_POSTGRES_URL', true], ['ConnectionStrings__Main', true], ['API_URL', false], ['PAGE_SIZE', false], ['DBT', false]])('%s is about a database: %s', (name, is) => {
    expect(isAboutDatabase(name)).toBe(is)
  })

  it.each([[undefined, ''], [0, ''], [300, '1 KB'], [2_097_152, '2 MB'], [1_610_612_736, '1.5 GB']])('%s bytes are %j', (bytes, text) => {
    expect(sizeText(bytes)).toBe(text)
  })

  it('aProjectThatUsesPostgreSql_NeedsADatabase_AnotherServiceDoesNot', () => {
    expect(findingOf(recommendations([needs]))?.needsDatabase).toBe('package.json')
    expect(findingOf(recommendations([{ ...needs, value: 'redis' }]))?.needsDatabase).toBeUndefined()
  })
})

describe('publishing a new app', () => {
  it.each([[true, { database: 'postgresql' }], [false, { database: '' }]])('thatNeedsOne_AsksAtOnce_AndSendsTheAnswer: %s', async (wanted, sent) => {
    await review([needs])
    expect(await screen.findByText(NEEDS)).toBeInTheDocument()
    if (wanted) fireEvent.click(screen.getByLabelText(MAKE))
    press('Publish')

    const command = await published()
    expect(command).toMatchObject(sent)
    expect(command).not.toHaveProperty('databaseVariable')
  })

  it('thatDoesNotSeemToNeedOne_HasItAmongTheDetails_AndSendsNothingUnlessItIsWanted', async () => {
    await review()
    expect(screen.queryByLabelText(MAKE)).not.toBeInTheDocument()
    press('Show run details')
    expect(await screen.findByLabelText(MAKE)).not.toBeChecked()
    press('Publish')

    expect(await published()).not.toHaveProperty('database')
  })

  it('withAVariableOfItsOwn_SendsIt_AndNeverAWrongOne', async () => {
    await review([needs])
    fireEvent.click(await screen.findByLabelText(MAKE))
    type('Variable with its address', 'MY-DB')
    press('Publish')
    expect(await screen.findByText(/Use letters, digits and underscores/)).toBeInTheDocument()
    expect(startSetup).not.toHaveBeenCalled()

    type('Variable with its address', ' MY_DB ')
    press('Publish')
    expect(await published()).toMatchObject({ database: 'postgresql', databaseVariable: 'MY_DB' })
  })

  it('withADatabaseOfSquid_IsNotToldThatItsAddressIsMissing', async () => {
    await review([needs], 'dockerfile', [{ name: 'DATABASE_URL', needsPerson: true, kind: 'Text' }])
    expect(await screen.findByText(/DATABASE_URL has no value/)).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText(MAKE))

    expect(screen.queryByText(/DATABASE_URL has no value/)).not.toBeInTheDocument()
  })

  it.each([
    ['an older server', 'dockerfile', null],
    ['a website', 'static-site', []],
    ['a website Squid builds', 'build', []],
  ])('%s_IsNotAsked', async (_, kind, left) => {
    api.listLeftDatabases.mockResolvedValue(left)
    await review([needs], kind)
    press('Show run details')

    expect(screen.queryByLabelText(MAKE)).not.toBeInTheDocument()
    press('Publish')
    expect(await published()).not.toHaveProperty('database')
  })
})

describe('settings', () => {
  it.each([
    [undefined, MAKE, 'postgresql'],
    ['postgresql', HAS, ''],
  ])('from_%s_TheDatabaseIsTurnedAround', async (before, label, sent) => {
    api.getApp.mockResolvedValue(detail({ database: before }))
    await openSettings()
    const box = await screen.findByLabelText(label)
    expect(screen.getByRole('button', { name: 'Save and publish again' })).toBeDisabled()
    fireEvent.click(box)
    if (before) expect(screen.getByText(/Its data and backups stay on the server/)).toBeInTheDocument()
    press('Save and publish again')

    expect(await published()).toMatchObject({ database: sent })
  })

  it('anotherVariable_IsSent_AndAnotherChangeLeavesTheDatabaseOut', async () => {
    api.getApp.mockResolvedValue(detail({ database: 'postgresql', databaseVariable: 'DATABASE_URL' }))
    await openSettings()
    expect(await screen.findByLabelText('Variable with its address')).toHaveValue('DATABASE_URL')
    type('Page to check', '/health')
    press('Save and publish again')
    expect(await published()).not.toHaveProperty('database')

    api.publishApp.mockClear()
    fireEvent.click(await screen.findByText('Settings'))
    type('Variable with its address', 'PG_URL')
    press('Save and publish again')
    expect(await published()).toMatchObject({ database: 'postgresql', databaseVariable: 'PG_URL' })
  })

  it.each([['an older server', null, 'dockerfile'], ['a website', [], 'static-site']])('%s_HasNoDatabase', async (_, databases, kind) => {
    api.listDatabases.mockResolvedValue(databases)
    api.getApp.mockResolvedValue(detail({ kind }))
    await openSettings()
    await waitFor(() => expect(api.listDatabases).toHaveBeenCalledWith(7))

    expect(screen.queryByLabelText(MAKE)).not.toBeInTheDocument()
  })

  // Deployed as it was, a version from before could start without the database.
  it('goingBack_PublishesTheVersionAgain_AndSaysThatTheDataStays', async () => {
    startSetup.mockResolvedValue({ id: 13 })
    api.getApp.mockResolvedValue(detail({ database: 'postgresql' }))
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Go back to this' }))
    expect((await screen.findAllByText(/Its database does not go back either/)).length).toBeGreaterThan(0)
    fireEvent.click(await screen.findByRole('button', { name: 'Go back' }))

    await waitFor(() => expect(startSetup).toHaveBeenCalledWith(expect.objectContaining({ projectId: 7, version: '1.0.0' })))
    expect(startSetup.mock.calls[0][0]).not.toHaveProperty('database')
    expect(api.goBackTo).not.toHaveBeenCalled()
  })
})

describe('a new version', () => {
  const upload = async (over: Partial<AppDetail> = {}, findings: object[] = [needs]) => {
    api.getApp.mockResolvedValue(detail(over))
    recommend.mockResolvedValue(recommendations(findings))
    api.pushAppVersion.mockResolvedValue({ package: { packageId: 'shop', version: '1.0.2', sha256: 'sha' }, deduplicated: false })
    show('/Spaces-3/apps/7')
    await waitFor(() => expect(api.listDatabases).toHaveBeenCalled())
    fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
    drop(await screen.findByTestId('app-file-input'))
  }

  it.each([[true, 'Publish', 'postgresql'], [false, 'Publish without a database', '']])('thatNeedsOne_AsksOnce_BeforeItIsPublished: %s', async (wanted, button, sent) => {
    await upload()
    expect(await screen.findByText(NEEDS)).toBeInTheDocument()
    expect(startSetup).not.toHaveBeenCalled()
    if (wanted) fireEvent.click(screen.getByLabelText(MAKE))
    press(button)

    const command = await published()
    expect(command).toMatchObject({ database: sent, version: '1.0.2' })
    expect(command).not.toHaveProperty('keepFolder')
  })

  it('thatAlsoWritesFiles_AsksBothTogether', async () => {
    api.listKeptFiles.mockResolvedValue([])
    await upload({}, [needs, { key: 'files.written', value: '/data', source: { file: 'Dockerfile' } }])
    await screen.findByText(NEEDS)
    expect(screen.getByRole('button', { name: 'Publish without keeping files or a database' })).toBeInTheDocument()
    press('Keep /data')
    fireEvent.click(screen.getByLabelText(MAKE))
    press('Publish')

    expect(await published()).toMatchObject({ keepFolder: '/data', database: 'postgresql' })
  })

  it.each([
    ['a database already', { database: 'postgresql' }, [], []],
    ['an answer given before', { database: '' }, [], []],
    ['an address of its own', {}, [], [{ name: 'DATABASE_URL' }]],
    ['an older server', {}, null, []],
  ])('ofAnAppWith_%s_IsPublishedAtOnce', async (_, over, databases, items) => {
    api.listDatabases.mockResolvedValue(databases)
    api.getAppVariables.mockResolvedValue({ canEdit: true, items })
    await upload(over)

    expect(await published()).not.toHaveProperty('database')
  })

  it.each([['postgresql', 1], [undefined, 0]])('saysThatBothUseTheSameDatabase: %s', async (has, times) => {
    api.getApp.mockResolvedValue(detail({ database: has }))
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
    await screen.findByTestId('app-file-input')

    expect(screen.queryAllByText(/Both use the same database/)).toHaveLength(times)
  })
})

describe('the database', () => {
  const card = () => screen.findByRole('region', { name: 'Database' })
  const has = (...databases: AppDatabase[]) => api.listDatabases.mockResolvedValue(databases)

  it('saysWhenTheLastGoodBackupWas_AndThatTheyAreOnTheSameServer', async () => {
    has(database())
    await openSettings()

    expect(await card()).toHaveTextContent('Last good backup 3 hours ago')
    expect(await card()).toHaveTextContent('on the same server as the database')
    expect(await card()).toHaveTextContent('made by Squid, 2 MB')
  })

  it('withoutAGoodBackup_SaysSo_AndWhyOneFailed', async () => {
    has(database({ lastGoodBackup: null, work: [work({ state: 'failed', canBeRestored: false, message: 'The disk of the server has too little room.', askedBy: 'Ann' })] }))
    await openSettings()

    expect(await card()).toHaveTextContent('There is no good backup yet')
    expect(await card()).toHaveTextContent('asked for by Ann')
    expect(await card()).toHaveTextContent('too little room')
    expect(screen.queryByRole('button', { name: /^Restore/ })).not.toBeInTheDocument()
  })

  it('isBackedUp_AndWhileThatRunsNothingElseIsBegun', async () => {
    has(database())
    await openSettings()
    await card()
    has(database({ work: [work({ id: 31, state: 'working', canBeRestored: false, createdDate: ago(0) }), work()] }))
    press('Back up now')

    expect(await screen.findByText('Backing up')).toBeInTheDocument()
    expect(api.backUpDatabase).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }))
    for (const name of ['Back up now', /^Restore the backup/, /^Delete the database/]) expect(screen.getByRole('button', { name })).toBeDisabled()
  })

  it('isReadAgain_UntilWhatRunsIsDone', async () => {
    has(database({ work: [work({ state: 'working', canBeRestored: false })] }))
    await openSettings()
    await screen.findByText('Backing up')
    has(database())

    await waitFor(() => expect(screen.queryByText('Backing up')).not.toBeInTheDocument(), { timeout: 5_000 })
    const calls = api.listDatabases.mock.calls.length
    await act(() => new Promise((resolve) => { setTimeout(resolve, 3_300) }))
    expect(api.listDatabases).toHaveBeenCalledTimes(calls)
  }, 15_000)

  it('isRestored_AfterAYes_ThatSaysWhatIsLost', async () => {
    has(database())
    await openSettings()
    fireEvent.click(await screen.findByRole('button', { name: /^Restore the backup of/ }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Everything Shop wrote since then goes out of use')
    expect(api.restoreDatabase).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }))

    await waitFor(() => expect(api.restoreDatabase).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }), expect.objectContaining({ id: 30 })))
  })

  it('aRestore_CanBeUndone', async () => {
    has(database({ work: [work({ id: 40, kind: 'restore', fromId: 30, createdDate: ago(1) }), work()] }))
    await openSettings()
    fireEvent.click(await screen.findByRole('button', { name: /^Undo the restore/ }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Restore' }))

    await waitFor(() => expect(api.restoreDatabase).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 40 })))
  })

  it('isDeleted_OnlyWithTheNameTyped', async () => {
    has(database())
    await openSettings()
    fireEvent.click(await screen.findByRole('button', { name: /^Delete the database/ }))
    const dialog = await screen.findByRole('dialog')
    const button = within(dialog).getByRole('button', { name: 'Delete for good' })
    expect(dialog).toHaveTextContent('every backup of it')
    expect(button).toBeDisabled()
    type('Type Shop to confirm', 'shop')
    expect(button).toBeDisabled()
    type('Type Shop to confirm', 'Shop')
    fireEvent.click(button)

    await waitFor(() => expect(api.deleteDatabase).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }), 'Shop'))
    expect(api.dropDatabase).not.toHaveBeenCalled()
  })

  it('onAServerSquidNoLongerHas_IsTakenOffTheList', async () => {
    has(database({ machineId: 77, machineName: 'old-box', serverIsGone: true }))
    await openSettings()
    fireEvent.click(await screen.findByRole('button', { name: /^Delete the database/ }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Squid no longer has old-box')
    type('Type Shop to confirm', 'Shop')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take off the list' }))

    await waitFor(() => expect(api.dropDatabase).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }), 'Shop'))
    expect(api.deleteDatabase).not.toHaveBeenCalled()
  })

  it('aRefusal_IsSaidInTheDialog', async () => {
    api.deleteDatabase.mockRejectedValue(new ApiError('Squid cannot work on the database on web-1 now', 409))
    has(database())
    await openSettings()
    fireEvent.click(await screen.findByRole('button', { name: /^Delete the database/ }))
    type('Type Shop to confirm', 'Shop')
    press('Delete for good')

    expect(await screen.findByRole('alert')).toHaveTextContent('Squid cannot work on the database')
  })

  it.each([
    ['database_files_gone', 1],
    ['database_elsewhere', 1],
    ['database_not_ready', 0],
  ])('after_%s_TheAppCanGoOnWithoutItsData: %s', async (code, times) => {
    api.getApp.mockResolvedValue(detail({ status: 'NeedsAttention', problem: { code, version: '1.0.1' } }))
    has(database())
    await openSettings()
    await card()

    expect(screen.queryAllByRole('button', { name: 'Go on without its data' })).toHaveLength(times)
    if (times === 0) return

    press('Go on without its data')
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Go on without it' }))
    await waitFor(() => expect(api.forgetDatabase).toHaveBeenCalledWith(expect.objectContaining({ id: 9 })))
  })

  it.each([
    ['DeploymentCreate', ['Back up now']],
    ['ProjectEdit', ['Restore']],
    ['ProjectDelete', ['Delete']],
    ['ProjectView', []],
  ])('whoHasOnly_%s_IsOffered_%j', async (permission, offered) => {
    mine.mockResolvedValue({ permissions: [{ permission, allEnvironments: true, environmentIds: [] }] })
    has(database())
    await openSettings()
    const buttons = within(await card()).queryAllByRole('button').map((button) => button.textContent)

    expect(buttons).toEqual(offered)
  })

  it('ofDeletedApps_AreOnTheListOfApps_OnlyToBeDeleted', async () => {
    api.listLeftDatabases.mockResolvedValue([database({ appName: 'Old shop' })])
    show('/Spaces-3/apps')
    const left = await screen.findByRole('region', { name: 'Databases of deleted apps' })

    expect(left).toHaveTextContent('Old shop, PostgreSQL 17')
    expect(left).toHaveTextContent('Its app is deleted, so no more are made')
    expect(within(left).getAllByRole('button').map((button) => button.textContent)).toEqual(['Delete'])
  })

  it.each([[null], [[]]])('withNoneLeft_TheListSaysNothing: %j', async (left) => {
    api.listLeftDatabases.mockResolvedValue(left)
    show('/Spaces-3/apps')
    await waitFor(() => expect(api.listLeftDatabases).toHaveBeenCalled())

    expect(screen.queryByRole('region', { name: 'Databases of deleted apps' })).not.toBeInTheDocument()
  })
})
