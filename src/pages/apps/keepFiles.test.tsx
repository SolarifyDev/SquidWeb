import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import type { AppDetail, KeptFiles, PublishAppCommand } from 'pages/apis/apps'
import type { RecipeRecommendations } from 'pages/apis/builtInPackages'
import { describeProblem, findingOf, folderError, PUBLISH_PERMISSIONS } from './appsModel'
import { fieldsToChange } from './help'
import Apps from './index'
import AppPage from './detail'
import NewApp from './new'
import PublishingPage from './publishing'

let permissions: string[] = []
const api = vi.hoisted(() => ({ listApps: vi.fn(), getApp: vi.fn(), listAppServers: vi.fn(), publishApp: vi.fn(), goBackTo: vi.fn(), pushAppVersion: vi.fn(), deleteAppVersion: vi.fn(), getAppSteps: vi.fn(), listKeptFiles: vi.fn(), listLeftFiles: vi.fn(), listDatabases: () => Promise.resolve(null), listLeftDatabases: () => Promise.resolve(null), getKeptFilesState: vi.fn(), deleteKeptFiles: vi.fn(), dropKeptFiles: vi.fn(), forgetKeptFiles: vi.fn() }))
const recommend = vi.fn()
const mine = vi.fn()
const getSetup = vi.fn()
const startSetup = vi.fn()

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ loaded: true, permissions, hasPermission: (p: string) => permissions.includes(p) }) }))
vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { id: 3, slug: 'Spaces-3', name: 'Default' } }) }))
vi.mock('pages/apis/apps', () => api)
vi.mock('pages/apis/appSetups', () => ({ startAppSetup: (...args: unknown[]) => startSetup(...args), getAppSetup: () => getSetup(), listOpenAppSetups: () => Promise.resolve([]), cancelAppSetup: vi.fn(), appSetupEventsPath: () => '' }))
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

const kept = (over: Partial<KeptFiles> = {}): KeptFiles => ({ id: 9, projectId: 7, appName: 'Shop', machineId: 41, environmentId: 5, environmentName: 'Production', folder: '/app/data', volume: 'squid-shop-files-1', createdDate: new Date().toISOString(), ...over })
const detail = (over: Partial<AppDetail> = {}): AppDetail => ({ projectId: 7, name: 'Shop', slug: 'shop', packageId: 'shop', kind: 'dockerfile', status: 'Online', version: '1.0.1', servers: [{ id: 41, name: 'web-1' }], canPublish: true, canUpload: true, environmentId: 5, lastTaskId: 200, versions: [{ releaseId: 2, deploymentId: 20, taskId: 200, version: '1.0.1', state: 'Success', at: new Date().toISOString(), isOnline: true, canGoBackTo: false, packageSha256: 'sha-1' }, { releaseId: 1, deploymentId: 10, taskId: 100, version: '1.0.0', state: 'Success', at: new Date().toISOString(), isOnline: false, canGoBackTo: true }], ...over })
const recommendations = (findings: object[] = [], kind = 'dockerfile') => ({ selection: { candidates: [{ kind, score: 80, reasons: [], passesVariables: true, ...(kind === 'build' ? { build: { kind: 'static', dockerfile: '', choices: [], publicValues: [] } } : {}) }] }, facts: { values: { 'dockerfile.expose.port': '3000' }, findings } }) as unknown as RecipeRecommendations
const writes = (value: string | null, file = 'Dockerfile') => ({ key: 'files.written', value, source: { file, line: 3 } })

