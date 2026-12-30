import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import type { AppDetail, AppPart, PublishAppCommand } from 'pages/apis/apps'
import type { AppSetup } from 'pages/apis/appSetups'
import type { PackagePart, PackageVariable, RecipeRecommendations } from 'pages/apis/builtInPackages'
import { describeProblem, findingOf } from './appsModel'
import AppPage from './detail'
import { fieldsToChange } from './help'
import NewApp from './new'
import { hasPartProblem, howItRuns, newPart, partsOf, partsRefusedBy, problemsOf, rowsOfFound, rowsOfParts, variablesFor, withPublicSettings, type PartRow } from './parts'
import PublishingPage from './publishing'
import { endOfSetup, startPublish, stateOfStarted } from './setups'
import { standingOf } from './suggestions'
import { withValues } from './variables'

const COMMAND = 'node worker.js --queue mails'
const SECRET = 'do-not-keep-me'

const getApp = vi.fn()
const getVariables = vi.fn()
const recommend = vi.fn()
const startSetup = vi.fn()
const getSetup = vi.fn()
const upload = vi.fn()

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ loaded: true, permissions: [], hasPermission: () => true }) }))
vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { id: 3, slug: 'Spaces-3', name: 'Default' } }) }))
vi.mock('pages/apis/apps', () => ({
  getApp: () => getApp(),
  getAppVariables: () => getVariables(),
  listAppServers: () => Promise.resolve([{ id: 41, name: 'web-server', available: true }]),
  publishApp: vi.fn(),
  getAppSteps: () => Promise.resolve(null),
}))
vi.mock('pages/apis/appSetups', () => ({ startAppSetup: (...args: unknown[]) => startSetup(...args), getAppSetup: (...args: unknown[]) => getSetup(...args), listOpenAppSetups: () => Promise.resolve([]), appSetupEventsPath: (id: number) => `/${id}` }))
vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: () => Promise.reject(new ApiError('Not found', 404, 404)) }))
vi.mock('pages/apis/builtInPackages', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/builtInPackages')>()),
  getPackageAdvice: () => Promise.reject(new ApiError('Not found', 404, 404)),
  getRecipeRecommendations: () => recommend(),
}))
vi.mock('./uploadProject', () => ({ projectNameOf: () => 'shop', uploadProject: () => upload(), discardProject: vi.fn() }))
vi.mock('utils/followLive', async (importActual) => ({ ...(await importActual<typeof import('utils/followLive')>()), followLive: () => new Promise(() => {}) }))

const WEB: PackagePart = { name: 'web', dockerfile: 'web/Dockerfile', folder: 'web', port: 3000, public: true, source: { file: 'compose.yaml', line: 2 } }
const WORKER: PackagePart = { name: 'worker', dockerfile: 'worker/Dockerfile', folder: 'worker', stage: 'run', command: COMMAND, public: false, source: { file: 'compose.yaml', line: 9 } }
const SENT_WEB: AppPart = { name: 'web', dockerfile: 'web/Dockerfile', folder: 'web', port: 3000, public: true }
const SENT_WORKER: AppPart = { name: 'worker', dockerfile: 'worker/Dockerfile', folder: 'worker', stage: 'run', command: COMMAND }
const BOTH = [SENT_WEB, SENT_WORKER]
const TOP = { 'marker.dockerfile': 'true', 'dockerfile.expose.port': '8080' }

const known = (name: string, over: Partial<PackageVariable> = {}): PackageVariable => ({ name, kind: 'Person', secret: false, buildTime: false, namesLocalhost: false, needsPerson: true, source: { file: 'compose.yaml', line: 12 }, ...over })

/** A project with a Dockerfile at its top unless `values` say otherwise. */
function project(parts: PackagePart[] | undefined, { values = TOP, variables, kinds = 'marker.dockerfile' in values ? ['dockerfile'] : [], requestedKind }: { values?: Record<string, string>; variables?: PackageVariable[]; kinds?: string[]; requestedKind?: string } = {}) {
  return { inspected: true, selection: { validKinds: [], requestedKind, candidates: kinds.map((kind) => ({ kind, score: 80, reasons: [], passesVariables: true })) }, facts: { values, ...(variables ? { variables } : {}), ...(parts ? { parts } : {}) } } as RecipeRecommendations
}

