import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import type { AppDetail, PublishAppCommand } from 'pages/apis/apps'
import type { BuildDescription, RecipeRecommendations } from 'pages/apis/builtInPackages'
import { findingOf, packageProblemOf } from './appsModel'
import AppPage from './detail'
import NewApp from './new'
import PublishingPage from './publishing'
import { publicNamesRefusedBy } from './setups'
import { withoutValues } from './variables'

const startSetup = vi.fn()
const getSetup = vi.fn()
const getApp = vi.fn()
const upload = vi.fn()
const discard = vi.fn()
const recommend = vi.fn()
const versions = vi.fn()

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ loaded: true, permissions: [], hasPermission: () => true }) }))
vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { id: 3, slug: 'Spaces-3', name: 'Default' } }) }))
vi.mock('pages/apis/apps', () => ({
  listAppServers: () => Promise.resolve([{ id: 41, name: 'web', available: true }]),
  publishApp: vi.fn(),
  getApp: () => getApp(),
  getAppSteps: () => Promise.reject(new ApiError('Not found', 404, 404)),
  getAppVariables: () => Promise.reject(new ApiError('Not found', 404, 404)),
}))
vi.mock('pages/apis/appSetups', () => ({ startAppSetup: (...args: unknown[]) => startSetup(...args), getAppSetup: (...args: unknown[]) => getSetup(...args), listOpenAppSetups: () => Promise.resolve([]), appSetupEventsPath: (id: number) => `/${id}` }))
vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: () => Promise.reject(new ApiError('Not found', 404, 404)) }))
vi.mock('pages/apis/builtInPackages', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/builtInPackages')>()),
  getPackageAdvice: () => Promise.reject(new ApiError('Not found', 404, 404)),
  getRecipeRecommendations: (...args: unknown[]) => recommend(...args),
  listBuiltInPackageVersions: (...args: unknown[]) => versions(...args),
}))
vi.mock('./uploadProject', () => ({ projectNameOf: () => 'shop', uploadProject: () => upload(), discardProject: (...args: unknown[]) => discard(...args) }))
vi.mock('utils/followLive', async (importActual) => ({ ...(await importActual<typeof import('utils/followLive')>()), followLive: () => new Promise(() => {}) }))

const KEY = { name: 'VITE_API_KEY', file: '.env.production', looksPrivate: true, confirmed: false }
const TOKEN = { name: 'VITE_TOKEN', file: '.env', looksPrivate: true, confirmed: false }
const TITLE = { name: 'VITE_TITLE', file: '.env', looksPrivate: false, confirmed: false }

const built = (over: Partial<BuildDescription> = {}): BuildDescription => ({
  kind: 'node',
  dockerfile: 'FROM node:22\nCOPY . .',
  choices: [{ name: 'node', value: '22', asked: '>=18 <19', source: { file: 'package.json', line: 7 } }, { name: 'package-manager', value: 'npm', source: { file: 'package-lock.json', line: null } }, { name: 'start', value: 'npm start', source: null }],
  publicValues: [],
  ...over,
})
const found = (build: BuildDescription | null, facts: object = {}, over: object = {}) => ({ inspected: true, selection: { validKinds: [], candidates: [{ kind: 'build', score: 60, reasons: [], passesVariables: true, build, ...over }] }, facts: { values: {}, ...facts } }) as RecipeRecommendations
const project = (recommendations: RecipeRecommendations) => ({ packageId: 'shop', version: '1.0.1', sha256: 'sha', isNew: true, recommendations })
const refusedFor = (...names: (typeof KEY)[]) => new ApiError('They look private. This Squid has no encryption key.', 409, 200, { code: 409, errorKind: 'public_values_not_confirmed', fieldErrors: names.map(({ name, file }) => ({ field: `confirmedPublicNames.${name}`, message: `${name} in ${file} looks private` })) })
const refusedForScripts = () => new ApiError('refused', 409, 200, { code: 409, fieldErrors: [{ field: 'withoutPackageScripts', message: 'PreDeploy.sh' }] })
const setup = (over: object = {}) => ({ id: 12, projectId: null, name: 'Shop', packageId: 'web-shop', version: '1.0.4', status: 'Running', items: [], ...over })
const app: AppDetail = { projectId: 7, name: 'Shop', slug: 'shop', packageId: 'shop', kind: 'build', status: 'Online', version: '1.0.1', servers: [{ id: 41, name: 'web' }], canPublish: true, healthPath: '/', versions: [{ releaseId: 2, deploymentId: 20, taskId: 200, version: '1.0.1', packageSha256: 'sha-online', state: 'Success', isOnline: true, canGoBackTo: false }] } as unknown as AppDetail

