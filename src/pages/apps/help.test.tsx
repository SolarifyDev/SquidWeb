import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from 'utils/request'
import type { AppDetail, PublishAppCommand, PublishHelp } from 'pages/apis/apps'
import type { AppSetup } from 'pages/apis/appSetups'
import AppPage from './detail'
import PublishingPage from './publishing'
import { describeProblem, PROBLEMS, PUBLISH_PERMISSIONS } from './appsModel'
import { ENDS, endOfSetup } from './setups'

let permissions: string[] = []
const getApp = vi.fn()
const listAppServers = vi.fn()
const startSetup = vi.fn()
const getSetup = vi.fn()

vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ loaded: true, permissions, hasPermission: (p: string) => permissions.includes(p) }) }))
vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { id: 3, slug: 'Spaces-3', name: 'Default' } }) }))
vi.mock('pages/apis/apps', () => ({
  listKeptFiles: () => Promise.resolve(null),
  listLeftFiles: () => Promise.resolve(null),
  getApp: (...args: unknown[]) => getApp(...args),
  listAppServers: () => listAppServers(),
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
vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: () => Promise.reject(new ApiError('Not found', 404, 404)) }))
vi.mock('pages/project-access/ProjectAccess', () => ({ ProjectAccess: () => null }))
vi.mock('pages/project-access/ShareProject', () => ({ ShareButton: () => null }))
vi.mock('pages/apis/serverTask', () => ({ getServerTaskDetails: () => new Promise(() => {}), serverTaskEventsPath: () => '' }))
vi.mock('utils/followLive', async (importActual) => ({ ...(await importActual<typeof import('utils/followLive')>()), followLive: vi.fn(() => new Promise(() => {})) }))