const app = (over: Partial<AppDetail> = {}) => ({
  projectId: 7, name: 'Shop', slug: 'shop', packageId: 'shop', kind: 'dockerfile', status: 'Online', version: '1.0.0', servers: [], canPublish: true, canUpload: true, environmentId: 5, lastTaskId: 200, containerPort: 3000, healthPath: '/ok',
  versions: [{ releaseId: 1, deploymentId: 10, version: '1.0.0', state: 'Success', isOnline: true, canGoBackTo: false, packageSha256: 'sha-0', at: new Date().toISOString() }],
  parts: [{ ...SENT_WEB, healthPath: '/ok' }, SENT_WORKER], ...over,
}) as AppDetail
const run = (over: Partial<AppSetup> = {}): AppSetup => ({ id: 12, projectId: null, name: 'Shop', packageId: 'shop', version: '1.0.0', status: 'Failed', resultCode: 'refused', items: [{ code: 'prepare', state: 'Failed', actions: [] }], ...over })
const refusal = (reason: string, over: object = {}) => new ApiError(`The input 'parts' is missing or invalid: ${reason}`, 400, 200, { code: 400, ...over })
const NEW_APP: PublishAppCommand = { spaceId: 3, name: 'Shop', machineId: 41, packageId: 'shop', version: '1.0.0', packageSha256: 'sha' }
const SENT_NEW = { spaceId: 3, name: 'shop', machineId: 41, packageId: 'shop', version: '1.0.1', packageSha256: 'sha' }
const SENT_AGAIN = { spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.0', packageSha256: 'sha-0' }

const Where = () => {
  const { pathname, search, state } = useLocation()

  return <output data-testid="where">{JSON.stringify({ pathname, search, state })}</output>
}

const show = (pathname: string, state?: object) => render(
  <MemoryRouter initialEntries={[{ pathname, state }]}>
    <Where />
    <Routes><Route path="/:spaceId/apps/new" element={<NewApp />} /><Route path="/:spaceId/apps/publishing/:setupId" element={<PublishingPage />} /><Route path="/:spaceId/apps/:projectId" element={<AppPage />} /><Route path="*" element={<p>Elsewhere</p>} /></Routes>
  </MemoryRouter>,
)

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const button = (name: string | RegExp) => screen.queryByRole('button', { name })
const section = () => screen.getByRole('group', { name: 'Parts' })
const part = (name: string) => within(screen.getByRole('group', { name: `Part ${name}` }))
const fill = (name: string, label: string, value: string) => fireEvent.change(part(name).getByLabelText(label), { target: { value } })
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const choose = (name: string) => fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Which part do people open?' })).getByRole('radio', { name }))
const question = () => screen.queryByRole('radiogroup', { name: 'Which part do people open?' })
const alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent)
const sent = async (times = 1) => {
  await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(times))

  return startSetup.mock.lastCall![0] as PublishAppCommand
}

async function review(recommendations: RecipeRecommendations) {
  upload.mockResolvedValue({ packageId: 'shop', version: '1.0.1', sha256: 'sha', isNew: true, recommendations })
  show('/Spaces-3/apps/new', { content: { kind: 'archive', file: new File(['x'], 'shop.zip') } })
  await screen.findByText('Check and publish')
  await screen.findByRole('radio', { name: /web-server/ })
}

async function settings(over: Partial<AppDetail> = {}) {
  getApp.mockResolvedValue(app(over))
  show('/Spaces-3/apps/7')
  fireEvent.click(await screen.findByRole('tab', { name: 'Settings' }))
  await screen.findByRole('button', { name: 'Add a variable' })
  await act(async () => {})
}
const save = () => press('Save and publish again')

beforeEach(() => {
  for (const mock of [getApp, getVariables, recommend, startSetup, getSetup, upload]) mock.mockReset()
  getApp.mockResolvedValue(app())
  getVariables.mockResolvedValue({ canEdit: true, items: [] })
  recommend.mockResolvedValue(project(undefined))
  startSetup.mockResolvedValue({ id: 12 })
  getSetup.mockResolvedValue(run({ status: 'Running', resultCode: null }))
})

afterEach(cleanup)

describe('what a project is found to be', () => {
  it('ofSeveralParts_SaysHowMany_AndWhereThatWasRead', () => {
    expect(findingOf(project([WEB, WORKER]))).toMatchObject({ kind: 'dockerfile', title: 'An app of 2 parts', detail: 'Read from compose.yaml', needsPort: false, parts: [WEB, WORKER], asOne: { title: 'An app with a Dockerfile', port: 8080 } })
    expect(findingOf(project([WEB, { ...WORKER, source: { file: 'worker/Dockerfile' } }]))?.detail).toBe('Read from the Dockerfiles in your project')
  })

  it.each([
    ['a server that sends none', undefined],
    ['one part', [WEB]],
    ['none', []],
  ])('withoutParts_ItIsWhatItWas: %s', (_, parts) => {
    expect(findingOf(project(parts))).toEqual({ kind: 'dockerfile', title: 'An app with a Dockerfile', detail: 'It listens on port 8080', port: 8080, needsPort: false, healthPath: '/', variables: [] })
  })

  it('withoutADockerfileAtTheTop_ItCanBePublishedWhenEveryPartNamesOne_AndOnlyAsParts', () => {
    const found = findingOf(project([WEB, WORKER], { values: {} }))

    expect(found).toMatchObject({ title: 'An app of 2 parts', variables: [] })
    expect(found?.asOne).toBeUndefined()
  })

  it('withoutADockerfileAtTheTop_AndForAPart_NothingChanges', () => {
    const parts = [WEB, { ...WORKER, dockerfile: undefined }]

    expect(findingOf(project(parts, { values: {} }))).toBeNull()
    expect(findingOf(project(parts, { values: {}, kinds: ['static-site'] }))).toMatchObject({ kind: 'static-site', title: 'A ready-made website' })
  })

  it.each([['static-site', undefined], ['dockerfile', 2]])('aProjectThatAsksForAnotherWay_IsNotPublishedAsParts: %s', (requestedKind, count) => {
    expect(findingOf(project([WEB, WORKER], { requestedKind }))?.parts?.length).toBe(count)
  })
})