beforeEach(() => {
  for (const mock of [startSetup, getSetup, getApp, upload, discard, recommend, versions]) mock.mockReset()
  startSetup.mockResolvedValue(setup())
  getSetup.mockResolvedValue(setup())
  getApp.mockResolvedValue(app)
  recommend.mockResolvedValue(found(built({ publicValues: [KEY, TITLE] })))
  versions.mockResolvedValue([{ version: '1.0.3', sha256: 'other' }, { version: '1.0.4', sha256: 'sha-fetched' }])
})

afterEach(cleanup)

const show = (pathname: string, state?: object) => render(
  <MemoryRouter initialEntries={[{ pathname, state }]}>
    <Routes><Route path="/:spaceId/apps/new" element={<NewApp />} /><Route path="/:spaceId/apps/publishing/:setupId" element={<PublishingPage />} /><Route path="/:spaceId/apps/:projectId" element={<AppPage />} /><Route path="*" element={<p>Elsewhere</p>} /></Routes>
  </MemoryRouter>,
)
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const tick = (name: string | RegExp) => fireEvent.click(screen.getByRole('checkbox', { name }))
const sent = async (times = 1) => {
  await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(times))

  return startSetup.mock.lastCall![0] as PublishAppCommand
}
const settle = () => act(async () => {})

async function review(recommendations: RecipeRecommendations) {
  upload.mockResolvedValue(project(recommendations))
  show('/Spaces-3/apps/new', { content: { kind: 'archive', file: new File(['x'], 'shop.zip') } })
  await screen.findByText('Check and publish')
  await screen.findByRole('radio', { name: /web/ })
}

describe('what was found', () => {
  it.each([
    ['node', 'A Node app without a Dockerfile'],
    ['static', 'A website that has to be built'],
    ['something-new', 'A project without a Dockerfile'],
  ])('aProjectSquidBuilds_IsTakenAndSaysSo: %s', (kind, title) => {
    expect(findingOf(found(built({ kind })))).toMatchObject({ kind: 'build', title, detail: 'Squid builds it, your project needs no Dockerfile', needsPort: false })
  })

  it.each([['node', []], ['static', null]])('onlyWhatRuns_TakesVariables: %s', (kind, variables) => {
    expect(findingOf(found(built({ kind })))?.variables).toEqual(variables)
  })

  it('aDockerfileThatIsNotUsed_IsSaid', () => {
    expect(findingOf(found(built({ leavesOwnDockerfile: true })))?.detail).toBe('Squid builds it. The Dockerfile in your project is not used.')
  })

  it.each([
    ["The input 'package' is missing or invalid: the project has several apps", 'The project has several apps.'],
    ["The input 'package' is missing or invalid: package.json has no 'build' script", "package.json has no 'build' script."],
    ['Upload the same files again.', 'Upload the same files again.'],
  ])('aProjectSquidCannotBuild_IsRefusedWithTheReasonAlone: %s', (problem, said) => {
    const recommendations = found(null, {}, { problem })

    expect(findingOf(recommendations)).toBeNull()
    expect(packageProblemOf(recommendations)).toBe(said)
  })
})