const help = (actions: string[], over: Partial<PublishHelp> = {}): PublishHelp => ({ actions, who: 'publisher', ...over })
const NEW_APP: PublishAppCommand = { spaceId: 3, name: 'Shop', machineId: 41, packageId: 'shop', version: '1.0.0', packageSha256: 'sha' }
const NEW_VERSION: PublishAppCommand = { spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.1', packageSha256: 'sha' }
const ended = (over: Partial<AppSetup> = {}): AppSetup => ({ id: 12, projectId: null, name: 'Shop', packageId: 'shop', version: '1.0.0', status: 'Failed', resultCode: 'refused', resultDetail: 'the reason', items: [{ code: 'prepare', state: 'Failed', actions: [] }], ...over })
const version = (over: object = {}) => ({ releaseId: 2, deploymentId: 20, taskId: 200, version: '1.0.1', state: 'Failed', at: new Date().toISOString(), isOnline: false, canGoBackTo: false, packageSha256: 'sha-1', ...over })
const detail = (over: Partial<AppDetail> = {}): AppDetail => ({ projectId: 7, name: 'Shop', slug: 'shop', packageId: 'shop', kind: 'dockerfile', status: 'NeedsAttention', version: '1.0.0', servers: [], canPublish: true, canUpload: true, environmentId: 5, lastTaskId: 200, versions: [version(), version({ releaseId: 1, deploymentId: 10, version: '1.0.0', isOnline: true })], ...over })

const Where = () => {
  const { pathname, state } = useLocation()

  return <output data-testid="where">{JSON.stringify({ pathname, state })}</output>
}

function show(pathname: string, state?: object) {
  render(
    <MemoryRouter initialEntries={[{ pathname, state }]}>
      <Where />
      <Routes>
        <Route path="/:spaceId/apps/new" element={<p>New app page</p>} />
        <Route path="/:spaceId/apps/publishing/:setupId" element={<PublishingPage />} />
        <Route path="/:spaceId/apps/:projectId" element={<AppPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const showRun = (setup: AppSetup, command?: PublishAppCommand) => {
  getSetup.mockImplementation((id: number) => Promise.resolve(id === setup.id ? setup : { ...setup, id, status: 'Running', help: null, resultCode: null }))
  show('/Spaces-3/apps/publishing/12', command ? { command } : undefined)

  return screen.findByRole('alert')
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const offered = () => [...screen.queryAllByRole('button'), ...screen.queryAllByRole('link')].map((element) => element.textContent)

beforeEach(() => {
  vi.clearAllMocks()
  permissions = [...PUBLISH_PERMISSIONS]
  startSetup.mockResolvedValue({ id: 13 })
  getApp.mockResolvedValue(detail())
  listAppServers.mockResolvedValue([{ id: 41, name: 'web-1', available: false, reason: 'It is turned off' }, { id: 42, name: 'web-2', available: true }])
})

// The same list is in the server's PublishHelpTests: whoever adds a code there finds here that it has no words yet.
const CODES = [
  'access_lost', 'agent_too_old', 'app_deleted', 'build_failed', 'build_too_long', 'cancelled', 'docker_unreachable', 'error_status', 'exited_at_start', 'expired', 'interrupted', 'keep_folder_unusable', 'kept_files_gone', 'kept_files_too_large', 'kept_files_unclear', 'localhost_only', 'no_answer', 'no_docker', 'out_of_memory', 'package_scripts_not_run',
  'port_mismatch', 'port_taken', 'public_values_not_confirmed', 'release_without_settings', 'restart_loop', 'server_too_small', 'server_unreachable', 'source_unusable', 'steps_changed_by_hand', 'superseded', 'timed_out', 'unexpected_error', 'unknown', 'waiting',
]
// `unknown` is said as what this page says of any code it does not know.
const WITHOUT_WORDS = ['unknown']

describe('words', () => {
  it('everyCodeOfTheServer_HasWords', () => {
    expect(CODES.filter((code) => !(code in PROBLEMS) && !(code in ENDS))).toEqual(WITHOUT_WORDS)
  })

  it.each([
    ['server', 'It is off. Something has to be done on the server first.'],
    ['administrator', 'It is off. An administrator of this space or of Squid can help.'],
    ['publisher', 'It is off.'],
    ['somebody of a newer server', 'It is off.'],
  ])('aReasonThisPageDoesNotKnow_IsSaidInTheServersWords_AndByWhom: %s', (who, text) => {
    for (const resultCode of ['refused', 'newer_code']) expect(endOfSetup(ended({ resultCode, resultDetail: 'It is off', help: help(['retry'], { who }) }))?.help).toBe(text)
  })

  it('aValueForThePage_IsNotSaidAsASentence', () => {
    expect(endOfSetup(ended({ resultCode: 'newer_code', resultDetail: '3000' }))?.help).toBe('Publish again.')
  })

  it.each([
    [undefined, true],
    [help(['change_field'], { fields: ['healthPath'] }), true],
    [help(['change_field'], { fields: ['keepFolder'] }), true],
    [help(['change_field'], { fields: ['variables'] }), false],
    [help(['new_version'], { fields: ['healthPath'] }), false],
  ])('theSettings_AreOffered_AsTheServerSays_OrAsBeforeWithoutIt: %#', (given, offers) => {
    expect(Boolean(describeProblem({ code: 'no_answer', help: given }).fixInSettings)).toBe(offers)
  })
})

describe('a publish that ended before the server', () => {
  it('publishesTheSameAgain', async () => {
    await showRun(ended({ resultCode: 'expired', help: help(['retry']) }), NEW_APP)
    press('Publish again')

    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/Spaces-3/apps/publishing/13'))
    expect(startSetup.mock.calls).toEqual([[NEW_APP]])
  })

  it('asksForAnotherName_AndPublishesTheRestAsItWas', async () => {
    await showRun(ended({ help: help(['change_field'], { fields: ['name'] }) }), NEW_APP)

    expect(screen.getByLabelText('Name')).toHaveValue('Shop')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' ' } })
    press('Publish again')
    expect(await screen.findByText('Give your app a name.')).toBeInTheDocument()
    expect(startSetup).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Shop 2 ' } })
    press('Publish again')
    await waitFor(() => expect(startSetup.mock.calls).toEqual([[{ ...NEW_APP, name: 'Shop 2' }]]))
  })

  it('offersAnotherServer_WithOneThatWorksChosen', async () => {
    await showRun(ended({ help: help(['change_field', 'retry'], { fields: ['machineId'] }) }), NEW_APP)

    await waitFor(() => expect(screen.getByRole('radio', { name: /web-2/ })).toBeChecked())
    expect(screen.getByRole('radio', { name: /web-1/ })).toBeDisabled()
    press('Publish again')
    await waitFor(() => expect(startSetup.mock.calls).toEqual([[{ ...NEW_APP, machineId: 42 }]]))
  })

  it('withNoOtherServer_ItCanStillBeTriedOnTheSame', async () => {
    listAppServers.mockResolvedValue([{ id: 41, name: 'web-1', available: false, reason: 'It is turned off' }])
    await showRun(ended({ help: help(['change_field', 'retry'], { fields: ['machineId'] }) }), NEW_APP)

    expect(await screen.findByText('It is turned off')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /web-1/ })).toBeChecked()
    press('Publish again')
    await waitFor(() => expect(startSetup.mock.calls).toEqual([[NEW_APP]]))
  })

  it('anAddress_CanBeCorrected_OrSentAgainAsItIs', async () => {
    const command = { spaceId: 3, name: 'Shop', machineId: 41, sourceAddress: 'https://git.example/a/shop' }
    await showRun(ended({ resultCode: 'source_unusable', help: help(['change_field', 'retry'], { fields: ['sourceAddress'] }) }), command)

    expect(screen.getAllByRole('button', { name: 'Publish again' })).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Repository'), { target: { value: 'git@example:a/shop' } })
    press('Publish again')
    expect(await screen.findByText('Use the https address of a public repository.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Repository'), { target: { value: 'https://git.example/a/shop' } })
    press('Publish again')
    await waitFor(() => expect(startSetup.mock.calls).toEqual([[command]]))
  })

  it('aPort_IsSentAsANumber_AndAnEmptyOneNotAtAll', async () => {
    await showRun(ended({ help: help(['change_field'], { fields: ['containerPort'] }) }), { ...NEW_APP, containerPort: 80 })

    fireEvent.change(screen.getByLabelText('Port'), { target: { value: '8080' } })
    press('Publish again')
    await waitFor(() => expect(startSetup.mock.calls[0]).toEqual([{ ...NEW_APP, containerPort: 8080 }]))

    cleanup()
    await showRun(ended({ help: help(['change_field'], { fields: ['containerPort'] }) }), { ...NEW_APP, containerPort: 80 })
    fireEvent.change(screen.getByLabelText('Port'), { target: { value: '' } })
    press('Publish again')
    await waitFor(() => expect(startSetup.mock.calls[1]).toEqual([{ ...NEW_APP, containerPort: undefined }]))
  })

  it.each([
    ['opened elsewhere, where nobody knows what was asked for', ['retry', 'change_field'], ['name'], undefined],
    ['the name of an app that exists', ['change_field'], ['name', 'machineId'], NEW_VERSION],
    ['a field this page cannot ask for', ['change_field'], ['parts'], NEW_APP],
    ['an action of a newer server', ['call_a_friend'], undefined, NEW_APP],
  ])('offersNothingItCannotDo: %s', async (_, actions, fields, command) => {
    await showRun(ended({ help: help(actions, { fields }) }), command)

    expect(offered().filter((name) => name !== 'Apps')).toEqual(['All apps'])
  })

  it('withoutHelp_ItIsAsBefore', async () => {
    await showRun(ended({ projectId: 7, resultCode: 'superseded' }), NEW_VERSION)

    expect(screen.getByRole('alert')).toHaveTextContent('Squid never publishes over the work of somebody else.')
    expect(offered()).toEqual(['Back to the app', 'Open the app'])
  })

  it.each([
    ['a new app', ['new_version'], null, 'Choose the project again'],
    ['an app that is gone', ['new_app'], 7, 'Publish it as a new app'],
  ])('leadsToANewApp_OnlyWhoMayMakeOne: %s', async (_, actions, projectId, name) => {
    await showRun(ended({ projectId, help: help(actions) }))
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/Spaces-3/apps/new')

    cleanup()
    permissions = permissions.filter((permission) => permission !== 'ProjectCreate')
    await showRun(ended({ projectId, help: help(actions) }))
    expect(screen.queryByRole('link', { name })).toBeNull()
  })

  it('leadsToTheUpload_OnTheAppsPage_Once', async () => {
    await showRun(ended({ projectId: 7, help: help(['new_version']) }))
    fireEvent.click(await screen.findByRole('link', { name: 'Publish a fixed version' }))

    expect(await screen.findByText('Publish a new version of Shop')).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('{"pathname":"/Spaces-3/apps/7","state":null}')
  })

  it('whoMayNotUpload_IsNotSentThere', async () => {
    getApp.mockResolvedValue(detail({ canPublish: false }))
    await showRun(ended({ projectId: 7, help: help(['new_version']) }))
    await waitFor(() => expect(getApp).toHaveBeenCalled())

    expect(screen.queryByRole('link', { name: 'Publish a fixed version' })).toBeNull()
  })
})