describe('which part people open', () => {
  const like = (over: Partial<PackagePart>, name: string): PackagePart => ({ name, dockerfile: 'Dockerfile', ...over })

  it.each<[string, Partial<PackagePart>[], string | null]>([
    ['one says so', [{ public: true }, {}], 'p0'],
    ['one says so, and another has the port', [{ public: true }, { port: 80 }], 'p0'],
    ['none says so, and one has a port', [{}, { port: 80 }], 'p1'],
    ['two say so', [{ public: true, port: 80 }, { public: true }], null],
    ['none says so, and two have a port', [{ port: 80 }, { port: 81 }], null],
    ['nothing is said', [{}, {}], null],
  ])('isChosenOnlyWithoutADoubt: %s', (_, parts, chosen) => {
    expect(rowsOfFound(parts.map((over, index) => like(over, `p${index}`))).find(({ isPublic }) => isPublic)?.name ?? null).toBe(chosen)
  })

  it('withADoubt_PublishAsks_AndNothingIsSentUntilItIsSaid', async () => {
    await review(project([WEB, { ...WORKER, public: true }]))
    expect(within(question()!).getAllByRole('radio').some((radio) => (radio as HTMLInputElement).checked)).toBe(false)
    expect(within(section()).queryByText('Internal')).toBeNull()

    press('Publish')
    expect(alerts()).toEqual(['Choose the part people open.'])
    expect(startSetup).not.toHaveBeenCalled()

    choose('web')
    expect(question()).not.toBeNull()
    press('Publish')
    expect((await sent()).parts).toEqual(BOTH)
  })

  it('itIsOneGroupOfRadioButtons', async () => {
    await review(project([{ ...WEB, public: false }, { ...WORKER, port: 1 }]))
    const radios = within(question()!).getAllByRole('radio') as HTMLInputElement[]

    expect(new Set(radios.map(({ type: kind, name }) => `${kind} ${name}`)).size).toBe(1)
    expect(radios[0].name).not.toBe('server')
  })

  it('itsPortIsAskedOnlyWhenItHasNone', async () => {
    await review(project([{ ...WEB, port: null }, WORKER]))
    expect(screen.getByText('The port web listens on. Its web address gets a port of its own.')).toBeInTheDocument()
    press('Publish')
    expect(alerts()).toEqual(['Say which port your app listens on.'])
    expect(startSetup).not.toHaveBeenCalled()

    type('Port', '5000')
    press('Publish')
    const command = await sent()
    expect(command).toEqual({ ...SENT_NEW, parts: [{ ...SENT_WEB, port: 5000 }, SENT_WORKER] })
  })

  it('oneChosenWithoutAPort_IsAskedForItAtOnce', async () => {
    await review(project([{ ...WEB, public: true }, { ...WORKER, public: true }]))
    expect(screen.queryByLabelText('Port')).toBeNull()
    choose('web')
    expect(screen.queryByLabelText('Port')).toBeNull()
    choose('worker')
    expect(screen.getByLabelText('Port')).toHaveValue('')
  })

  it('beforeOneIsChosen_ThereIsNoPortAndNoPageToAskFor', async () => {
    await review(project([{ ...WEB, public: true }, { ...WORKER, public: true }]))
    press('Show run details')

    expect(screen.queryByLabelText('Port')).toBeNull()
    expect(screen.queryByLabelText('Page to check')).toBeNull()
  })
})