describe('a new app that Squid builds', () => {
  it('isPublishedWithoutAPort_AndNothingIsAsked', async () => {
    await review(found(built({ publicValues: [TITLE] })))
    expect(screen.getByText('Your server builds the app')).toBeInTheDocument()
    expect(screen.queryByText('Public values')).toBeNull()

    press('Show run details')
    expect(screen.queryByLabelText('Port')).toBeNull()
    press('Publish')

    expect(await sent()).toEqual({ spaceId: 3, name: 'shop', machineId: 41, packageId: 'shop', version: '1.0.1', packageSha256: 'sha' })
  })

  it('showsHowItIsBuilt_WithTheRunDetails', async () => {
    await review(found(built({ publicValues: [TITLE] })))
    expect(screen.queryByText('How it is built')).toBeNull()
    press('Show run details')

    const field = screen.getByText('How it is built').closest<HTMLElement>('.apps-field')!
    const lines = within(field).getAllByRole('listitem').map((line) => line.textContent)
    expect(lines).toEqual([
      'Node 22 (package.json, line 7). Your project asks for >=18 <19, which Squid does not have.',
      'Packages are installed with npm (package-lock.json)',
      'It is started with npm start (chosen by Squid)',
    ])
    expect(within(field).getByLabelText('The Dockerfile Squid writes').textContent).toBe('FROM node:22\nCOPY . .')
    expect(field).toHaveTextContent('Everybody who opens your app can read VITE_TITLE (.env): the build puts it into its files.')
  })

  it('anIgnoreFileThatIsNotUsed_IsAlwaysInSight', async () => {
    await review(found(built(), { findings: [{ key: 'build.ignore-file-not-used' }] }))

    expect(screen.getByText("Squid does not use this project's .dockerignore, so take keys and other private files out of the project before you publish it.")).toBeInTheDocument()
    expect(screen.queryByText('How it is built')).toBeNull()
  })

  it('theIgnoreFile_IsOnlyMentionedWhereThereIsOne', async () => {
    await review(found(built()))
    press('Show run details')

    expect(screen.queryByText(/\.dockerignore/)).toBeNull()
  })

  it('valuesThatLookPrivate_AreEachConfirmedByThePerson_BeforeAnythingIsSent', async () => {
    await review(found(built({ publicValues: [KEY, TOKEN, TITLE, { ...KEY, name: 'VITE_OLD', confirmed: true }] })))
    expect(screen.getAllByRole('checkbox').map((box) => (box as HTMLInputElement).checked)).toEqual([false, false])
    expect(screen.getByRole('checkbox', { name: 'Everybody may read VITE_API_KEY (.env.production)' })).toBeInTheDocument()

    tick(/VITE_API_KEY/)
    press('Publish')
    expect(await screen.findByRole('alert')).toHaveTextContent('Say for each of them')
    expect(startSetup).not.toHaveBeenCalled()

    tick(/VITE_TOKEN/)
    press('Publish')
    expect(await sent()).toMatchObject({ confirmedPublicNames: ['VITE_API_KEY', 'VITE_TOKEN'], packageSha256: 'sha' })
  })

  it('aNameInTwoFiles_IsAskedOnce', async () => {
    await review(found(built({ publicValues: [KEY, { ...KEY, file: '.env' }] })))

    expect(screen.getByRole('checkbox', { name: 'Everybody may read VITE_API_KEY (.env.production and .env)' })).toBeInTheDocument()
  })

  it('aConfirmationTakenBack_IsNotSent', async () => {
    await review(found(built({ publicValues: [KEY] })))
    tick(/VITE_API_KEY/)
    tick(/VITE_API_KEY/)
    press('Publish')
    await settle()

    expect(startSetup).not.toHaveBeenCalled()
  })

  it('aNameOnlyTheServerKnowsOf_IsAskedAfterTheRefusal_AndWhatWasSaidStays', async () => {
    await review(found(built({ publicValues: [KEY] })))
    startSetup.mockRejectedValueOnce(refusedFor(TOKEN))
    tick(/VITE_API_KEY/)
    press('Publish')
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Everybody may read VITE_TOKEN (.env)' }))
    expect(screen.getByRole('checkbox', { name: /VITE_API_KEY/ })).toBeChecked()
    press('Publish')

    expect((await sent(2)).confirmedPublicNames).toEqual(['VITE_API_KEY', 'VITE_TOKEN'])
  })

  it('whenConfirmingDidNotHelp_TheServerSaysWhy_InsteadOfAskingForever', async () => {
    await review(found(built({ publicValues: [KEY] })))
    startSetup.mockRejectedValueOnce(refusedFor(KEY))
    tick(/VITE_API_KEY/)
    press('Publish')

    expect(await screen.findByText(/has no encryption key/)).toBeInTheDocument()
  })
})