function show(pathname: string, state?: object) {
  render(
    <MemoryRouter initialEntries={[{ pathname, state }]}>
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

async function openSettings() {
  show('/Spaces-3/apps/7')
  fireEvent.click(await screen.findByText('Settings'))
}

async function review(findings: object[] = [], kind?: string, parts?: object[]) {
  const found = recommendations(findings, kind)
  recommend.mockResolvedValue({ ...found, facts: { ...found.facts, parts } })
  show('/Spaces-3/apps/new')
  const input = screen.getByTestId('app-file-input')
  Object.defineProperty(input, 'files', { value: [new File(['PK'], 'shop.zip')], configurable: true })
  fireEvent.change(input)
  await screen.findByRole('radio', { name: /web-1/ })
}

beforeEach(() => {
  // A question asked with Modal.confirm is outside the page, and would still be open in the next test.
  document.body.innerHTML = ''
  vi.resetAllMocks()
  permissions = [...PUBLISH_PERMISSIONS, 'ProjectDelete']
  mine.mockRejectedValue(new ApiError('Not found', 404, 404))
  startSetup.mockRejectedValue(new ApiError('Not found', 404, 404))
  api.listApps.mockResolvedValue([])
  api.getApp.mockResolvedValue(detail())
  api.getAppSteps.mockResolvedValue(null)
  api.listAppServers.mockResolvedValue([{ id: 41, name: 'web-1', available: true }])
  api.publishApp.mockResolvedValue({ projectId: 7, environmentId: 5, releaseId: 2, deploymentId: 20, taskId: 200 })
  api.listKeptFiles.mockResolvedValue([])
  api.listLeftFiles.mockResolvedValue([])
  api.getKeptFilesState.mockResolvedValue({ exists: true, size: '12.3MB', usedBy: [] })
  api.deleteKeptFiles.mockResolvedValue({})
  api.dropKeptFiles.mockResolvedValue({})
  api.deleteAppVersion.mockResolvedValue({ deleted: true })
  api.forgetKeptFiles.mockResolvedValue({})
})

describe('the folder', () => {
  it.each([
    ['', true], ['/data', true], ['/app/data_1.x-y', true], ['data', false], ['/', false], ['/app/', false], ['/app/../etc', false], ['/app/./x', false], ['/a:b', false], ['/a,b', false], ['/a b', false], ['/a//b', false],
  ])('%s: usable %s', (value, usable) => {
    expect(folderError(value) === null).toBe(usable)
  })

  it('whatAProjectWrites_NamesOnlyFullPaths_Once', () => {
    expect(findingOf(recommendations([writes('/data/'), writes('/data'), writes('storage', 'composer.json'), writes(null)]))?.writesFiles).toEqual({ file: 'Dockerfile', folders: ['/data'] })
    expect(findingOf(recommendations([{ key: 'other' }]))?.writesFiles).toBeUndefined()
  })

  it.each(['not_writable', 'holds_program', 'volume_inside'])('%s_HasItsOwnWords', (detailCode) => {
    expect(describeProblem({ code: 'keep_folder_unusable', detail: detailCode }).help).not.toBe(describeProblem({ code: 'keep_folder_unusable', detail: 'newer' }).help)
  })

  it.each([
    [{ spaceId: 3, name: 'Shop' }, ['keepFolder']],
    [{ spaceId: 3, projectId: 7, keepFolder: '/data' }, ['keepFolder']],
    [{ spaceId: 3, projectId: 7 }, []],
  ])('isAskedForAgain_UnlessThePublishDidNotNameTheOneTheAppHas: %#', (command, fields) => {
    expect(fieldsToChange({ actions: ['change_field'], fields: ['keepFolder'], who: 'publisher' }, command as PublishAppCommand)).toEqual(fields)
  })
})

describe('publishing a new app', () => {
  it('thatWritesFiles_SaysTheyAreLost_AndTakesTheFolderItNames', async () => {
    await review([writes('/data')])

    expect(await screen.findByText(/they are lost with every new version/)).toBeInTheDocument()
    press('Keep /data')
    expect(screen.queryByText(/they are lost with every new version/)).not.toBeInTheDocument()
    press('Publish')

    await waitFor(() => expect(api.publishApp).toHaveBeenCalledWith(expect.objectContaining({ keepFolder: '/data' })))
  })

  it.each([
    ['asked about it', [writes('/data')], ''],
    ['not asked', [], undefined],
  ])('withoutAFolder_%s_SendsThatAsTheAnswer_OrNothing', async (_, findings, sent) => {
    await review(findings)
    await waitFor(() => expect(api.listLeftFiles).toHaveBeenCalled())
    if (findings.length > 0) await screen.findByLabelText('Folder to keep')
    press('Publish')

    await waitFor(() => expect(api.publishApp).toHaveBeenCalled())
    expect(api.publishApp.mock.calls[0][0].keepFolder).toBe(sent)
  })

  it('thatDoesNotSeemToWrite_HasTheFolderAmongTheDetails_AndAWrongOneIsNotSent', async () => {
    await review()
    await waitFor(() => expect(api.listLeftFiles).toHaveBeenCalled())
    expect(screen.queryByLabelText('Folder to keep')).not.toBeInTheDocument()
    press('Show run details')
    type('Folder to keep', 'data')
    press('Hide run details')
    press('Publish')

    expect(await screen.findByText(/Give the full path/)).toBeInTheDocument()
    expect(startSetup).not.toHaveBeenCalled()
  })

  it.each([
    ['an older server', 'dockerfile', null],
    ['a website', 'static-site', []],
    ['a website Squid builds', 'build', []],
    ['an app of several parts', 'dockerfile', [], [{ name: 'web' }, { name: 'worker' }]],
  ])('%s_IsNotAskedForAFolder', async (_, kind, left, parts?: object[]) => {
    api.listLeftFiles.mockResolvedValue(left)
    await review([writes('/data')], kind, parts)
    press('Show run details')

    expect(screen.queryByLabelText('Folder to keep')).not.toBeInTheDocument()
  })
})

describe('settings', () => {
  it.each([
    [undefined, '/data', '/data'],
    ['/data', '', ''],
    ['/data', '/other', '/other'],
  ])('theFolder_%s_BecomesTheNewOne_%s', async (before, typed, sent) => {
    api.getApp.mockResolvedValue(detail({ keepFolder: before }))
    await openSettings()
    await screen.findByLabelText('Folder to keep')
    expect(screen.getByRole('button', { name: 'Save and publish again' })).toBeDisabled()
    type('Folder to keep', typed)

    if (before) expect(screen.getByText(/The files of \/data stay on the server/)).toBeInTheDocument()
    press('Save and publish again')

    await waitFor(() => expect(api.publishApp).toHaveBeenCalledWith(expect.objectContaining({ keepFolder: sent })))
  })

  it('anotherChange_LeavesTheFolderOut', async () => {
    api.getApp.mockResolvedValue(detail({ keepFolder: '/data' }))
    await openSettings()
    await screen.findByLabelText('Folder to keep')
    type('Page to check', '/health')
    press('Save and publish again')

    await waitFor(() => expect(api.publishApp).toHaveBeenCalled())
    expect(api.publishApp.mock.calls[0][0]).not.toHaveProperty('keepFolder')
  })

  it('aWrongFolder_IsNotSent', async () => {
    await openSettings()
    await screen.findByLabelText('Folder to keep')
    type('Folder to keep', '../etc')
    press('Save and publish again')

    expect(screen.getByRole('alert')).toHaveTextContent('Give the full path')
    expect(startSetup).not.toHaveBeenCalled()
  })

  it.each([
    ['an older server', null, 'dockerfile'],
    ['a website', [], 'static-site'],
  ])('%s_HasNoFolder', async (_, files, kind) => {
    api.listKeptFiles.mockResolvedValue(files)
    api.getApp.mockResolvedValue(detail({ kind }))
    await openSettings()
    await waitFor(() => expect(api.listKeptFiles).toHaveBeenCalledWith(7))

    expect(screen.getByLabelText('Page to check')).toBeInTheDocument()
    expect(screen.queryByLabelText('Folder to keep')).not.toBeInTheDocument()
  })

  it('goingBack_SaysThatTheFilesStay', async () => {
    api.getApp.mockResolvedValue(detail({ keepFolder: '/data' }))
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Go back to this' }))

    expect((await screen.findAllByText(/The files in \/data do not go back/)).length).toBeGreaterThan(0)
  })
})

describe('going back', () => {
  const goBack = async (folder?: string) => {
    api.getApp.mockResolvedValue(detail({ keepFolder: folder }))
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Go back to this' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Go back' }))
  }

  // Deployed as it was, it could start without the files.
  it('ofAnAppThatKeepsAFolder_PublishesTheVersionAgain', async () => {
    startSetup.mockResolvedValue({ id: 13 })
    getSetup.mockReturnValue(new Promise(() => {}))
    await goBack('/data')

    await waitFor(() => expect(startSetup).toHaveBeenCalledWith(expect.objectContaining({ projectId: 7, packageId: 'shop', version: '1.0.0' })))
    expect(startSetup.mock.calls[0][0]).not.toHaveProperty('keepFolder')
    expect(api.goBackTo).not.toHaveBeenCalled()
  })

  it.each([[undefined], ['']])('ofAnother_DeploysItAsItWas: %j', async (folder) => {
    api.goBackTo.mockResolvedValue({})
    await goBack(folder)

    await waitFor(() => expect(api.goBackTo).toHaveBeenCalled())
    expect(startSetup).not.toHaveBeenCalled()
  })

  it('thatIsRefusedWithAQuestion_AsksIt_AndPublishesWithTheAnswer', async () => {
    startSetup.mockRejectedValueOnce(new ApiError('refused', 409, 200, { code: 409, fieldErrors: [{ field: 'withoutPackageScripts', message: 'deploy.sh' }] })).mockResolvedValue({ id: 13 })
    getSetup.mockReturnValue(new Promise(() => {}))
    await goBack('/data')
    fireEvent.click(await screen.findByRole('button', { name: /without/i }))

    await waitFor(() => expect(startSetup).toHaveBeenLastCalledWith(expect.objectContaining({ version: '1.0.0', withoutPackageScripts: true })))
  })

  it('ofAnAppThatKeepsAFolder_NeedsTheRightToPublish', async () => {
    mine.mockResolvedValue({ permissions: [{ permission: 'DeploymentCreate', allEnvironments: true, environmentIds: [] }] })
    api.getApp.mockResolvedValue(detail({ keepFolder: '/data' }))
    show('/Spaces-3/apps/7')
    await screen.findByText('Version 1.0.0')

    expect(screen.queryByRole('button', { name: 'Go back to this' })).not.toBeInTheDocument()
  })
})