describe('a new app of several parts', () => {
  it('isShownAsItIs_AndPublishedWithoutAQuestion', async () => {
    await review(project([WEB, WORKER]))
    expect(screen.getByText('An app of 2 parts')).toBeInTheDocument()
    expect(within(section()).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'webOpened by peopleBuilt from web/Dockerfile',
      `workerInternalBuilt from worker/Dockerfile, stage run. Started with ${COMMAND}`,
    ])
    expect(within(section()).queryAllByRole('textbox')).toHaveLength(0)
    expect(question()).toBeNull()

    press('Publish')
    expect(await sent()).toEqual({ ...SENT_NEW, parts: BOTH })
  })

  it('withoutADockerfileAtItsTop_CanOnlyBePublishedAsParts', async () => {
    await review(project([WEB, WORKER], { values: {} }))
    expect(button('Publish as one program')).toBeNull()
    press('Publish')

    expect(await sent()).toEqual({ ...SENT_NEW, parts: BOTH })
  })

  // As it was before its parts were looked at. A website has no variables, so none of the project's go with it.
  it.each([
    ['build', { build: { kind: 'node' } }, 'A Node app without a Dockerfile', { variables: [{ name: 'KEY', value: 'v', isSensitive: false }] }],
    ['static-site', {}, 'A ready-made website', {}],
  ])('withoutADockerfileAtItsTop_ItCanStillBeOneProgram_WhenSquidKnowsHow: %s', async (kind, more, title, given) => {
    const found = project([WEB, WORKER], { values: {}, variables: [known('KEY')], kinds: [kind] })
    Object.assign(found.selection.candidates[0], { passesVariables: kind === 'build', ...more })
    await review(found)
    type('KEY', 'v')
    press('Publish as one program')
    expect(screen.getByText(title)).toBeInTheDocument()
    press('Publish')

    expect(await sent()).toEqual({ ...SENT_NEW, ...given })
  })

  it('theRunDetails_AreThoseOfThePublicPart_AndGoInItAlone', async () => {
    await review(project([WEB, WORKER]))
    press('Show run details')
    expect(screen.getByLabelText('Port')).toHaveValue('3000')
    type('Port', '4000')
    type('Page to check', '/healthz')
    press('Publish')

    expect(await sent()).toEqual({ ...SENT_NEW, parts: [{ ...SENT_WEB, port: 4000, healthPath: '/healthz' }, SENT_WORKER] })
  })

  it('asOneProgram_SaysNothingOfParts_AndCanBeTakenBack', async () => {
    await review(project([WEB, WORKER], { variables: [known('KEY')] }))
    press('Publish as one program')
    expect(screen.getByText('An app with a Dockerfile')).toBeInTheDocument()
    expect(button('Change parts')).toBeNull()
    press('Show run details')
    expect(screen.getByLabelText('Port')).toHaveValue('8080')
    press('Publish as 2 parts')
    expect(screen.getByLabelText('Port')).toHaveValue('3000')
    press('Publish as one program')
    press('Publish')

    expect(await sent()).toEqual(SENT_NEW)
  })

  it('asOneProgram_ItDoesNotWaitForAPart', async () => {
    await review(project([WEB, { ...WORKER, command: undefined, commandLeftOut: true, needsPerson: true }]))
    press('Publish as one program')
    press('Publish')

    expect(await sent()).toEqual(SENT_NEW)
  })

  it('aRefusalOfTheParts_IsSaidBesideThem_InWordsForAPerson', async () => {
    startSetup.mockRejectedValueOnce(refusal("'stage' of the part 'worker' has to be the name after AS in the Dockerfile"))
    await review(project([WEB, WORKER]))
    press('Publish')

    expect(await within(section()).findByRole('alert')).toHaveTextContent(/^'stage' of the part 'worker' has to be the name after AS in the Dockerfile\.$/)
    expect(part('worker').getByLabelText('Stage')).toHaveValue('run')
    expect(alerts()).toHaveLength(1)

    fill('worker', 'Stage', 'final')
    press('Publish')
    expect((await sent(2)).parts).toEqual([SENT_WEB, { ...SENT_WORKER, stage: 'final' }])
  })

  it('anyOtherRefusal_IsSaidWhereItWas', async () => {
    startSetup.mockRejectedValueOnce(new ApiError('The name is taken', 409, 200))
    await review(project([WEB, WORKER]))
    press('Publish')

    expect(await screen.findByText('The name is taken')).toBeInTheDocument()
    expect(within(section()).queryByRole('alert')).toBeNull()
  })

  it.each([['a server that sends no parts', undefined], ['one part', [WEB]]])('aProjectWithoutParts_HasNoSuchSection_AndIsPublishedAsBefore: %s', async (_, parts) => {
    await review(project(parts))
    expect(screen.queryByRole('group', { name: 'Parts' })).toBeNull()
    press('Show run details')
    expect(screen.getByText('The port your app listens on. Its web address gets a port of its own.')).toBeInTheDocument()
    type('Port', '9000')
    press('Publish')

    expect(await sent()).toEqual({ ...SENT_NEW, containerPort: 9000 })
  })
})

describe('a part that needs a person', () => {
  const LEFT_OUT = /Squid left out the command that starts it/
  const NO_FILE = /The Dockerfile it is built from is not in your project/

  it.each<[string, Partial<PackagePart>, RegExp, string, string, Partial<AppPart>]>([
    ['its command was left out', { command: undefined, commandLeftOut: true, needsPerson: true }, LEFT_OUT, 'Start command', 'node w.js', { command: 'node w.js' }],
    ['its command was left out, and nothing more is said', { command: undefined, commandLeftOut: true }, LEFT_OUT, 'Start command', 'node w.js', { command: 'node w.js' }],
    ['its Dockerfile is not there', { dockerfile: undefined, needsPerson: true }, NO_FILE, 'Dockerfile', 'other/Dockerfile', { dockerfile: 'other/Dockerfile' }],
    ['something else', { needsPerson: true }, /Your project does not say all of it/, 'Folder', 'src', { folder: 'src' }],
  ])('isMarked_AndPublishWaitsForIt: %s', async (_, over, text, field, value, given) => {
    await review(project([WEB, { ...WORKER, ...over }]))
    expect(within(section()).getByText(text)).toBeInTheDocument()
    expect(alerts()).toEqual([])

    press('Publish')
    expect(alerts()).toHaveLength(1)
    expect(startSetup).not.toHaveBeenCalled()

    fill('worker', field, value)
    expect(within(section()).queryByText(text)).toBeNull()
    press('Publish')
    expect((await sent()).parts).toEqual([SENT_WEB, { ...SENT_WORKER, ...given }])
  })

  it('withoutItsDockerfile_NoneIsNamed', () => {
    expect(howItRuns(rowsOfFound([WEB, { name: 'worker', folder: 'worker', needsPerson: true }])[1])).toBe('')
    expect(howItRuns(rowsOfParts([{ name: 'a', folder: 'api' }])[0])).toBe('Built from api/Dockerfile')
    expect(howItRuns(rowsOfParts([{ name: 'a', folder: '.' }])[0])).toBe('Built from Dockerfile')
  })
})