describe('the names of a refusal', () => {
  it('areRead_WithTheirFileWhenItIsSaid', () => {
    const error = new ApiError('x', 409, 200, { fieldErrors: [{ field: 'ConfirmedPublicNames.Vite_Key', message: 'something else' }, { field: 'name', message: 'no' }] })

    expect(publicNamesRefusedBy(error)).toEqual([{ name: 'Vite_Key', file: undefined }])
    expect(publicNamesRefusedBy(refusedFor(KEY, TOKEN), ['VITE_API_KEY'])).toHaveLength(2)
    expect(publicNamesRefusedBy(new ApiError('x', 500, 500))).toEqual([])
  })
})

describe('an app that is there', () => {
  const settings = async () => {
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('tab', { name: 'Settings' }))
    fireEvent.change(screen.getByLabelText('Page to check'), { target: { value: '/up' } })
    press('Save and publish again')
  }
  const newVersion = async () => {
    upload.mockResolvedValue(project(found(built({ publicValues: [KEY] }))))
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
    const input = await screen.findByTestId('app-file-input')
    Object.defineProperty(input, 'files', { value: [new File(['PK'], 'shop.zip')], configurable: true })
    fireEvent.change(input)
  }

  it.each([['its settings', settings], ['a new version', newVersion]])('isAskedAboutWhatTheServerNames_AndPublishedWithTheAnswer: %s', async (_, publish) => {
    startSetup.mockRejectedValueOnce(refusedFor(KEY))
    await publish()
    const question = await screen.findByRole('group', { name: 'Values everybody could read' })
    fireEvent.click(within(question).getByRole('button', { name: 'Publish' }))
    expect(await within(question).findByRole('alert')).toBeInTheDocument()
    expect(startSetup).toHaveBeenCalledTimes(1)

    tick(/VITE_API_KEY/)
    fireEvent.click(within(question).getByRole('button', { name: 'Publish' }))

    expect(await sent(2)).toEqual({ ...startSetup.mock.calls[0][0], confirmedPublicNames: ['VITE_API_KEY'] })
    expect(discard).not.toHaveBeenCalled()
  })

  it.each([['its settings', settings], ['a new version', newVersion]])('oneQuestionAfterTheOther_KeepsBothAnswers: %s', async (_, publish) => {
    startSetup.mockRejectedValueOnce(refusedForScripts()).mockRejectedValueOnce(refusedFor(KEY))
    await publish()
    fireEvent.click(await screen.findByRole('button', { name: 'Publish without running it' }))
    const question = await screen.findByRole('group', { name: 'Values everybody could read' })
    tick(/VITE_API_KEY/)
    fireEvent.click(within(question).getByRole('button', { name: 'Publish' }))

    expect(await sent(3)).toMatchObject({ withoutPackageScripts: true, confirmedPublicNames: ['VITE_API_KEY'] })
  })

  it('aNewVersionNobodyAnsweredFor_IsRemovedWhenTheDialogCloses', async () => {
    startSetup.mockRejectedValueOnce(refusedFor(KEY))
    await newVersion()
    await screen.findByRole('group', { name: 'Values everybody could read' })
    press('Close')

    await waitFor(() => expect(discard).toHaveBeenCalledTimes(1))
  })

  it('confirmingThatDidNotHelp_IsSaid: a new version', async () => {
    startSetup.mockRejectedValue(refusedFor(KEY))
    await newVersion()
    const question = await screen.findByRole('group', { name: 'Values everybody could read' })
    tick(/VITE_API_KEY/)
    fireEvent.click(within(question).getByRole('button', { name: 'Publish' }))

    expect(await screen.findByText(/has no encryption key/)).toBeInTheDocument()
    expect(discard).toHaveBeenCalledTimes(1)
  })
})

