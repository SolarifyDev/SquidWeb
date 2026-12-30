import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import type { AppDetail, AppSteps, AppVariable, PublishAppCommand } from 'pages/apis/apps'
import type { PackageVariable } from 'pages/apis/builtInPackages'
import { NewVersionModal } from './NewVersionModal'

const SECRET = 'postgres://shop:do-not-keep-me@db/shop'

const getVariables = vi.fn()
const recommend = vi.fn()
const startSetup = vi.fn()
const upload = vi.fn()
const discard = vi.fn()
const published = vi.fn()

vi.mock('pages/apis/apps', () => ({ getAppVariables: (...args: unknown[]) => getVariables(...args) }))
vi.mock('pages/apis/appSetups', () => ({ startAppSetup: (...args: unknown[]) => startSetup(...args), listOpenAppSetups: () => Promise.resolve([]) }))
vi.mock('pages/apis/builtInPackages', async (importActual) => ({ ...(await importActual<typeof import('pages/apis/builtInPackages')>()), getRecipeRecommendations: (...args: unknown[]) => recommend(...args) }))
vi.mock('./uploadProject', () => ({ projectNameOf: () => 'shop', uploadProject: () => upload(), discardProject: (...args: unknown[]) => discard(...args) }))

const needed = (name: string, over: Partial<PackageVariable> = {}): PackageVariable => ({ name, kind: 'Person', secret: false, buildTime: false, namesLocalhost: false, needsPerson: true, ...over })
const DATABASE = needed('DATABASE_URL', { secret: true })
const stored = (name: string, over: Partial<AppVariable> = {}): AppVariable => ({ name, value: 'x', isSensitive: false, isFromVariablesPage: false, inUse: true, ...over })
const app = (over: Partial<AppDetail> = {}) => ({ projectId: 7, name: 'Shop', slug: 'shop', packageId: 'shop', kind: 'dockerfile', status: 'Online', version: '1.0.0', servers: [], canPublish: true, versions: [{ version: '1.0.0' }], ...over }) as AppDetail
const namedBy = (...variables: PackageVariable[]) => ({ facts: { values: {}, variables } })
const uploaded = (variables: PackageVariable[]) => ({ packageId: 'shop', version: '1.0.1', sha256: 'sha', isNew: true, recommendations: { inspected: true, facts: { values: { 'dockerfile.expose.port': '8080' }, variables }, selection: { candidates: [{ kind: 'dockerfile', score: 1, reasons: [], passesVariables: true }] } } })
const PLAIN: PublishAppCommand = { spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.1', packageSha256: 'sha' }

let close: () => void

function open(variables: PackageVariable[], over: Partial<AppDetail> = {}, steps?: AppSteps, before?: () => void) {
  upload.mockResolvedValue(uploaded(variables))
  const { rerender } = render(<Dialog over={over} steps={steps} isOpen />)
  close = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    rerender(<Dialog over={over} steps={steps} isOpen={false} />)
    rerender(<Dialog over={over} steps={steps} isOpen />)
  }
  before?.()
  pick()
}

const Dialog = ({ over, steps, isOpen }: { over: Partial<AppDetail>; steps?: AppSteps; isOpen: boolean }) => (
  <MemoryRouter><NewVersionModal app={app(over)} toApp={false} spaceId={3} steps={steps} onStepsStale={vi.fn()} open={isOpen} onClose={vi.fn()} onPublished={published} /></MemoryRouter>
)