describe('changing the parts', () => {
  const rowsWith = (...names: string[]): PartRow[] => names.map((name) => ({ ...newPart(), name }))

  it.each<[string, string | null]>([
    ['worker', null], ['a', null], ['a1-b', null], ['a'.repeat(30), null],
    ['', 'Give the part a name.'],
    ...['Worker', '1a', 'a-', '-a', 'a_b', 'a b', 'a'.repeat(31)].map((name): [string, string] => [name, 'Use at most 30 lower case letters, digits and dashes, with a letter first and no dash at the end.']),
  ])('aName_IsOneTheServerTakes: %s', (name, problem) => {
    const rows = rowsWith(name, 'other')

    expect(problemsOf(rows[0], rows, false).name ?? null).toBe(problem)
  })

  it('twoOfOneName_AreRefused', () => {
    const rows = rowsWith('web', 'web ')

    expect(problemsOf(rows[0], rows, false).name).toBe('Two parts are named web. Give each its own name.')
  })

  it.each([['0', true], ['65536', true], ['x', true], ['', false], ['80', false]])('aPort_IsOne: "%s"', (port, wrong) => {
    expect(hasPartProblem(rowsWith('web').map((row) => ({ ...row, port })), false)).toBe(wrong)
  })

  it('whatIsLeftEmpty_IsNotSent', () => {
    expect(partsOf([{ ...newPart(), name: ' web ', dockerfile: ' ', command: ' run ', isPublic: true }, { ...newPart(), name: 'b' }])).toEqual([{ name: 'web', command: 'run', public: true }, { name: 'b' }])
  })

  it('everySettingCanBeChanged_AndIsHiddenBefore', async () => {
    await review(project([WEB, WORKER]))
    expect(screen.queryByLabelText('Dockerfile')).toBeNull()
    press('Change parts')
    const changed = { Name: 'jobs', Dockerfile: 'jobs/Dockerfile', Folder: '.', Stage: 'final', Port: '9000' }
    fill('worker', 'Start command', 'node jobs.js')
    for (const [label, value] of Object.entries(changed)) fill(label === 'Name' ? 'worker' : 'jobs', label, value)
    press('Publish')

    expect((await sent()).parts).toEqual([SENT_WEB, { name: 'jobs', dockerfile: 'jobs/Dockerfile', folder: '.', stage: 'final', command: 'node jobs.js', port: 9000 }])
  })

  it('aWrongSetting_IsSaidOnceTheyPublish_AndOpensTheFields', async () => {
    await review(project([WEB, WORKER]))
    press('Change parts')
    fill('worker', 'Name', 'Web')
    expect(alerts()).toEqual([])
    press('Hide the settings')
    press('Publish')

    expect(alerts()).toEqual(['Use at most 30 lower case letters, digits and dashes, with a letter first and no dash at the end.'])
    expect(part('Web').getByLabelText('Name')).toHaveAccessibleDescription(/Use at most 30/)
    expect(startSetup).not.toHaveBeenCalled()
  })

  it('oneIsAdded_AndTheOtherRemoved_AndTheKeyboardStaysInTheList', async () => {
    await review(project([WEB, WORKER]))
    press('Change parts')
    expect(button('Remove worker')).toBeNull()

    press('Add a part')
    expect(part('the new part').getByLabelText('Name')).toHaveFocus()
    fill('the new part', 'Name', 'mailer')
    press('Remove worker')
    expect(part('mailer').getByLabelText('Name')).toHaveFocus()
    expect(button('Remove mailer')).toBeNull()
    press('Publish')

    expect((await sent()).parts).toEqual([SENT_WEB, { name: 'mailer' }])
  })

  it('withoutThePublicOne_ItIsAskedAgain', async () => {
    await review(project([WEB, WORKER, { ...WORKER, name: 'mailer' }]))
    press('Change parts')
    press('Remove web')
    press('Hide the settings')
    expect(question()).not.toBeNull()
    press('Publish')

    expect(alerts()).toEqual(['Choose the part people open.'])
    expect(startSetup).not.toHaveBeenCalled()
  })

  it('thereAreAtMostTen', async () => {
    await review(project([WEB, ...Array.from({ length: 8 }, (_, index) => ({ ...WORKER, name: `w${index}` }))]))
    press('Change parts')
    press('Add a part')

    expect(button('Add a part')).toBeNull()
    expect(screen.getByText('An app has at most 10 parts.')).toBeInTheDocument()
  })

  it('aCommand_ComesWithTheAdviceNotToWriteASecret', async () => {
    await review(project([WEB, WORKER]))
    press('Change parts')

    expect(part('worker').getByLabelText('Start command')).toHaveAccessibleDescription(/Never write a secret/)
  })
})