describe('a publish that ended for its public values', () => {
  const ADDRESS = 'https://github.com/acme/web-shop'
  const command = { spaceId: 3, name: 'Shop', machineId: 41, sourceAddress: ADDRESS }
  const ended = () => getSetup.mockImplementation((id: number) => Promise.resolve(id === 12 ? setup({ status: 'Failed', resultCode: 'public_values_not_confirmed', resultDetail: 'VITE_API_KEY (.env.production) looks private' }) : setup({ id })))
  const path = '/Spaces-3/apps/publishing/12'
  const question = () => screen.queryByRole('group', { name: 'Values everybody could read' })

  it('fromARepository_IsAskedAbout_AndPublishesTheVeryFileThatWasFetched', async () => {
    ended()
    show(path, { command })
    await waitFor(() => expect(question()).not.toBeNull())
    expect(recommend).toHaveBeenCalledWith('web-shop', '1.0.4')
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)

    startSetup.mockResolvedValue(setup({ id: 13 }))
    tick(/VITE_API_KEY/)
    press('Publish')

    expect(await sent()).toEqual({ spaceId: 3, name: 'Shop', machineId: 41, sourceAddress: undefined, packageId: 'web-shop', version: '1.0.4', packageSha256: 'sha-fetched', confirmedPublicNames: ['VITE_API_KEY'] })
  })

  it.each([
    ['whoever did not start it here', undefined, () => {}],
    ['whoever may not read the package', { command }, () => versions.mockRejectedValue(new ApiError('no', 403, 403))],
    ['nothing left to ask', { command }, () => recommend.mockResolvedValue(found(built({ publicValues: [{ ...KEY, confirmed: true }] })))],
    ['a version that is gone', { command }, () => versions.mockResolvedValue([])],
  ])('isExplained_WithoutTheQuestion: %s', async (_, state, given) => {
    ended()
    given()
    show(path, state)

    expect(await screen.findByRole('alert')).toHaveTextContent('Everybody could read a value that looks privateVITE_API_KEY (.env.production) looks private. Publish it again, and Squid asks about each of them.')
    await settle()
    expect(question()).toBeNull()
  })

  it('anyOtherEnd_ReadsNothingOfThePackage', async () => {
    getSetup.mockResolvedValue(setup({ status: 'Failed', resultCode: 'refused' }))
    show(path, { command })
    await screen.findByRole('alert')
    await settle()

    expect(versions).not.toHaveBeenCalled()
    expect(recommend).not.toHaveBeenCalled()
  })
})