function pick() {
  const input = screen.getByTestId('app-file-input')
  Object.defineProperty(input, 'files', { value: [new File(['PK'], 'shop.zip')], configurable: true })
  fireEvent.change(input)
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const sent = () => startSetup.mock.lastCall![0] as PublishAppCommand

beforeEach(() => {
  for (const mock of [getVariables, recommend, startSetup, upload, discard, published]) mock.mockReset()
  getVariables.mockResolvedValue({ canEdit: true, items: [] })
  recommend.mockResolvedValue(namedBy())
  startSetup.mockResolvedValue({ id: 12 })
})

afterEach(cleanup)

describe('a new version that needs a variable the app does not have', () => {
  it('waitsForTheValue_AndSendsASecretAsOne_AndKeepsItNowhere', async () => {
    open([{ ...DATABASE, source: { file: '.env.example', line: 3 } }])

    expect(await screen.findByText(/^The new version needs DATABASE_URL, and the app has no value for it yet\./)).toBeInTheDocument()
    expect(screen.getByText(/Named in \.env\.example, line 3\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add a variable/ })).toBeNull()
    expect(startSetup).not.toHaveBeenCalled()

    type('DATABASE_URL', SECRET)
    press('Publish')

    await waitFor(() => expect(published).toHaveBeenCalled())
    expect(sent()).toEqual({ ...PLAIN, variables: [{ name: 'DATABASE_URL', value: SECRET, isSensitive: true }] })
    expect(JSON.stringify(published.mock.lastCall)).not.toContain(SECRET)
    expect(document.body.innerHTML).not.toContain(SECRET)
    expect(screen.queryByLabelText('DATABASE_URL')).toBeNull()
    expect(discard).not.toHaveBeenCalled()
  })

  it('isPublishedWithoutIt_WhenThePersonSaysSo', async () => {
    open([DATABASE, needed('SMTP_HOST')])
    await screen.findByText(/^The new version needs DATABASE_URL and SMTP_HOST, /)
    expect(screen.getByRole('button', { name: 'Publish without DATABASE_URL and SMTP_HOST' })).toBeEnabled()

    type('SMTP_HOST', 'mail')
    press('Publish without DATABASE_URL')

    await waitFor(() => expect(sent()).toEqual({ ...PLAIN, variables: [{ name: 'SMTP_HOST', value: 'mail', isSensitive: false }] }))
  })

  it('withoutAny_SendsNone', async () => {
    open([DATABASE])
    fireEvent.click(await screen.findByRole('button', { name: 'Publish without DATABASE_URL' }))

    await waitFor(() => expect(sent()).toEqual(PLAIN))
  })

  it.each([
    ['one that is stored', DATABASE, [stored('database_url')], []],
    ['one from the Variables page', DATABASE, [stored('DATABASE_URL', { isFromVariablesPage: true })], []],
    ['one that Squid gives', needed('PORT', { kind: 'Platform', needsPerson: false }), [], []],
    ['one read only while it is built', { ...DATABASE, buildTime: true }, [], []],
    ['one it can do without', { ...DATABASE, needsPerson: false }, [], []],
    ['one the version online names too, and runs without', DATABASE, [], [needed('database_url')]],
  ])('isNotAskedAbout: %s', async (_, variable, items, online) => {
    getVariables.mockResolvedValue({ canEdit: true, items })
    recommend.mockResolvedValue(namedBy(...online))
    open([variable])

    await waitFor(() => expect(sent()).toEqual(PLAIN))
  })

  it('comparesWithTheVersionOnline_NotWithTheLastOne', async () => {
    recommend.mockImplementation((_: string, version: string) => Promise.resolve(version === '1.0.0' ? namedBy() : namedBy(DATABASE)))
    open([DATABASE], { versions: [{ version: '1.0.0.9' }, { version: '1.0.0' }] as AppDetail['versions'] })

    expect(await screen.findByLabelText('DATABASE_URL')).toBeInTheDocument()
  })

  it('oneThatOnlyAPartHas_IsAskedAbout', async () => {
    getVariables.mockResolvedValue({ canEdit: true, items: [stored('DATABASE_URL', { part: 'api' })] })
    open([DATABASE])

    expect(await screen.findByLabelText('DATABASE_URL')).toBeInTheDocument()
  })

  it('anAppOfSeveralParts_IsNotAsked', async () => {
    open([DATABASE], { parts: [{ name: 'web', public: true }, { name: 'api' }] })

    await waitFor(() => expect(sent()).toEqual(PLAIN))
    expect(getVariables).not.toHaveBeenCalled()
  })

  it('anAppThatWasNeverDeployed_IsAsked', async () => {
    getVariables.mockResolvedValue({ canEdit: false, items: [] })
    open([DATABASE], { version: null, versions: [] })

    expect(await screen.findByLabelText('DATABASE_URL')).toBeInTheDocument()
  })

  it('aServerWithoutVariables_IsPublishedToAsBefore', async () => {
    getVariables.mockRejectedValue(new ApiError('Not found', 404, 404))
    open([DATABASE])

    await waitFor(() => expect(sent()).toEqual(PLAIN))
  })

  it('oneReadOnlyWhileItIsBuilt_IsNotSaidEither_WhereTheVariablesCannotBeRead', async () => {
    getVariables.mockRejectedValue(new Error('offline'))
    open([{ ...DATABASE, buildTime: true }])

    await waitFor(() => expect(sent()).toEqual(PLAIN))
  })

  it.each([
    ['may not see them', () => getVariables.mockRejectedValue(new ApiError('Forbidden', 403, 403)), undefined, 'The new version needs DATABASE_URL. Squid cannot tell you whether the app has it, so it may miss it.'],
    ['cannot be read', () => getVariables.mockRejectedValue(new Error('offline')), undefined, 'The new version needs DATABASE_URL. Squid cannot tell you whether the app has it, so it may miss it.'],
    ['may not change them', () => getVariables.mockResolvedValue({ canEdit: false, items: [] }), undefined, "The new version needs DATABASE_URL, and the app has no value for it. Somebody who may edit the project's variables can give it."],
    ['manages the steps', () => undefined, { kept: true, sha256: 'steps' } as AppSteps, 'The new version needs DATABASE_URL, and the app has no value for it. You manage the steps of this app, so give it there, in Deploy.'],
  ])('isOnlySaid_AndPublished: %s', async (_, given, steps, text) => {
    given()
    open([DATABASE], {}, steps)

    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByLabelText('DATABASE_URL')).toBeNull()
    press('Publish')
    await waitFor(() => expect(sent()).toEqual(PLAIN))
  })

  it('theNextQuestion_ComesAfterIt_AndTheValueGoesWithBothAnswers', async () => {
    startSetup.mockRejectedValueOnce(new ApiError('refused', 409, 200, { code: 409, fieldErrors: [{ field: 'withoutPackageScripts', message: 'PreDeploy.sh' }] }))
    open([DATABASE])
    await screen.findByLabelText('DATABASE_URL')
    expect(screen.queryByText(/PreDeploy\.sh/)).toBeNull()
    type('DATABASE_URL', SECRET)
    press('Publish')

    expect(await screen.findByText(/PreDeploy\.sh/)).toBeInTheDocument()
    expect(screen.queryByLabelText('DATABASE_URL')).toBeNull()
    expect(discard).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /^Publish without running/ }))

    await waitFor(() => expect(published).toHaveBeenCalled())
    expect(sent()).toEqual({ ...PLAIN, withoutPackageScripts: true, variables: [{ name: 'DATABASE_URL', value: SECRET, isSensitive: true }] })
  })

  it('stepsThatAreMadeAgain_CanHaveTheValue_AndBothAreSent', async () => {
    open([DATABASE], {}, { kept: true, sha256: 'steps' } as AppSteps, () => fireEvent.click(screen.getByRole('checkbox', { name: /Let Squid make them again/ })))
    await screen.findByLabelText('DATABASE_URL')
    type('DATABASE_URL', SECRET)
    press('Publish')

    await waitFor(() => expect(sent()).toEqual({ ...PLAIN, steps: 'replace', stepsSha256: 'steps', variables: [{ name: 'DATABASE_URL', value: SECRET, isSensitive: true }] }))
  })

  it('closed_NothingStays_AndTheUploadIsTakenBack', async () => {
    open([DATABASE])
    await screen.findByLabelText('DATABASE_URL')
    type('DATABASE_URL', SECRET)
    close()

    expect(discard).toHaveBeenCalledTimes(1)
    pick()
    expect(await screen.findByLabelText('DATABASE_URL')).toHaveValue('')
  })

  it('closedWhileItIsLookedUp_AsksNothing_AndPublishesNothing', async () => {
    let answer: (value: unknown) => void = () => undefined
    getVariables.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    open([DATABASE])
    await waitFor(() => expect(getVariables).toHaveBeenCalled())
    close()
    answer({ canEdit: true, items: [] })

    await waitFor(() => expect(discard).toHaveBeenCalledTimes(1))
    expect(screen.queryByLabelText('DATABASE_URL')).toBeNull()
    expect(startSetup).not.toHaveBeenCalled()
  })
})