describe('the variables of a part', () => {
  const parts = [WEB, { ...WORKER, variables: [known('QUEUE_URL')] }]
  const ofWorker = () => within(screen.getByRole('group', { name: 'Variables of worker' }))

  it('areAskedUnderItsName_AndSentForItAlone', async () => {
    await review(project(parts, { variables: [known('QUEUE_URL'), known('MAIL', { source: { file: '.env.example' } })] }))
    expect(screen.getAllByLabelText('QUEUE_URL')).toHaveLength(1)
    expect(screen.queryByRole('group', { name: 'Variables of web' })).toBeNull()
    expect(screen.getByText(/MAIL and QUEUE_URL of worker have no value/)).toBeInTheDocument()

    fireEvent.change(ofWorker().getByLabelText('QUEUE_URL'), { target: { value: 'amqp://q' } })
    type('MAIL', 'a@b')
    press('Publish')

    expect((await sent()).variables).toEqual([{ name: 'MAIL', value: 'a@b', isSensitive: false }, { name: 'QUEUE_URL', part: 'worker', value: 'amqp://q', isSensitive: false }])
  })

  it('goByTheNameThePartHasNow_AndGoWithIt', async () => {
    await review(project([...parts, { ...WORKER, name: 'mailer', variables: [known('FROM')] }]))
    fireEvent.change(ofWorker().getByLabelText('QUEUE_URL'), { target: { value: 'amqp://q' } })
    type('FROM', 'a@b')
    press('Change parts')
    fill('worker', 'Name', 'jobs')
    press('Remove mailer')
    press('Publish')

    expect((await sent()).variables).toEqual([{ name: 'QUEUE_URL', part: 'jobs', value: 'amqp://q', isSensitive: false }])
  })

  it('oneTheWholeAppNamesInAnotherFile_IsAskedForBoth', async () => {
    await review(project(parts, { variables: [known('QUEUE_URL', { source: { file: '.env.example' } })] }))

    expect(screen.getAllByLabelText('QUEUE_URL')).toHaveLength(2)
  })

  it('asOneProgram_AreThoseOfTheApp', async () => {
    await review(project(parts, { variables: [known('QUEUE_URL')] }))
    press('Publish as one program')
    expect(screen.queryByRole('group', { name: 'Variables of worker' })).toBeNull()
    type('QUEUE_URL', 'x')
    press('Publish')

    expect(await sent()).toEqual({ ...SENT_NEW, variables: [{ name: 'QUEUE_URL', value: 'x', isSensitive: false }] })
  })

  it('oneThatIsWrong_HoldsThePublish', async () => {
    await review(project(parts))
    fireEvent.click(ofWorker().getByRole('button', { name: 'Add a variable' }))
    fireEvent.change(ofWorker().getByLabelText('Name of the variable'), { target: { value: 'A B' } })
    press('Publish')

    expect(alerts()).toEqual(['A name has no spaces and no =, and does not start with #.'])
    expect(startSetup).not.toHaveBeenCalled()
  })
})

describe('what is kept with the page', () => {
  const command: PublishAppCommand = { ...NEW_APP, parts: BOTH, variables: [{ name: 'KEY', part: 'worker', value: SECRET, isSensitive: true }] }

  it('hasNoPart_NoCommandAndNoValue_WhileTheNamesOfVariablesStay', async () => {
    startSetup.mockResolvedValue({ id: 90 })
    const started = await startPublish(command)

    expect(startSetup).toHaveBeenCalledWith(command)
    expect(stateOfStarted(started)).toEqual({ published: true, command: { ...NEW_APP, variables: [{ name: 'KEY', part: 'worker', isSensitive: true }] } })
    expect(Object.keys(stateOfStarted(started).command!)).not.toContain('parts')
    expect(withValues(stateOfStarted(started).command, 90).command?.variables).toEqual(command.variables)
  })

  it('afterPublishingFromThePage_NothingOfItIsInTheHistory', async () => {
    await review(project([WEB, { ...WORKER, variables: [known('KEY', { secret: true })] }]))
    type('KEY', SECRET)
    press('Publish')
    await sent()
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/apps/publishing/12'))

    expect(screen.getByTestId('where')).not.toHaveTextContent(COMMAND)
    expect(screen.getByTestId('where')).not.toHaveTextContent(SECRET)
  })
})