describe('a new version that writes files', () => {
  const upload = async (over: Partial<AppDetail> = {}) => {
    api.getApp.mockResolvedValue(detail(over))
    recommend.mockResolvedValue(recommendations([writes('/data')]))
    api.pushAppVersion.mockResolvedValue({ package: { packageId: 'shop', version: '1.0.0', sha256: 'sha' }, deduplicated: false })
    show('/Spaces-3/apps/7')
    await waitFor(() => expect(api.listKeptFiles).toHaveBeenCalled())
    fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
    const input = await screen.findByTestId('app-file-input')
    Object.defineProperty(input, 'files', { value: [new File(['PK'], 'shop.zip')], configurable: true })
    fireEvent.change(input)
  }

  it.each([
    ['Keep /data', 'Publish', '/data'],
    [null, 'Publish without keeping files', ''],
  ])('asksOnce_BeforeItIsPublished: %s', async (keep, publish, sent) => {
    await upload()
    expect(await screen.findByText(/they are lost with every new version/)).toBeInTheDocument()
    expect(startSetup).not.toHaveBeenCalled()
    if (keep) press(keep)
    press(publish)

    await waitFor(() => expect(api.publishApp).toHaveBeenCalledWith(expect.objectContaining({ keepFolder: sent, version: '1.0.0' })))
  })

  it('closedWithoutAnAnswer_IsRemovedAgain', async () => {
    await upload()
    await screen.findByText(/they are lost with every new version/)
    press('Close')

    await waitFor(() => expect(api.deleteAppVersion).toHaveBeenCalledWith(7, '1.0.0'))
    expect(startSetup).not.toHaveBeenCalled()
  })

  it('aWrongFolder_IsNotSent', async () => {
    await upload()
    await screen.findByText(/they are lost with every new version/)
    type('Folder to keep', 'data')
    press('Publish')

    expect(await screen.findByText(/Give the full path/)).toBeInTheDocument()
    expect(startSetup).not.toHaveBeenCalled()
  })

  it.each([
    ['a folder it keeps', { keepFolder: '/data' }, []],
    ['an answer given before', { keepFolder: '' }, []],
    ['an older server', {}, null],
  ])('with_%s_IsPublishedAtOnce', async (_, over, left) => {
    api.listKeptFiles.mockResolvedValue(left)
    await upload(over)

    await waitFor(() => expect(api.publishApp).toHaveBeenCalled())
    expect(api.publishApp.mock.calls[0][0]).not.toHaveProperty('keepFolder')
  })
})