describe('the app page', () => {
  const failed = (actions: string[], over: object = {}) => detail({ problem: { code: 'out_of_memory', version: '1.0.1', help: help(actions), ...over } })
  const showApp = async (app: AppDetail) => {
    getApp.mockResolvedValue(app)
    show('/Spaces-3/apps/7')

    return screen.findByRole('alert')
  }

  it('publishesTheVersionThatFailedAgain', async () => {
    await showApp(failed(['new_version', 'retry']))
    press('Publish again')

    await waitFor(() => expect(startSetup.mock.calls).toEqual([[{ spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.1', packageSha256: 'sha-1' }]]))
  })

  it('asksAboutScripts_LikeEveryOtherPublish', async () => {
    startSetup.mockRejectedValueOnce(new ApiError('refused', 409, 200, { code: 409, msg: 'refused', data: null, errorKind: 'package_scripts_not_run', fieldErrors: [{ field: 'withoutPackageScripts', message: 'PreDeploy.sh' }] }))
    await showApp(failed(['retry']))
    press('Publish again')
    fireEvent.click(await screen.findByRole('button', { name: 'Publish without running it' }))

    await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(2))
    expect(startSetup.mock.calls[1][0]).toMatchObject({ version: '1.0.1', withoutPackageScripts: true })
  })

  it('opensTheUpload', async () => {
    await showApp(failed(['new_version']))
    press('Publish a fixed version')

    expect(await screen.findByText('Publish a new version of Shop')).toBeInTheDocument()
  })

  it('aServerThatIsAway_IsNothingToPublishAgain', async () => {
    await showApp(failed(['retry'], { code: 'server_unreachable', version: null, help: help(['retry'], { who: 'server' }) }))

    expect(screen.queryByRole('button', { name: 'Publish again' })).toBeNull()
  })

  it('whoMayOnlyLook_IsOfferedNothing', async () => {
    await showApp({ ...failed(['new_version', 'retry', 'change_field'], { help: help(['new_version', 'retry', 'change_field'], { fields: ['containerPort'] }) }), canPublish: false })

    for (const name of ['Publish again', 'Publish a fixed version', 'Change settings']) expect(screen.queryByRole('button', { name })).toBeNull()
  })
})