describe('publishing a run that failed again', () => {
  const PATH = '/Spaces-3/apps/publishing/12'
  const RETRY = { actions: ['retry'], who: 'publisher' }

  it.each<[string, AppPart[] | undefined, object]>([
    ['its parts', BOTH, { parts: BOTH }],
    ['one program again', [], { parts: [] }],
    ['nothing said of parts', undefined, {}],
  ])('sendsWhatTheRunHad: %s', async (_, parts, more) => {
    getSetup.mockImplementation((id: number) => Promise.resolve(id === 12 ? run({ resultCode: 'unexpected_error', help: RETRY, parts }) : run({ id, status: 'Running', resultCode: null })))
    show(PATH, { command: NEW_APP })
    startSetup.mockResolvedValue({ id: 13 })
    fireEvent.click(await screen.findByRole('button', { name: 'Publish again' }))

    expect(await sent()).toEqual({ ...NEW_APP, ...more })
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/apps/publishing/13'))
    expect(screen.getByTestId('where')).not.toHaveTextContent(COMMAND)
  })

  it('withRefusedParts_ShowsThemToBeChanged_AndTheirVariablesFollow', async () => {
    getSetup.mockResolvedValue(run({ resultDetail: "The input 'parts' is missing or invalid: the Dockerfile of the part 'worker' is not in this version", help: { actions: ['change_field'], fields: ['parts'], who: 'publisher' }, parts: BOTH }))
    show(PATH, { command: { ...NEW_APP, variables: [{ name: 'A', part: 'worker', generate: true }, { name: 'B', generate: true }] } })
    expect(await screen.findByText("The Dockerfile of the part 'worker' is not in this version.")).toBeInTheDocument()
    expect(button('Hide the settings')).toBeNull()

    fill('worker', 'Name', 'jobs')
    fill('jobs', 'Dockerfile', 'jobs/Dockerfile')
    fill('web', 'Port', '')
    press('Publish again')
    expect(alerts()).toContain('Say which port your app listens on.')
    fill('web', 'Port', '4000')
    press('Publish again')

    expect(await sent()).toEqual({ ...NEW_APP, parts: [{ ...SENT_WEB, port: 4000 }, { ...SENT_WORKER, name: 'jobs', dockerfile: 'jobs/Dockerfile' }], variables: [{ name: 'A', part: 'jobs', generate: true }, { name: 'B', generate: true }] })
  })

  it('withAnotherPort_PutsItInThePublicPart', async () => {
    getSetup.mockResolvedValue(run({ help: { actions: ['change_field'], fields: ['containerPort', 'healthPath'], who: 'publisher' }, parts: BOTH }))
    show(PATH, { command: NEW_APP })
    expect(await screen.findByLabelText('Port')).toHaveValue('3000')
    type('Port', '')
    press('Publish again')
    expect(alerts()).toContain('Say which port your app listens on.')
    type('Port', '5000')
    type('Page to check', '/up')
    press('Publish again')

    expect(await sent()).toEqual({ ...NEW_APP, parts: [{ ...SENT_WEB, port: 5000, healthPath: '/up' }, SENT_WORKER] })
  })

  it('variablesOfAPart_AreAskedForAgain_ForThatPart', async () => {
    // No other test published as this run, so its values are gone.
    getSetup.mockResolvedValue(run({ id: 77, help: RETRY, resultCode: 'unexpected_error', parts: BOTH }))
    show('/Spaces-3/apps/publishing/77', { command: { ...NEW_APP, variables: [{ name: 'KEY', part: 'web', isSensitive: false }, { name: 'KEY', part: 'worker', isSensitive: false }] } })
    const fields = await screen.findAllByLabelText('KEY')
    expect(fields[1]).toHaveAccessibleDescription('Only for the part worker.')
    fields.forEach((field, index) => fireEvent.change(field, { target: { value: `v${index}` } }))
    press('Publish again')

    expect(await sent()).toEqual({ ...NEW_APP, parts: BOTH, variables: [{ name: 'KEY', part: 'web', value: 'v0', isSensitive: false }, { name: 'KEY', part: 'worker', value: 'v1', isSensitive: false }] })
  })
})

describe('the rules of a publish with parts', () => {
  it('onlyARunThatHadParts_CanChangeThem', () => {
    const help = { actions: ['change_field'], fields: ['parts'], who: 'publisher' }

    expect(fieldsToChange(help, NEW_APP)).toEqual([])
    expect(fieldsToChange(help, { ...NEW_APP, parts: [] })).toEqual([])
    expect(fieldsToChange(help, { ...NEW_APP, projectId: 7, parts: BOTH })).toEqual(['parts'])
  })

  it('withoutParts_ThePortStaysWhereItWas', () => {
    const command = { ...NEW_APP, containerPort: 1 }

    expect(withPublicSettings(command)).toBe(command)
    expect(withPublicSettings({ ...command, parts: BOTH })).toEqual({ ...NEW_APP, parts: [{ ...SENT_WEB, port: 1 }, SENT_WORKER] })
  })

  it('variablesOfAPartThatIsGone_GoWithIt', () => {
    expect(variablesFor(rowsOfParts([SENT_WEB]), [{ name: 'A' }, { name: 'B', part: 'worker' }, { name: 'C', part: 'web' }])).toEqual([{ name: 'A' }, { name: 'C', part: 'web' }])
  })

  it.each([
    ['in the message', refusal('no part is public'), 'No part is public.'],
    ['in the field', new ApiError('Bad', 400, 200, { fieldErrors: [{ field: 'Parts', message: 'Give an empty list.' }] }), 'Give an empty list.'],
    ['in the field for the page, and in the message for the person', refusal('version 1 stays as it is', { fieldErrors: [{ field: 'parts', message: 'parts' }] }), 'Version 1 stays as it is.'],
    ['about something else', new ApiError("The input 'variables' is missing or invalid: x", 400, 200), null],
  ])('aRefusal_IsRead: %s', (_, error, said) => {
    expect(partsRefusedBy(error)).toBe(said)
  })

  it('aRunThatWasRefusedForSomethingElse_SaysItAsBefore', () => {
    expect(endOfSetup(run({ resultDetail: 'The name is taken' }))?.help).toBe('The name is taken.')
  })

  it('aSuggestedPage_HasNoPlace_WhileNoPartIsPublic', () => {
    const form = { port: null, healthPath: null, rows: [], buildTime: [] }

    expect(standingOf({ id: '1', kind: 'healthPath', value: '/x' }, form)).toBeNull()
  })
})