describe('a publish refused for its folder', () => {
  it.each([['/data', '/data'], ['', '']])('isSentAgain_WithTheOneTyped: "%s"', async (typed, sent) => {
    const command: PublishAppCommand = { spaceId: 3, name: 'Shop', machineId: 41, packageId: 'shop', version: '1.0.0', keepFolder: '/app' }
    startSetup.mockResolvedValue({ id: 13 })
    getSetup.mockResolvedValue({ id: 12, projectId: null, name: 'Shop', packageId: 'shop', version: '1.0.0', status: 'Failed', resultCode: 'refused', resultDetail: 'the reason', help: { actions: ['change_field'], fields: ['keepFolder'], who: 'publisher' }, items: [{ code: 'prepare', state: 'Failed', actions: [] }] })
    show('/Spaces-3/apps/publishing/12', { command })
    expect(await screen.findByLabelText('Folder to keep')).toHaveValue('/app')
    type('Folder to keep', typed)
    press('Publish again')

    await waitFor(() => expect(startSetup).toHaveBeenCalledWith({ ...command, keepFolder: sent }))
  })
})

describe('kept files', () => {
  beforeEach(() => api.listKeptFiles.mockResolvedValue([kept()]))

  const openDelete = async () => {
    await openSettings()
    fireEvent.click(await screen.findByRole('button', { name: /^Delete the files/ }))

    return screen.findByRole('dialog')
  }

  it('areDeleted_OnlyWithTheNameTyped', async () => {
    const dialog = await openDelete()
    expect(await within(dialog).findByText(/12.3MB on web-1/)).toBeInTheDocument()
    const button = within(dialog).getByRole('button', { name: 'Delete for good' })

    expect(button).toBeDisabled()
    type('Type Shop to confirm', 'shop')
    expect(button).toBeDisabled()
    type('Type Shop to confirm', 'Shop')
    fireEvent.click(button)

    await waitFor(() => expect(api.deleteKeptFiles).toHaveBeenCalledWith(kept({ createdDate: expect.any(String) }), 'Shop'))
    await waitFor(() => expect(api.listKeptFiles).toHaveBeenCalledTimes(2))
  })

  it('inUse_CannotBeDeleted', async () => {
    api.getKeptFilesState.mockResolvedValue({ exists: true, size: '1MB', usedBy: ['squid-shop'] })
    const dialog = await openDelete()

    expect(await within(dialog).findByText(/in use by squid-shop/)).toBeInTheDocument()
    expect(within(dialog).queryByLabelText(/to confirm/)).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Delete for good' })).toBeDisabled()
  })

  it('ofAServerThatDoesNotAnswer_CannotBeDeleted', async () => {
    api.getKeptFilesState.mockRejectedValue(new ApiError('web-1 did not answer', 409))
    const dialog = await openDelete()

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('web-1 did not answer')
    expect(within(dialog).getByRole('button', { name: 'Delete for good' })).toBeDisabled()
  })

  it('ofAServerSquidNoLongerHas_AreTakenOffTheList_WithItsName', async () => {
    api.listKeptFiles.mockResolvedValue([kept({ machineId: 77, machineName: 'old-box' })])
    api.getKeptFilesState.mockRejectedValue(new ApiError('Not found', 404, 404))
    const dialog = await openDelete()

    expect(await within(dialog).findByText(/no longer has old-box/)).toHaveTextContent('squid-shop-files-1')
    type('Type Shop to confirm', 'Shop')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take off the list' }))

    await waitFor(() => expect(api.dropKeptFiles).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }), 'Shop'))
    expect(api.deleteKeptFiles).not.toHaveBeenCalled()
  })

  it('aRefusal_IsSaid_AndTheListStays', async () => {
    api.deleteKeptFiles.mockRejectedValue(new ApiError('The files were not deleted: in use', 409))
    const dialog = await openDelete()
    await within(dialog).findByLabelText(/to confirm/)
    type('Type Shop to confirm', 'Shop')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete for good' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('The files were not deleted')
    expect(api.listKeptFiles).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['kept_files_gone', true],
    ['no_answer', false],
  ])('after_%s_CanBeSaidToBeLost: %s', async (code, offered) => {
    api.getApp.mockResolvedValue(detail({ status: 'NeedsAttention', problem: { code, version: '1.0.1' } }))
    await openSettings()
    await screen.findByText('/app/data')

    expect(screen.queryAllByRole('button', { name: 'They are lost' })).toHaveLength(offered ? 1 : 0)
    if (!offered) return

    press('They are lost')
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'They are lost' }))
    await waitFor(() => expect(api.forgetKeptFiles).toHaveBeenCalledWith(expect.objectContaining({ id: 9 })))
  })

  it.each([
    ['anywhere, says an older server', () => { permissions = [...PUBLISH_PERMISSIONS] }],
    ['here', () => mine.mockResolvedValue({ permissions: PUBLISH_PERMISSIONS.map((permission) => ({ permission, allEnvironments: true, environmentIds: [] })) })],
  ])('whoMayNotDeleteProjects_SeesThem_WithoutTheButton: %s', async (_, given) => {
    given()
    await openSettings()

    expect(await screen.findByText('/app/data')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Delete/ })).not.toBeInTheDocument()
  })

  it('ofDeletedApps_AreOnTheListOfApps_WithTheirServer', async () => {
    api.listLeftFiles.mockResolvedValue([kept({ appName: 'Old shop' })])
    show('/Spaces-3/apps')

    const card = await screen.findByRole('region', { name: 'Files of deleted apps' })
    expect(card).toHaveTextContent('Old shop, /app/data')
    expect(card).toHaveTextContent('On web-1, Production')
  })

  it.each([[null], [[]]])('withNoneLeft_TheListSaysNothing: %j', async (left) => {
    api.listLeftFiles.mockResolvedValue(left)
    show('/Spaces-3/apps')
    await waitFor(() => expect(api.listLeftFiles).toHaveBeenCalled())

    expect(screen.queryByRole('region', { name: 'Files of deleted apps' })).not.toBeInTheDocument()
  })
})