describe('building a version again', () => {
  const BUILD_AGAIN = 'Build version 1.0.1 again'
  const openSettings = async (shown: Partial<AppDetail> = {}) => {
    getApp.mockResolvedValue({ ...app, ...shown })
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('tab', { name: 'Settings' }))
    await screen.findByLabelText('Page to check')
  }

  it('publishesTheSameVersion_AndAsksForItToBeBuilt', async () => {
    await openSettings()
    press(BUILD_AGAIN)

    expect(await sent(1)).toEqual({ spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.1', packageSha256: 'sha-online', healthPath: '/', buildAgain: true })
  })

  it('whatIsPublishedOtherwise_IsNotBuiltAgain', async () => {
    await openSettings()
    fireEvent.change(screen.getByLabelText('Page to check'), { target: { value: '/health' } })
    press('Save and publish again')

    expect(await sent(1)).not.toHaveProperty('buildAgain')
  })

  it('aQuestionInBetween_DoesNotLoseIt', async () => {
    startSetup.mockRejectedValueOnce(refusedForScripts())
    await openSettings()
    press(BUILD_AGAIN)
    fireEvent.click(await screen.findByRole('button', { name: 'Publish without running it' }))

    expect(await sent(2)).toMatchObject({ withoutPackageScripts: true, buildAgain: true })
  })

  const AGAIN = { spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.1', packageSha256: 'sha-online', buildAgain: true }

  it('isKeptWithThePage_SoWhatNeverSucceeded_IsAskedForAgain', async () => {
    expect(withoutValues(AGAIN)).toEqual(AGAIN)
    getSetup.mockResolvedValue(setup({ projectId: 7, status: 'Failed', resultCode: 'refused', help: { actions: ['retry'] } }))
    show('/Spaces-3/apps/publishing/12', { command: AGAIN })
    fireEvent.click(await screen.findByRole('button', { name: 'Publish again' }))

    expect(await sent()).toEqual(AGAIN)
  })

  const deployed = (status: string) => {
    const problem = status === 'Failed' ? { code: 'build_failed', version: '1.0.1', help: { actions: ['retry'] } } : null
    getSetup.mockResolvedValue(setup({ projectId: 7, status, taskId: 200, items: [{ code: 'deploy', state: status === 'Failed' ? 'Failed' : 'Done', actions: [] }] }))
    getApp.mockResolvedValue({ ...app, problem, status: problem ? 'NeedsAttention' : 'Online', versions: [{ ...app.versions[0], state: 'Failed', isOnline: false }] })
  }

  it.each([
    ['asked for', AGAIN, true],
    ['not asked for', { ...AGAIN, buildAgain: undefined }, false],
  ])('aBuildThatFailedOnTheServer_IsPublishedAgainFromTheAppsPage_AsItWas: %s', async (_, command, builds) => {
    deployed('Failed')
    show('/Spaces-3/apps/publishing/12', { command })
    fireEvent.click(await screen.findByRole('button', { name: 'Publish again' }))

    expect(Boolean((await sent()).buildAgain)).toBe(builds)
  })

  it('anotherPublishThatFailedSince_IsNotBuiltAgain', async () => {
    deployed('Failed')
    show('/Spaces-3/apps/7', { published: false, rebuilds: 199 })
    fireEvent.click(await screen.findByRole('button', { name: 'Publish again' }))

    expect(await sent()).not.toHaveProperty('buildAgain')
  })

  it.each([
    ['an app with a Dockerfile of its own', { kind: 'dockerfile' }],
    ['a website', { kind: 'static-site' }],
    ['somebody who may not publish', { canPublish: false }],
  ])('isNotOfferedFor: %s', async (_, shown) => {
    getApp.mockResolvedValue({ ...app, ...shown })
    show('/Spaces-3/apps/7')
    await screen.findByText('Recent versions')
    const settings = screen.queryByRole('tab', { name: 'Settings' })
    if (settings) fireEvent.click(settings)

    expect(screen.queryByRole('button', { name: /^Build version/ })).toBeNull()
  })

  it('whileItIsBeingPublished_ItWaits', async () => {
    await openSettings({ status: 'Publishing' })
    expect(screen.getByRole('button', { name: BUILD_AGAIN })).toBeDisabled()
  })

  it('aRefusal_IsSaid', async () => {
    startSetup.mockRejectedValue(new ApiError('Only an app that Squid builds can be built again.', 400, 200))
    await openSettings()
    press(BUILD_AGAIN)

    expect(await screen.findByRole('alert')).toHaveTextContent('Only an app that Squid builds can be built again.')
  })
})