describe('the settings of an app of several parts', () => {
  it('showItsParts_AndNothingToSaveUntilOneChanges', async () => {
    await settings()

    expect(within(section()).getAllByRole('listitem')).toHaveLength(2)
    expect(within(section()).getByText('Opened by people')).toBeInTheDocument()
    expect(question()).toBeNull()
    expect(button('Save and publish again')).toBeDisabled()
  })

  it('aChangedPart_PublishesTheSameVersionWithTheWholeList', async () => {
    await settings()
    press('Change parts')
    fill('worker', 'Start command', 'node other.js')
    save()

    expect(await sent()).toEqual({ ...SENT_AGAIN, parts: [{ ...SENT_WEB, healthPath: '/ok' }, { ...SENT_WORKER, command: 'node other.js' }] })
  })

  it('itsPortAndPage_AreThoseOfThePublicPart', async () => {
    await settings()
    expect(screen.getByLabelText('Port')).toHaveValue('3000')
    type('Port', '')
    expect(alerts()).toEqual(['Say which port your app listens on.'])
    type('Port', '4000')
    type('Page to check', '/up')
    save()

    expect(await sent()).toEqual({ ...SENT_AGAIN, parts: [{ ...SENT_WEB, port: 4000, healthPath: '/up' }, SENT_WORKER] })
  })

  it('aPageThatIsEmptied_StaysAsItIs_AsTheServerKeepsIt', async () => {
    await settings()
    type('Page to check', '')

    expect(button('Save and publish again')).toBeDisabled()
  })

  it('withOnlyAVariableChanged_ThePartsAreLeftOut', async () => {
    await settings()
    press('Add a variable')
    type('Name of the variable', 'A')
    fireEvent.click(screen.getByRole('button', { name: 'Make a random secret for A' }))
    save()

    expect(await sent()).toEqual({ ...SENT_AGAIN, variables: [{ name: 'A', isSensitive: true, generate: true }] })
  })

  it('asOneProgram_SendsAnEmptyList', async () => {
    await settings()
    fireEvent.click(await screen.findByRole('button', { name: 'Publish as one program' }))
    save()

    expect(await sent()).toEqual({ ...SENT_AGAIN, parts: [], containerPort: 3000, healthPath: '/ok' })
  })

  it.each([
    ['its files have no Dockerfile at the top', () => recommend.mockResolvedValue(project([WEB, WORKER], { values: {} }))],
    ['its files cannot be read', () => recommend.mockRejectedValue(new ApiError('no', 403, 403))],
  ])('asOneProgram_IsNotOfferedWhen: %s', async (_, given) => {
    given()
    await settings()

    expect(button('Publish as one program')).toBeNull()
    expect(section()).toBeInTheDocument()
  })

  it('aNewName_SaysWhatDoesNotMoveWithIt', async () => {
    await settings()
    press('Change parts')
    expect(screen.queryByText(/do not move to the new name/)).toBeNull()
    fill('worker', 'Name', 'jobs')

    expect(screen.getByText('Variables that only worker has do not move to the new name.')).toBeInTheDocument()
  })

  it('aRefusal_IsSaidBesideTheParts', async () => {
    startSetup.mockRejectedValue(refusal('no such stage'))
    await settings()
    type('Port', '4000')
    save()

    expect(await within(section()).findByText('No such stage.')).toBeInTheDocument()
  })

  it.each([['a server that sends none', undefined], ['one program', null]])('anAppWithoutParts_HasNoSuchSection_AndIsSavedAsBefore: %s', async (_, parts) => {
    await settings({ parts })
    expect(screen.queryByRole('group', { name: 'Parts' })).toBeNull()
    type('Port', '4000')
    save()

    expect(await sent()).toEqual({ ...SENT_AGAIN, containerPort: 4000, healthPath: '/ok' })
  })
})

describe('a new version of an app', () => {
  async function newVersion(recommendations: RecipeRecommendations, over: Partial<AppDetail> = {}) {
    getApp.mockResolvedValue(app(over))
    upload.mockResolvedValue({ packageId: 'shop', version: '1.0.1', sha256: 'sha', isNew: true, recommendations })
    show('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
    const input = await screen.findByTestId('app-file-input')
    Object.defineProperty(input, 'files', { value: [new File(['PK'], 'shop.zip')], configurable: true })
    fireEvent.change(input)
  }

  it.each([
    ['its files say no parts', project(undefined, { values: {} }), app().parts],
    ['its files hold other parts', project([WEB, WORKER, { ...WORKER, name: 'more' }], { values: {} }), app().parts],
    ['the app is one program, and its files hold parts', project([WEB, WORKER]), undefined],
  ])('saysNothingOfParts: %s', async (_, recommendations, parts) => {
    await newVersion(recommendations, { parts })

    expect(await sent()).toEqual({ spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.1', packageSha256: 'sha' })
  })

  it('showsTheRefusalOfTheServer', async () => {
    startSetup.mockRejectedValue(refusal("the Dockerfile of the part 'worker' is not in this version"))
    await newVersion(project([WEB, WORKER]))

    expect(await screen.findByText("The Dockerfile of the part 'worker' is not in this version.")).toBeInTheDocument()
  })

  it('ofAnAppThatIsOneProgram_IsStillLookedAtFirst', async () => {
    await newVersion(project(undefined, { values: {} }), { parts: undefined })

    expect(await screen.findByText(/found nothing in it that it knows how to run/)).toBeInTheDocument()
    expect(startSetup).not.toHaveBeenCalled()
  })
})

describe('a publish that failed for one part', () => {
  it.each([
    [{ code: 'exited_at_start', detail: '7', part: 'worker' }, 'The part worker stopped right after it started'],
    [{ code: 'unknown', part: 'worker' }, 'Publishing did not finish, because of the part worker'],
    [{ code: 'exited_at_start', detail: '7' }, 'Your app stopped right after it started'],
  ])('namesIt: %o', (problem, title) => expect(describeProblem(problem).title).toBe(title))
})
