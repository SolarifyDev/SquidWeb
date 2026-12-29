import { StrictMode } from 'react'
import { act, fireEvent, render, screen, waitFor, within, cleanup } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { followLive, type FollowLiveRequest, type LiveOutcome } from 'utils/followLive'
import { ApiError } from 'utils/request'
import type { AppDetail, AppDto } from 'pages/apis/apps'
import type { AppSetup } from 'pages/apis/appSetups'
import { NewVersionModal } from './NewVersionModal'
import Apps from './index'
import AppPage from './detail'
import NewApp from './new'
import PublishingPage from './publishing'
import { readTar } from 'pages/packages/tarTestReader'
import { logLines, PUBLISH_PERMISSIONS } from './appsModel'
import { ASK_MS as POLL_INTERVAL_MS } from 'utils/followWork'

let permissions: string[] = []
const listApps = vi.fn()
const getApp = vi.fn()
const listAppServers = vi.fn()
const publishApp = vi.fn()
const goBackTo = vi.fn()
const appSteps = vi.fn()
const push = vi.fn()
const listPackages = vi.fn()
const recommend = vi.fn()
const removeVersion = vi.fn()
const pushToApp = vi.fn()
const takeBack = vi.fn()
const taskDetails = vi.fn()
const mine = vi.fn()
const startSetup = vi.fn()
const getSetup = vi.fn()
const openSetups = vi.fn()
const cancelSetup = vi.fn()

vi.mock('./appsModel', async (importActual) => {
  const actual = await importActual<typeof import('./appsModel')>()
  return { ...actual, logLines: vi.fn(actual.logLines) }
})
vi.mock('contexts/PermissionContext', () => ({ usePermissions: () => ({ loaded: true, permissions, hasPermission: (p: string) => permissions.includes(p) }) }))
vi.mock('contexts/SpaceContext', () => ({ useSpace: () => ({ space: { id: 3, slug: 'Spaces-3', name: 'Default' } }) }))
vi.mock('pages/apis/apps', () => ({
  listApps: () => listApps(),
  getApp: (...args: unknown[]) => getApp(...args),
  listAppServers: () => listAppServers(),
  publishApp: (...args: unknown[]) => publishApp(...args),
  goBackTo: (...args: unknown[]) => goBackTo(...args),
  getAppSteps: (...args: unknown[]) => appSteps(...args),
  pushAppVersion: (...args: unknown[]) => pushToApp(...args),
  deleteAppVersion: (...args: unknown[]) => takeBack(...args),
}))
vi.mock('pages/apis/appSetups', () => ({
  startAppSetup: (...args: unknown[]) => startSetup(...args),
  getAppSetup: (...args: unknown[]) => getSetup(...args),
  listOpenAppSetups: (...args: unknown[]) => openSetups(...args),
  cancelAppSetup: (...args: unknown[]) => cancelSetup(...args),
  appSetupEventsPath: (id: number) => `/v2/apps/setups/${id}/events`,
}))
vi.mock('pages/apis/projectAccess', () => ({ getMyProjectPermissions: (...args: unknown[]) => mine(...args) }))
vi.mock('pages/project-access/ProjectAccess', () => ({ ProjectAccess: ({ projectId, decides, shared, onChanged }: { projectId: number; decides: string; shared?: { text: string } | null; onChanged: () => void }) => <><button type="button" onClick={onChanged}>Access of {projectId}, {decides}</button>{shared?.text}</> }))
vi.mock('pages/project-access/ShareProject', () => ({ ShareButton: ({ projectId, projectName, decides, onShared }: { projectId: number; projectName: string; decides: string; onShared: (change: { text: string }) => void }) => <button type="button" onClick={() => onShared({ text: 'Shared with Ben.' })}>Share {projectId} {projectName}, {decides}</button> }))
vi.mock('pages/apis/serverTask', () => ({ getServerTaskDetails: (...args: unknown[]) => taskDetails(...args), serverTaskEventsPath: (id: number) => `/v2/tasks/${id}/events` }))
vi.mock('utils/followLive', async (importActual) => ({ ...(await importActual<typeof import('utils/followLive')>()), followLive: vi.fn() }))
vi.mock('pages/apis/builtInPackages', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/builtInPackages')>()),
  pushBuiltInPackage: (...args: unknown[]) => push(...args),
  listBuiltInPackages: (...args: unknown[]) => listPackages(...args),
  getRecipeRecommendations: (...args: unknown[]) => recommend(...args),
  deleteBuiltInPackageVersion: (...args: unknown[]) => removeVersion(...args),
}))

const app = (over: Partial<AppDto> = {}): AppDto => ({ projectId: 7, name: 'Shop', slug: 'shop', packageId: 'shop', kind: 'dockerfile', status: 'Online', address: 'http://10.0.0.8:20005', version: '1.0.1', servers: [{ id: 41, name: 'web-1' }], updatedAt: new Date().toISOString(), environmentId: 5, canPublish: true, ...over })
const version = (over: object = {}) => ({ releaseId: 2, deploymentId: 20, taskId: 200, version: '1.0.1', state: 'Success', at: new Date().toISOString(), isOnline: true, canGoBackTo: false, ...over })
const detail = (over: Partial<AppDetail> = {}): AppDetail => ({ ...app(), lastTaskId: 200, versions: [version(), version({ releaseId: 1, deploymentId: 10, version: '1.0.0', isOnline: false, canGoBackTo: true })], ...over })

const line = (n: number, messageText = `line ${n}`) => ({ id: n, sequenceNumber: n, category: 1, messageText, detail: null, source: null, occurredAt: '2026-01-01T00:00:00Z', activityNodeId: 1 })
const task = (state: string, lines: object[] = []) => ({ task: { id: 200, state }, activityLogs: [{ id: 1, parentId: null, name: 'Deploy', status: state === 'Executing' ? 'Running' : state, children: [], logElements: lines }], lastSequenceNumber: lines.length || undefined })
const streamUntilLeft = ({ signal }: FollowLiveRequest) => new Promise<LiveOutcome>((resolve) => { signal.addEventListener('abort', () => resolve('aborted')) })
const send = (name: 'change' | 'finished', data: object) => act(async () => vi.mocked(followLive).mock.lastCall![0].onEvent(name, data))

// On a clock that stands still, time passes only here: enough for an answer that is on its way, and less than any page waits before it asks again.
const ANSWERED_MS = 500

// In steps, because the page draws what came only when a step ends, and may ask for more then.
async function pass(ms: number) {
  for (let left = ms; left > 0; left -= 100) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 100)) })
}

function open(path: string | { pathname: string; state: object }) {
  return render(
    <StrictMode><MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/:spaceId/apps" element={<Apps />} />
        <Route path="/:spaceId/apps/new" element={<NewApp />} />
        <Route path="/:spaceId/apps/publishing/:setupId" element={<PublishingPage />} />
        <Route path="/:spaceId/apps/:projectId" element={<AppPage />} />
      </Routes>
    </MemoryRouter></StrictMode>,
  )
}

async function gunzip(blob: Blob) {
  const stream = blob.stream().pipeThrough(new DecompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)

  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function pick(name = 'My Shop.zip') {
  const input = screen.getByTestId('app-file-input')

  Object.defineProperty(input, 'files', { value: [new File(['PK'], name)], configurable: true })
  fireEvent.change(input)
}

beforeEach(() => {
  const actualLogLines = vi.mocked(logLines).getMockImplementation()!
  vi.resetAllMocks()
  vi.mocked(logLines).mockImplementation(actualLogLines)
  permissions = [...PUBLISH_PERMISSIONS]
  mine.mockRejectedValue(new ApiError('Not found', 404, 404))
  // The released server has no runs: everything else here is how the pages work with it.
  startSetup.mockRejectedValue(new ApiError('Not found', 404, 404))
  openSetups.mockRejectedValue(new ApiError('Not found', 404, 404))
  appSteps.mockRejectedValue(new ApiError('Not found', 404, 404))
  listPackages.mockResolvedValue({ feedId: 1, packages: [], totalCount: 0 })
  push.mockImplementation((_, options) => Promise.resolve({ package: { packageId: options.packageId, version: '1.0.1', sha256: 'sha-uploaded' }, deduplicated: false }))
  recommend.mockResolvedValue({ selection: { candidates: [{ kind: 'dockerfile', score: 80, reasons: [] }] }, facts: { values: { 'dockerfile.expose.port': '3000' } } })
  removeVersion.mockResolvedValue(undefined)
  pushToApp.mockResolvedValue({ package: { packageId: 'shop', version: '1.0.2', sha256: 'sha-uploaded-to-app' }, deduplicated: false })
  takeBack.mockResolvedValue({ deleted: true })
  listAppServers.mockResolvedValue([{ id: 41, name: 'web-1', available: true }, { id: 42, name: 'old', available: false, reason: 'It is turned off' }])
  publishApp.mockResolvedValue({ projectId: 7, environmentId: 5, releaseId: 2, deploymentId: 20, taskId: 200 })
  getApp.mockResolvedValue(detail())
  taskDetails.mockResolvedValue(task('Executing'))
  vi.mocked(followLive).mockImplementation(streamUntilLeft)
})

describe('the https address of an app', () => {
  it.each([
    [{ address: 'https://shop.apps.example.com', state: 'waiting' as const }, 'shop.apps.example.com is being set up. It is shown here once it answers.'],
    [{ address: 'https://shop.apps.example.com', state: 'failed' as const, message: 'Publish it again.' }, 'shop.apps.example.com does not work: Publish it again.'],
    [{ address: 'https://shop.apps.example.com', state: 'ready' as const, message: 'Its certificate ends soon.' }, 'Its certificate ends soon.'],
  ])('IsNotOffered_BeforeItWorks (%#)', async (https, said) => {
    getApp.mockResolvedValue(detail({ https }))
    open('/Spaces-3/apps/7')

    expect(await screen.findByText(said)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', 'http://10.0.0.8:20005')
  })

  it('IsTheAddress_OnceItWorks', async () => {
    getApp.mockResolvedValue(detail({ address: 'https://shop.apps.example.com', https: { address: 'https://shop.apps.example.com', state: 'ready' } }))
    open('/Spaces-3/apps/7')

    expect(await screen.findByRole('link', { name: 'Open' })).toHaveAttribute('href', 'https://shop.apps.example.com')
    expect(screen.queryByText(/being set up|does not work/)).not.toBeInTheDocument()
  })
})

describe('Apps list', () => {
  it('showsEachApp_WithItsStatusAddressAndServer_OrItsProblem', async () => {
    listApps.mockResolvedValue([app(), app({ projectId: 8, name: 'Blog', status: 'NotOnline', version: null, address: null, problem: { code: 'build_failed' } })])
    open('/Spaces-3/apps')

    const shop = await screen.findByRole('link', { name: /Shop/ })

    expect(shop).toHaveAttribute('href', '/Spaces-3/apps/7')
    expect(shop).toHaveTextContent('Online10.0.0.8:20005web-1just now')
    expect(screen.getByRole('link', { name: /Blog/ })).toHaveTextContent('Your app could not be built')

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'blo' } })
    expect(screen.queryByRole('link', { name: /Shop/ })).toBeNull()
  })

  it('anEmptySpace_IsWhereTheFirstAppIsDropped', async () => {
    listApps.mockResolvedValue([])
    open('/Spaces-3/apps')

    expect(await screen.findByRole('heading', { name: 'Publish your first app' })).toBeInTheDocument()
    pick()

    expect(await screen.findByRole('heading', { name: 'Check and publish' })).toBeInTheDocument()
  })

  it('withoutThePermissions_OffersNoPublishing', async () => {
    permissions = permissions.filter((p) => p !== 'DeploymentCreate')
    listApps.mockResolvedValue([])
    open('/Spaces-3/apps')

    expect(await screen.findByText('No apps yet')).toBeInTheDocument()
    expect(screen.queryByTestId('app-drop-zone')).toBeNull()
    expect(screen.queryByRole('button', { name: 'New app' })).toBeNull()
  })

  it('aListThatCannotBeLoaded_IsNotShownAsEmpty', async () => {
    listApps.mockRejectedValue(new ApiError('Squid is restarting', 503))
    open('/Spaces-3/apps')

    expect(await screen.findByText('Squid is restarting')).toBeInTheDocument()
    expect(screen.queryByTestId('app-drop-zone')).toBeNull()
  })
})

describe('New app', () => {
  it('uploadsUnderANameNoPackageHas_ThenPublishesToTheFirstUsableServer', async () => {
    listPackages.mockResolvedValue({ feedId: 1, packages: [{ packageId: 'my-shop' }], totalCount: 1 })
    open('/Spaces-3/apps/new')
    pick()

    expect(await screen.findByLabelText('Name')).toHaveValue('My Shop')
    expect(push.mock.calls[0][1]).toMatchObject({ packageId: 'my-shop-2', spaceId: 3 })
    expect(await screen.findByRole('radio', { name: /web-1/ })).toBeChecked()
    expect(screen.getByRole('radio', { name: /old/ })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))

    await waitFor(() => expect(publishApp).toHaveBeenCalledWith({ spaceId: 3, name: 'My Shop', machineId: 41, packageId: 'my-shop-2', version: '1.0.1', packageSha256: 'sha-uploaded' }))
    expect(await screen.findByText('Shop is online')).toBeInTheDocument()
    expect(removeVersion).not.toHaveBeenCalled()
  })

  it.each(['index.html', 'My Page.HTM'])('aSinglePage_%s_IsUploadedAsAWebsite', async (name) => {
    recommend.mockResolvedValue({ selection: { candidates: [{ kind: 'static-site', score: 80, reasons: [] }] }, facts: { values: {} } })
    open('/Spaces-3/apps/new')
    pick(name)

    expect(await screen.findByText('A ready-made website')).toBeInTheDocument()
    expect((await readTar(await gunzip(push.mock.calls[0][0]))).map((entry) => entry.path)).toEqual(['index.html'])
  })

  it('aFolder_IsSentWithoutItsSecretFiles_AndThePageSaysSo', async () => {
    push.mockReturnValue(new Promise(() => {}))
    open('/Spaces-3/apps/new')
    const files = ['shop/Dockerfile', 'shop/.env'].map((path) => Object.defineProperty(new File(['x'], path), 'webkitRelativePath', { value: path }))
    fireEvent.change(await screen.findByTestId('app-folder-input'), { target: { files } })

    expect(await screen.findByText('Secret files are left out.')).toBeInTheDocument()
    await waitFor(() => expect(push).toHaveBeenCalled())
    expect((await readTar(await gunzip(push.mock.calls[0][0]))).map((entry) => entry.path)).toEqual(['Dockerfile'])
  })

  it('anArchive_IsSentAsItIs_AndThePageSaysSo_AlsoWhileItIsSent', async () => {
    push.mockImplementation((_, { onProgress }) => { onProgress?.(42, 100); return new Promise(() => {}) })
    open('/Spaces-3/apps/new')
    const file = new File(['whatever is in it'], 'shop.zip')
    fireEvent.change(await screen.findByTestId('app-file-input'), { target: { files: [file] } })

    expect(await screen.findByText('Your file is sent as it is, with everything in it. 42% uploaded')).toBeInTheDocument()
    expect(push.mock.calls[0][0]).toBe(file)
    expect(screen.queryByText(/Secret files/)).toBeNull()
  })

  it.each([
    ['notes.pdf', undefined, 'Drop one folder, one .zip or .tar.gz file, or a single .html page.'],
    ['shop.zip', 'The archive is protected with a password, so Squid cannot read it. Pack the project again without a password.', undefined],
  ])('%s_IsRefusedInOneSentence_AndTheDropZoneStays', async (name, refusal, own) => {
    if (refusal) push.mockRejectedValue(new ApiError(refusal, 400))
    open('/Spaces-3/apps/new')
    pick(name)

    expect(await screen.findByRole('alert')).toHaveTextContent((refusal ?? own) as string)
    expect(screen.getByTestId('app-drop-zone')).toBeInTheDocument()
    expect(removeVersion).not.toHaveBeenCalled()
  })

  it('asksForThePort_OnlyWhenTheProjectDoesNotSay', async () => {
    recommend.mockResolvedValue({ selection: { candidates: [{ kind: 'dockerfile', score: 80, reasons: [] }] }, facts: { values: {} } })
    open('/Spaces-3/apps/new')
    pick()

    const port = await screen.findByLabelText('Port')
    await screen.findByRole('radio', { name: /web-1/ })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))

    expect(screen.getByText('Say which port your app listens on.')).toBeInTheDocument()
    expect(publishApp).not.toHaveBeenCalled()

    fireEvent.change(port, { target: { value: '8080' } })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))

    await waitFor(() => expect(publishApp).toHaveBeenCalledWith(expect.objectContaining({ containerPort: 8080 })))
  })

  it('leavingWithoutPublishing_RemovesWhatWasUploaded', async () => {
    const page = open('/Spaces-3/apps/new')
    pick()
    await screen.findByLabelText('Name')
    page.unmount()

    expect(removeVersion).toHaveBeenCalledWith(3, 'my-shop', '1.0.1')
  })

  it('aProjectTheServerWouldRefuse_IsRefusedInItsWords_AndRemoved', async () => {
    recommend.mockResolvedValue({ selection: { candidates: [{ kind: 'static-site', score: 90, reasons: [], problem: 'This is a Vite project without its build.' }] }, facts: { values: {} } })
    open('/Spaces-3/apps/new')
    pick()

    expect((await screen.findByRole('alert')).textContent).toBe('This is a Vite project without its build.')
    expect(removeVersion).toHaveBeenCalledWith(3, 'my-shop', '1.0.1')
  })

  it('aProjectSquidCannotRun_IsRefusedWithWhatToAdd_AndRemoved', async () => {
    recommend.mockResolvedValue({ selection: { candidates: [] }, facts: { values: {} } })
    open('/Spaces-3/apps/new')
    pick()

    expect(await screen.findByRole('alert')).toHaveTextContent('nothing in it that it knows how to run')
    expect(removeVersion).toHaveBeenCalledWith(3, 'my-shop', '1.0.1')
  })

  it('aRefusedPublish_KeepsTheFormAndSaysWhy', async () => {
    publishApp.mockRejectedValue(new ApiError('web-1 cannot be reached', 409))
    open('/Spaces-3/apps/new')
    pick()
    await screen.findByRole('radio', { name: /web-1/ })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))

    expect(await screen.findByText('web-1 cannot be reached')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publish' })).toBeEnabled()
  })
})

describe('App page', () => {
  it('opens the technical log at its end, where the reason stands', async () => {
    const height = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900)

    taskDetails.mockResolvedValue(task('Failed'))
    getApp.mockResolvedValue(detail({ status: 'NeedsAttention', problem: { version: '1.0.2', code: 'exited_at_start', detail: '3' } }))
    open('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Show technical log' }))

    expect(screen.getByRole('log').scrollTop).toBe(900)
    // Once for each of StrictMode's two mounts: a publish that was over before is no reason to read the app again.
    expect(getApp).toHaveBeenCalledTimes(2)
    height.mockRestore()
  })

  it('whilePublishing_ShowsTheSteps_AndNoSecondPublish', async () => {
    getApp.mockResolvedValue(detail({ status: 'Publishing' }))
    open('/Spaces-3/apps/7')

    expect(await screen.findByText('Sending your project to the server')).toBeInTheDocument()
    expect(taskDetails).toHaveBeenCalledWith(200, { tail: 500 })
    expect(screen.getByRole('button', { name: 'Publish new version' })).toBeDisabled()
  })

  it('whilePublishing_FollowsTheTask_AndReadsTheAppOnceMoreWhenItEnds', async () => {
    vi.useFakeTimers()
    try {
      getApp.mockResolvedValue(detail({ status: 'Publishing', address: null }))
      open('/Spaces-3/apps/7')
      await pass(ANSWERED_MS)
      fireEvent.click(screen.getByRole('button', { name: 'Show technical log' }))
      expect(followLive).toHaveBeenCalled()
      const reads = taskDetails.mock.calls.length

      await send('change', { lines: [line(1, 'pulling the image')] })
      expect(screen.getByRole('log')).toHaveTextContent('pulling the image')

      const asked = getApp.mock.calls.length
      getApp.mockResolvedValue(detail())
      await send('finished', { state: { state: 'Success' } })
      await pass(ANSWERED_MS)

      expect(getApp).toHaveBeenCalledTimes(asked + 1)
      expect(screen.getByText('10.0.0.8:20005')).toBeInTheDocument()
      expect(taskDetails).toHaveBeenCalledTimes(reads)
    } finally {
      vi.useRealTimers()
    }
  })

  it('withoutAStream_AsksAsBefore_UntilThePublishIsOver', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(followLive).mockResolvedValue('unavailable')
      getApp.mockResolvedValue(detail({ status: 'NeedsAttention', problem: { version: '1.0.2', code: 'exited_at_start', detail: '3' } }))
      open('/Spaces-3/apps/7')
      await pass(ANSWERED_MS)
      fireEvent.click(screen.getByRole('button', { name: 'Show technical log' }))

      taskDetails.mockResolvedValue(task('Executing', [line(1, 'still building')]))
      await pass(POLL_INTERVAL_MS + ANSWERED_MS)
      expect(screen.getByRole('log')).toHaveTextContent('still building')

      taskDetails.mockResolvedValue(task('Failed', [line(1, 'still building'), line(2, 'it stopped')]))
      await pass(POLL_INTERVAL_MS + ANSWERED_MS)
      expect(screen.getByRole('log')).toHaveTextContent('it stopped')

      const reads = taskDetails.mock.calls.length
      await pass(POLL_INTERVAL_MS * 5)
      expect(taskDetails).toHaveBeenCalledTimes(reads)
    } finally {
      vi.useRealTimers()
    }
  })

  it('whoMayNotReadTheTask_SeesTheStepsAlone_AndItIsNotAskedForAgain', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      taskDetails.mockRejectedValue(new ApiError('no', 403))
      getApp.mockResolvedValue(detail({ status: 'Publishing' }))
      open('/Spaces-3/apps/7')
      await screen.findByText('Sending your project to the server')

      const reads = taskDetails.mock.calls.length
      await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5) })

      expect(taskDetails).toHaveBeenCalledTimes(reads)
      expect(followLive).not.toHaveBeenCalled()
      expect(screen.queryByRole('alert')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('theTechnicalLog_KeepsTheLast500Lines_AndIsPutInOrderOnlyWhileOpen', async () => {
    taskDetails.mockResolvedValue(task('Executing', Array.from({ length: 500 }, (_, n) => line(n + 1))))
    getApp.mockResolvedValue(detail({ status: 'Publishing' }))
    open('/Spaces-3/apps/7')
    const button = await screen.findByRole('button', { name: 'Show technical log' })
    await waitFor(() => expect(followLive).toHaveBeenCalled())

    await send('change', { steps: [{ id: 2, parentId: 1, name: 'Build', status: 'Running', sortOrder: 1 }], lines: [{ ...line(501), activityNodeId: 2 }] })
    expect(logLines).not.toHaveBeenCalled()
    fireEvent.click(button)
    await send('change', { lines: [line(502)] })
    const held = vi.mocked(logLines).mock.lastCall![0]!
    expect(held.activityLogs[0].logElements).toHaveLength(500)

    const shown = screen.getByRole('log').children
    expect(shown).toHaveLength(500)
    expect(shown[0]).toHaveTextContent('line 3')
    expect(shown[499]).toHaveTextContent('line 502')
  })

  it('aFirstPublishThatCouldNotBeBuilt_PointsAtTheStep_WhenSquidWroteTheDockerfile', async () => {
    getApp.mockResolvedValue(detail({ kind: 'build', status: 'NotOnline', version: null, address: null, problem: { code: 'build_failed' }, versions: [] }))
    open('/Spaces-3/apps/7')

    const alert = await screen.findByRole('alert')

    expect(alert).toHaveTextContent('The technical log shows the step that failed.')
    expect(alert).toHaveTextContent('Nothing is online yet.')
  })

  it('aBrokenVersion_SaysWhatHappened_ThatTheOldOneIsOnline_AndLeadsToTheSetting', async () => {
    getApp.mockResolvedValue(detail({ status: 'NeedsAttention', problem: { code: 'port_mismatch', detail: '8080', version: '1.0.2' }, versions: [version({ releaseId: 3, deploymentId: 30, version: '1.0.2', state: 'Failed', isOnline: false, packageSha256: 'sha-stored' }), version()] }))
    open('/Spaces-3/apps/7')

    const alert = await screen.findByRole('alert')

    expect(alert).toHaveTextContent('Version 1.0.2 did not go online: Your app started, but on a different port than expected')
    expect(alert).toHaveTextContent('Version 1.0.1 is still online')

    fireEvent.click(within(alert).getByRole('button', { name: 'Change settings' }))
    fireEvent.change(screen.getByLabelText('Port'), { target: { value: '8080' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save and publish again' }))

    await waitFor(() => expect(publishApp).toHaveBeenCalledWith({ spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.2', packageSha256: 'sha-stored', containerPort: 8080 }))
  })

  it('theVersionsTab_SaysWhereAVersionCameFrom_WhenTheServerKnows', async () => {
    getApp.mockResolvedValue(detail({ versions: [version({ origin: { kind: 'upload', uploadedBy: 'Amy', commit: '0123456789abcdef' } }), version({ releaseId: 1, deploymentId: 10, version: '1.0.0', isOnline: false })] }))
    open('/Spaces-3/apps/7')

    fireEvent.click(await screen.findByRole('tab', { name: /Versions/ }))

    expect(screen.getAllByText(/uploaded by/)).toHaveLength(1)
    expect(screen.getByText(/uploaded by Amy, commit 0123456/)).toBeInTheDocument()
  })

  it('goingBack_AsksFirst_ThenDeploysThatVersion', async () => {
    goBackTo.mockResolvedValue(undefined)
    open('/Spaces-3/apps/7')

    fireEvent.click(await screen.findByRole('button', { name: 'Go back to this' }))
    expect(goBackTo).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Go back' }))

    await waitFor(() => expect(goBackTo).toHaveBeenCalledWith(3, expect.objectContaining({ projectId: 7 }), expect.objectContaining({ releaseId: 1 })))
  })

  it('aNewVersion_IsUploadedToTheAppsOwnPackage_AndPublishedAtOnce', async () => {
    open('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
    pick('anything.zip')

    await waitFor(() => expect(publishApp).toHaveBeenCalledWith({ spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.1', packageSha256: 'sha-uploaded' }))
    expect(push).toHaveBeenCalledTimes(1)
    expect(push.mock.calls[0][1]).toMatchObject({ packageId: 'shop' })
    expect(listPackages).not.toHaveBeenCalled()
  })

  describe('anAppThatTakesItsOwnVersions', () => {
    const start = async () => {
      getApp.mockResolvedValue(detail({ canUpload: true }))
      open('/Spaces-3/apps/7')
      fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
      pick('anything.zip')
    }

    it('isUploadedTo_AndPublished_AlsoBySomebodyWhoMayEditPackages', async () => {
      await start()

      await waitFor(() => expect(publishApp).toHaveBeenCalledWith({ spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.2', packageSha256: 'sha-uploaded-to-app' }))
      expect(pushToApp).toHaveBeenCalledWith(7, expect.any(File), expect.objectContaining({ fileName: 'anything.zip' }))
      expect(push).not.toHaveBeenCalled()
      expect(takeBack).not.toHaveBeenCalled()
    })

    it.each([
      ['could not be published', () => publishApp.mockRejectedValue(new ApiError('The server is off', 409, 409)), 'The server is off'],
      ['must be built first', () => recommend.mockResolvedValue({ selection: { candidates: [{ kind: 'static-site', score: 90, reasons: [], problem: 'This is a Vite project without its build.' }] }, facts: { values: {} } }), 'This is a Vite project without its build.'],
      ['holds nothing Squid can run', () => recommend.mockResolvedValue({ selection: { candidates: [] }, facts: { values: {} } }), 'nothing in it that it knows how to run'],
    ])('takesBackAVersionThat_%s', async (_, goesWrong, said) => {
      goesWrong()
      await start()

      expect(await screen.findByText(new RegExp(said))).toBeInTheDocument()
      expect(takeBack).toHaveBeenCalledWith(7, '1.0.2')
      expect(removeVersion).not.toHaveBeenCalled()
    })

    it('leavesAVersionThatWasThereBefore', async () => {
      pushToApp.mockResolvedValue({ package: { packageId: 'shop', version: '1.0.1' }, deduplicated: true })
      publishApp.mockRejectedValue(new ApiError('The server is off', 409, 409))
      await start()

      expect(await screen.findByText('The server is off')).toBeInTheDocument()
      expect(takeBack).not.toHaveBeenCalled()
    })
  })

  describe('whatIsOffered_FollowsWhatTheyMayDoWithThisApp', () => {
    const NEW_VERSION = PUBLISH_PERMISSIONS.filter((permission) => permission !== 'ProjectCreate' && permission !== 'FeedEdit')
    const onApp = (held: string[], deploysIn: number[] = []) => mine.mockResolvedValue({ projectId: 7, permissions: held.map((permission) => ({ permission, allEnvironments: permission !== 'DeploymentCreate' || deploysIn.length === 0, environmentIds: permission === 'DeploymentCreate' ? deploysIn : [] })), asMember: [] })

    it.each<[string, string[], number[], boolean, boolean]>([
      ['all of it, and making projects nowhere', NEW_VERSION, [], true, true],
      ['deploying where the app runs only', NEW_VERSION, [5], true, true],
      ['deploying elsewhere only', NEW_VERSION, [6], false, false],
      ['deploying alone', ['DeploymentCreate'], [], false, true],
      ['nothing', [], [], false, false],
      ...NEW_VERSION.filter((permission) => permission !== 'DeploymentCreate').map((missing): [string, string[], number[], boolean, boolean] => [`all but ${missing}`, NEW_VERSION.filter((permission) => permission !== missing), [], false, true]),
    ])('%s', async (_, held, deploysIn, publishes, goesBack) => {
      permissions = publishes ? ['FeedEdit'] : [...PUBLISH_PERMISSIONS]
      onApp(held, deploysIn)
      getApp.mockResolvedValue(detail())
      open('/Spaces-3/apps/7')
      await screen.findByRole('tab', { name: 'Settings' })
      await act(async () => {})

      expect(screen.queryByRole('button', { name: 'Publish new version' }) !== null).toBe(publishes)
      expect(screen.queryByRole('button', { name: 'Go back to this' }) !== null).toBe(goesBack)

      fireEvent.click(screen.getByRole('tab', { name: 'Settings' }))
      expect(screen.queryByRole('button', { name: 'Save and publish again' }) !== null).toBe(publishes)
    })

    // The first two are all a server says that takes no versions of an app.
    it.each<[string, string[], Partial<AppDetail>, boolean, string | null]>([
      ['may edit packages', ['FeedEdit'], {}, true, null],
      ['may not', [], {}, false, null],
      ['may not, and the app takes its own', [], { canUpload: true }, true, null],
      ['may edit packages, and the package is used elsewhere', ['FeedEdit'], { uploadRefusal: 'used_elsewhere' }, true, null],
      ['may not, and the package is used elsewhere', [], { uploadRefusal: 'used_elsewhere' }, false, 'You cannot upload a new version here, because the package of Shop is also used elsewhere. Ask a space owner, or anybody who may edit packages in this space.'],
      ['may not, and the app has no package of its own', [], { uploadRefusal: 'no_single_package' }, false, 'You cannot upload a new version here, because Shop has no single package of its own. Ask a space owner, or anybody who may edit packages in this space.'],
    ])('uploading: somebody who %s', async (_, inTheSpace, says, uploads, sentence) => {
      permissions = inTheSpace
      onApp(inTheSpace.length ? NEW_VERSION : [...NEW_VERSION, 'FeedEdit'])
      getApp.mockResolvedValue(detail(says))
      open('/Spaces-3/apps/7')

      expect(await screen.findByRole('button', { name: 'Go back to this' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Publish new version' }) !== null).toBe(uploads)
      expect(screen.queryByText(/You cannot upload/)?.textContent ?? null).toBe(sentence)

      fireEvent.click(screen.getByRole('tab', { name: 'Settings' }))
      expect(screen.getByRole('button', { name: 'Save and publish again' })).toBeInTheDocument()
    })

    it('whoCouldNotPublishIt_IsNotToldAboutUploading', async () => {
      permissions = []
      onApp(['ProcessEdit'])
      getApp.mockResolvedValue(detail({ uploadRefusal: 'used_elsewhere' }))
      open('/Spaces-3/apps/7')
      await screen.findByRole('tab', { name: 'Settings' })
      await act(async () => {})

      expect(screen.queryByText(/You cannot upload/)).toBeNull()
    })

    it('anOlderServer_StillAsksForMakingProjects', async () => {
      permissions = [...NEW_VERSION, 'FeedEdit']
      getApp.mockResolvedValue(detail())
      open('/Spaces-3/apps/7')
      await screen.findByRole('tab', { name: 'Settings' })
      await act(async () => {})

      expect(screen.queryByRole('button', { name: 'Publish new version' })).toBeNull()
    })

    it.each([[[], true], [[5], false]])('anAppThatRunsWhereTheyDoNotSee_TakesARoleForAllEnvironments: deploys in %s', async (deploysIn, publishes) => {
      permissions = ['FeedEdit']
      onApp(NEW_VERSION, deploysIn)
      getApp.mockResolvedValue(detail({ environmentId: null, versions: [] }))
      open('/Spaces-3/apps/7')
      await screen.findByRole('tab', { name: 'Settings' })
      await act(async () => {})

      expect(screen.queryByRole('button', { name: 'Publish new version' }) !== null).toBe(publishes)
    })

    it('nothingIsOffered_BeforeItIsKnown', async () => {
      mine.mockReturnValue(new Promise(() => {}))
      getApp.mockResolvedValue(detail())
      open('/Spaces-3/apps/7')
      await screen.findByRole('tab', { name: 'Settings' })

      expect(screen.queryByRole('button', { name: 'Publish new version' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Go back to this' })).toBeNull()
    })
  })

  it('anAppMadeForKubernetes_OffersNoPublishHere', async () => {
    permissions = [...PUBLISH_PERMISSIONS, 'ProcessView']
    getApp.mockResolvedValue(detail({ canPublish: false, servers: [], address: null }))
    open('/Spaces-3/apps/7')

    expect(await screen.findByRole('link', { name: 'View in Deploy' })).toHaveAttribute('href', '/Spaces-3/projects/shop')
    expect(screen.queryByRole('button', { name: 'Publish new version' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Settings' })).toBeNull()
  })
  it.each([
    ['everywhere', true],
    ['somewhere', false],
  ])('whoDecidesWhoGetsIn_%s_HasTheAccessTab', async (decides, allEnvironments) => {
    mine.mockResolvedValue({ projectId: 7, permissions: [{ permission: 'ProjectAccessEdit', allEnvironments, environmentIds: allEnvironments ? [] : [5] }], asMember: [] })
    getApp.mockResolvedValue(detail())
    open('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('tab', { name: 'Access' }))

    expect(screen.getByText(`Access of 7, ${decides}`)).toBeInTheDocument()
  })

  it('whatIsShared_ShowsOnTheAccessTab_Once', async () => {
    mine.mockResolvedValue({ projectId: 7, permissions: [{ permission: 'ProjectAccessEdit', allEnvironments: true, environmentIds: [] }], asMember: [] })
    getApp.mockResolvedValue(detail())
    open('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByText(/^Share 7 .*, everywhere$/))

    expect(screen.getByRole('tab', { name: 'Access' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Shared with Ben.')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Access of 7, everywhere'))
    expect(screen.queryByText('Shared with Ben.')).toBeNull()
  })

  it('whoGaveAwayTheirRole_IsBackOnTheOverview', async () => {
    mine.mockResolvedValueOnce({ projectId: 7, permissions: [{ permission: 'ProjectAccessEdit', allEnvironments: true, environmentIds: [] }], asMember: [] }).mockResolvedValue({ projectId: 7, permissions: [], asMember: [] })
    getApp.mockResolvedValue(detail())
    render(<MemoryRouter initialEntries={['/Spaces-3/apps/7']}><Routes><Route path="/:spaceId/apps/:projectId" element={<AppPage />} /></Routes></MemoryRouter>)
    fireEvent.click(await screen.findByRole('tab', { name: 'Access' }))
    fireEvent.click(screen.getByText('Access of 7, everywhere'))

    await waitFor(() => expect(screen.queryByRole('tab', { name: 'Access' })).toBeNull())
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Runs on')).toBeInTheDocument()
  })

  it.each([
    ['holds no role for it', () => mine.mockResolvedValue({ projectId: 7, permissions: [{ permission: 'ProjectView', allEnvironments: true, environmentIds: [] }], asMember: [] })],
    ['uses a server that cannot tell', () => mine.mockRejectedValue(new ApiError('Not found', 404, 404))],
  ])('whoever_%s_HasNoAccessTab', async (_, answer) => {
    answer()
    getApp.mockResolvedValue(detail())
    open('/Spaces-3/apps/7')

    expect(await screen.findByRole('tab', { name: 'Versions' })).toBeInTheDocument()
    await waitFor(() => expect(mine).toHaveBeenCalledWith(7, 3))
    await act(async () => {})
    expect(screen.queryByRole('tab', { name: 'Access' })).toBeNull()
  })

  it('someoneWithNothingToDoInDeploy_IsNotSentThere', async () => {
    getApp.mockResolvedValue(detail())
    open('/Spaces-3/apps/7')

    expect(await screen.findByText('Runs on')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'View in Deploy' })).toBeNull()
  })
})

describe('a publish that goes on by itself', () => {
  const items = (prepare: string, deploy = 'Pending', actions: string[] = []) => [{ code: 'prepare', state: prepare, actions: deploy === 'Pending' ? actions : [] }, { code: 'deploy', state: deploy, actions: deploy === 'Pending' ? [] : actions }, { code: 'something_new', state: 'Pending', actions: [] }]
  const setup = (over: object = {}) => ({ id: 12, projectId: null, name: 'Shop', packageId: 'shop', version: '1.0.1', status: 'Running', taskId: null, items: items('Active', 'Pending', ['cancel']), ...over }) as AppSetup
  const deploying = (over: object = {}) => setup({ projectId: 7, status: 'Waiting', taskId: 200, items: items('Done', 'Active', ['cancel']), ...over })
  const setupStreams = () => vi.mocked(followLive).mock.calls.map(([request]) => request).filter((request) => request.path === '/v2/apps/setups/12/events')
  const tellSetup = (state: AppSetup) => act(async () => setupStreams().at(-1)!.onEvent('change', { state }))
  const row = (title: string) => screen.getByText(title).closest('.apps-step')

  beforeEach(() => {
    startSetup.mockResolvedValue(setup())
    getSetup.mockResolvedValue(setup())
    openSetups.mockResolvedValue([])
  })

  // A closed question stays in the document here, because its animation never ends.
  const onPage = (name: string) => screen.queryAllByRole('button', { name, hidden: true }).find((button) => !button.closest('.ant-modal-root'))
  const answerStop = async () => {
    const asked = screen.queryAllByText('Stop publishing Shop?').length
    fireEvent.click(await waitFor(() => { expect(onPage('Stop publishing')).toBeDefined(); return onPage('Stop publishing')! }))
    await waitFor(() => expect(screen.queryAllByText('Stop publishing Shop?').length).toBeGreaterThan(asked))
    expect(cancelSetup).not.toHaveBeenCalled()
    fireEvent.click([...document.querySelectorAll<HTMLElement>('.ant-modal-confirm-btns .ant-btn-primary')].at(-1)!)
  }

  it('aNewApp_IsFollowedToItsEnd_OnAPageOfItsOwn', async () => {
    open('/Spaces-3/apps/new')
    pick()
    await screen.findByRole('radio', { name: /web-1/ })
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))

    expect(await screen.findByRole('heading', { name: 'Publishing Shop' })).toBeInTheDocument()
    expect(startSetup).toHaveBeenCalledWith({ spaceId: 3, name: 'My Shop', machineId: 41, packageId: 'my-shop', version: '1.0.1', packageSha256: 'sha-uploaded' })
    expect(publishApp).not.toHaveBeenCalled()
    expect(row('Getting your app ready')).toHaveAttribute('data-state', 'now')
    expect(row('Putting it online')).toHaveAttribute('data-state', 'wait')
    expect(removeVersion).not.toHaveBeenCalled()

    await waitFor(() => expect(setupStreams()).toHaveLength(1))
    await tellSetup(deploying())
    expect(await screen.findByText('Sending your project to the server')).toBeInTheDocument()
    expect(row('Getting your app ready')).toHaveAttribute('data-state', 'done')
    expect(screen.queryByText('Putting it online')).not.toBeInTheDocument()

    await tellSetup(deploying({ status: 'Succeeded', items: items('Done', 'Done') }))
    expect(await screen.findByText('Shop is online')).toBeInTheDocument()
  })

  it('aDeploymentThatFailed_IsExplainedOnTheAppsPage', async () => {
    getSetup.mockResolvedValue(deploying({ status: 'Failed', resultCode: 'no_answer', items: items('Done', 'Failed') }))
    getApp.mockResolvedValue(detail({ status: 'NeedsAttention', problem: { version: '1.0.1', code: 'no_answer' } }))
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findByText(/Your app started, but did not answer/)).toBeInTheDocument()
  })

  it.each([
    ['refused', 'It cannot be published like this', 'web-1 cannot be reached'],
    ['unexpected_error', 'Something went wrong inside Squid', 'This is not a fault of your app.'],
    ['superseded', 'Somebody published this app meanwhile', 'never publishes over'],
    ['a_code_of_a_newer_server', 'Publishing did not finish', 'web-1 cannot be reached.'],
  ])('aPublishThatEndedBeforeTheServer_SaysWhy: %s', async (resultCode, title, help) => {
    getSetup.mockResolvedValue(setup({ status: 'Failed', resultCode, resultDetail: 'web-1 cannot be reached', items: items('Failed') }))
    open('/Spaces-3/apps/publishing/12')

    const banner = await screen.findByRole('alert')
    expect(banner).toHaveTextContent(title)
    expect(banner).toHaveTextContent(help)
    expect(banner.textContent?.includes('web-1 cannot be reached')).toBe(resultCode === 'refused' || resultCode.startsWith('a_code'))
    expect(screen.queryByRole('button', { name: 'Stop publishing' })).not.toBeInTheDocument()
    expect(setupStreams()).toEqual([])
  })

  const SCRIPTS = 'deploy/PreDeploy.sh, deploy/PostDeploy.sh'
  const refusedForScripts = () => new ApiError('refused', 409, 200, { code: 409, msg: 'refused', data: null, errorKind: 'package_scripts_not_run', fieldErrors: [{ field: 'withoutPackageScripts', message: SCRIPTS }] })
  const question = async () => {
    const alert = await screen.findByText(`Squid Apps does not run ${SCRIPTS}`)
    expect(alert.closest('[role=alert]')).toHaveTextContent('the start command of your Dockerfile')
  }

  describe('scriptsInTheProject', () => {
    const places: Array<[string, () => Promise<void>, object]> = [
      ['a new app', async () => {
        open('/Spaces-3/apps/new')
        pick()
        const publish = await screen.findByRole('button', { name: 'Publish' })
        await waitFor(() => expect(publish).toBeEnabled())
        fireEvent.click(publish)
      }, { machineId: 41, version: '1.0.1' }],
      ['a new version', async () => {
        open('/Spaces-3/apps/7')
        fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
        pick('anything.zip')
      }, { projectId: 7, version: '1.0.1' }],
      ['changed settings', async () => {
        open('/Spaces-3/apps/7')
        fireEvent.click(await screen.findByRole('tab', { name: 'Settings' }))
        fireEvent.change(screen.getByLabelText('Port'), { target: { value: '8081' } })
        fireEvent.click(screen.getByRole('button', { name: 'Save and publish again' }))
      }, { projectId: 7, containerPort: 8081 }],
    ]

    beforeEach(() => {
      getApp.mockResolvedValue(detail())
      startSetup.mockRejectedValueOnce(refusedForScripts())
    })

    it.each(places)('areNamed_AndPublishedWithoutOnlyWhenAsked: %s', async (_, publish, sent) => {
      await publish()
      await question()

      expect(startSetup).toHaveBeenCalledTimes(1)
      expect(startSetup.mock.calls[0][0]).not.toHaveProperty('withoutPackageScripts')

      fireEvent.click(screen.getByRole('button', { name: 'Publish without running them' }))

      await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(2))
      expect(startSetup.mock.calls[1][0]).toEqual({ ...startSetup.mock.calls[0][0], withoutPackageScripts: true })
      expect(startSetup.mock.calls[1][0]).toMatchObject(sent)
      expect(removeVersion).not.toHaveBeenCalled()
    })

    it.each(places)('anotherRefusalAfterwards_IsSaid_WithoutTheQuestion: %s', async (_, publish) => {
      await publish()
      await question()
      startSetup.mockRejectedValueOnce(new ApiError('The server is off', 409, 409))
      fireEvent.click(screen.getByRole('button', { name: 'Publish without running them' }))

      expect(await screen.findByText('The server is off')).toBeInTheDocument()
      expect(screen.queryByText(/Squid Apps does not run/)).toBeNull()
    })

    it('aVersionNobodyDecidedOn_IsRemovedWhenTheDialogIsClosed', async () => {
      await places[1][1]()
      await question()
      expect(removeVersion).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
      await waitFor(() => expect(removeVersion).toHaveBeenCalledTimes(1))
    })

    it('aVersionBeingPublished_IsNotRemovedWhenTheDialogIsClosed', async () => {
      await places[1][1]()
      await question()
      startSetup.mockReturnValueOnce(new Promise(() => {}))
      fireEvent.click(screen.getByRole('button', { name: 'Publish without running them' }))
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))

      await act(async () => {})
      expect(startSetup).toHaveBeenCalledTimes(2)
      expect(removeVersion).not.toHaveBeenCalled()
    })

    it.each([
      ['closed', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
      ['left', () => cleanup()],
    ])('aRefusalThatComesAfterTheDialogWas_RemovesTheVersion_AndAsksNothing: %s', async (how, go) => {
      let refuse: (error: Error) => void = () => {}
      startSetup.mockReset()
      startSetup.mockReturnValueOnce(new Promise((_, reject) => { refuse = reject }))
      await places[1][1]()
      await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(1))

      go()
      await act(async () => refuse(refusedForScripts()))
      await waitFor(() => expect(removeVersion).toHaveBeenCalledTimes(1))

      if (how === 'left') return
      fireEvent.click(screen.getByRole('button', { name: 'Publish new version' }))
      expect(await screen.findByTestId('app-file-input')).toBeInTheDocument()
      expect(screen.queryByText(/Squid Apps does not run/)).toBeNull()
    })

    it('aPortThatIsNone_IsNotPublishedWithoutThemEither', async () => {
      await places[2][1]()
      await question()
      fireEvent.change(screen.getByLabelText('Port'), { target: { value: 'abc' } })
      fireEvent.click(screen.getByRole('button', { name: 'Publish without running them' }))

      await act(async () => {})
      expect(startSetup).toHaveBeenCalledTimes(1)

      fireEvent.change(screen.getByLabelText('Port'), { target: { value: '8082' } })
      fireEvent.click(screen.getByRole('button', { name: 'Publish without running them' }))
      await waitFor(() => expect(startSetup).toHaveBeenLastCalledWith(expect.objectContaining({ containerPort: 8082, withoutPackageScripts: true })))
    })

    it.each([[[], false], [['MachineEdit'], true]])('deployIsOfferedOnlyToWhoMayOpenIt: %s', async (more, offered) => {
      permissions = [...PUBLISH_PERMISSIONS, ...more]
      await places[0][1]()
      await question()

      expect(screen.queryByRole('link', { name: 'Set it up in Deploy' })?.getAttribute('href') ?? null).toBe(offered ? '/Spaces-3/projects' : null)
      expect(screen.queryByText(/Ask a space owner/) === null).toBe(offered)
    })
  })

  it.each([[SCRIPTS, SCRIPTS], [null, 'the scripts in this project']])('aRunThatEndedForScripts_NamesThem: %s', async (resultDetail, named) => {
    getSetup.mockResolvedValue(setup({ status: 'Failed', resultCode: 'package_scripts_not_run', resultDetail, items: items('Failed') }))
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent(`Squid Apps does not run ${named}`)
    expect(screen.queryByRole('button', { name: /Publish without running/ })).toBeNull()
  })

  it.each([['PreDeploy.sh', 'it'], [SCRIPTS, 'them']])('aRunThatEndedForScripts_SaysHowMany: %s', async (resultDetail, word) => {
    getSetup.mockResolvedValue(setup({ status: 'Failed', resultCode: 'package_scripts_not_run', resultDetail, items: items('Failed') }))
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findByRole('alert')).toHaveTextContent(`Squid asks whether to go on without ${word}.`)
  })

  describe('fromARepository', () => {
    const ADDRESS = 'https://github.com/acme/web-shop/tree/main/apps/web'
    const paste = async (address: string, action: string) => {
      fireEvent.change(await screen.findByLabelText('Or publish from a Git repository'), { target: { value: address } })
      fireEvent.click(screen.getByRole('button', { name: action }))
    }
    const startNew = async (path = '/Spaces-3/apps/new') => {
      open(path)
      await paste(`${ADDRESS.replace('://', '://me:pass@')}/?tab=readme#top`, 'Continue')
      const publish = await screen.findByRole('button', { name: 'Publish' })
      await waitFor(() => expect(publish).toBeEnabled())
      return publish
    }

    beforeEach(() => { openSetups.mockResolvedValue([]) })

    it.each([['the page of a new app', '/Spaces-3/apps/new'], ['the first page', '/Spaces-3/apps']])('aNewApp_IsPublishedFromTheAddress_WithoutItsPassword: %s', async (_, path) => {
      listApps.mockResolvedValue([])
      const publish = await startNew(path)

      expect(screen.getByLabelText('Name')).toHaveValue('web-shop')
      expect(document.body.textContent).not.toContain('me:pass')
      fireEvent.click(publish)

      await waitFor(() => expect(startSetup).toHaveBeenCalledWith({ spaceId: 3, name: 'web-shop', machineId: 41, sourceAddress: ADDRESS }))
      expect(push).not.toHaveBeenCalled()
    })

    it('aPort_IsSentOnlyWhenOneIsTyped_AndHasToBeOne', async () => {
      const publish = await startNew()
      fireEvent.click(screen.getByRole('button', { name: 'Show run details' }))
      fireEvent.change(screen.getByLabelText('Port'), { target: { value: 'abc' } })
      fireEvent.click(publish)
      expect(startSetup).not.toHaveBeenCalled()

      fireEvent.change(screen.getByLabelText('Port'), { target: { value: '3000' } })
      fireEvent.click(publish)
      await waitFor(() => expect(startSetup).toHaveBeenCalledWith(expect.objectContaining({ containerPort: 3000 })))
    })

    it.each([[true], [false]])('aNewVersion_IsPublishedFromIt_WhereTheAppTakesItsOwn: %s', async (canUpload) => {
      getApp.mockResolvedValue(detail({ canUpload }))
      open('/Spaces-3/apps/7')
      fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
      await act(async () => {})

      if (!canUpload) return expect(screen.queryByLabelText('Or publish from a Git repository')).toBeNull()

      await paste(ADDRESS, 'Publish')
      await waitFor(() => expect(startSetup).toHaveBeenCalledWith({ spaceId: 3, projectId: 7, sourceAddress: ADDRESS }))
      expect(pushToApp).not.toHaveBeenCalled()
    })

    it('aServerWithoutRuns_IsNotOfferedOne', async () => {
      openSetups.mockRejectedValue(new ApiError('Not found', 404, 404))
      open('/Spaces-3/apps/new')
      await act(async () => {})

      expect(screen.getByTestId('app-drop-zone')).toBeInTheDocument()
      expect(screen.queryByLabelText('Or publish from a Git repository')).toBeNull()
    })

    it('whatIsNoAddress_IsSaidAtOnce', async () => {
      open('/Spaces-3/apps/new')
      await paste('git@github.com:acme/shop.git', 'Continue')

      expect(await screen.findByRole('alert')).toHaveTextContent('Paste the https address of the repository')
    })

    const newVersion = async () => {
      getApp.mockResolvedValue(detail({ canUpload: true }))
      open('/Spaces-3/apps/7')
      fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
      await paste(ADDRESS, 'Publish')
    }

    it.each([['a new app', async () => { fireEvent.click(await startNew()) }], ['a new version', newVersion]])('whatTheServerSaysOfTheAddress_IsShown: %s', async (_, publish) => {
      startSetup.mockRejectedValue(new ApiError('Validation failed', 400, 200, { code: 400, msg: 'Validation failed', fieldErrors: [{ field: 'SourceAddress', message: 'This host is not allowed.' }] }))
      await publish()

      expect(await screen.findByText('This host is not allowed.')).toBeInTheDocument()
    })

    it('aNewVersionThatEndedForScripts_IsPublishedWithoutThem', async () => {
      getSetup.mockResolvedValue(setup({ status: 'Failed', resultCode: 'package_scripts_not_run', resultDetail: SCRIPTS, items: items('Failed') }))
      await newVersion()
      fireEvent.click(await screen.findByRole('button', { name: 'Publish without running them' }))

      await waitFor(() => expect(startSetup).toHaveBeenLastCalledWith({ spaceId: 3, projectId: 7, sourceAddress: ADDRESS, withoutPackageScripts: true }))
    })

    it('anAnswerThatSomethingIsNotThere_IsShown_AndNotTakenForAServerWithoutRuns', async () => {
      startSetup.mockRejectedValue(new ApiError('The server is no longer there', 404, 404))
      fireEvent.click(await startNew())

      expect(await screen.findByText('The server is no longer there')).toBeInTheDocument()
      expect(publishApp).not.toHaveBeenCalled()
    })

    it('whatIsMissingFromIt_IsSaidWhileItGoesOn_AndOnTheAppsPage', async () => {
      const source = { address: ADDRESS, leftOut: ['.env'], leftOutCount: 1, linksLeftOut: ['a', 'b', 'c', 'd', 'e', 'f'], linksLeftOutCount: 60, hasSubmodules: true, usesLfs: false, accessNotKept: true }
      const fetching = [{ code: 'fetch', state: 'Active', actions: ['cancel'] }, ...items('Pending')]
      getSetup.mockResolvedValue(setup({ projectId: 7, version: null, items: fetching, source: { address: ADDRESS } }))
      getApp.mockResolvedValue(detail())
      open('/Spaces-3/apps/publishing/12')

      expect(await screen.findByText('Getting your project from the repository')).toBeInTheDocument()
      expect(screen.getByText('Secret files are left out')).toBeInTheDocument()
      expect(document.body.textContent).not.toMatch(/Version null|Version \./)
      expect(screen.queryByText(/Left out/)).toBeNull()

      const said = ['Left out because it looks like a secret: .env.', 'Left out because they are links to a place outside: a, b, c, d, e, 55 more.', 'The repository has submodules. Their files are missing.', 'Squid could not keep the access token. You will be asked for it again with the next version.']
      await waitFor(() => expect(setupStreams()).toHaveLength(1))
      await tellSetup(deploying({ source }))
      for (const note of said) expect(screen.getByText(note)).toBeInTheDocument()
      expect(screen.queryByText(/Git LFS/)).toBeNull()

      await tellSetup(deploying({ status: 'Succeeded', items: items('Done', 'Done'), source }))
      expect(await screen.findByText('Shop is online')).toBeInTheDocument()
      for (const note of said) expect(screen.getByText(note)).toBeInTheDocument()
    })

    it('aRepositoryThatCannotBeRead_SaysWhy', async () => {
      getSetup.mockResolvedValue(setup({ status: 'Failed', resultCode: 'source_unusable', resultDetail: 'There is no such branch.', items: items('Failed') }))
      open('/Spaces-3/apps/publishing/12')

      expect(await screen.findByRole('alert')).toHaveTextContent('Squid could not get your project from the repositoryThere is no such branch.')
    })

    it('aRunThatEndedForScripts_IsPublishedWithoutThem_WithAllThatWasAskedFor', async () => {
      const publish = await startNew()
      fireEvent.click(screen.getByRole('button', { name: 'Show run details' }))
      fireEvent.change(screen.getByLabelText('Port'), { target: { value: '3000' } })
      getSetup.mockImplementation((id: number) => Promise.resolve(id === 12 ? setup({ status: 'Failed', resultCode: 'package_scripts_not_run', resultDetail: SCRIPTS, items: items('Failed') }) : setup({ id })))
      fireEvent.click(publish)
      await question()

      startSetup.mockResolvedValue(setup({ id: 13 }))
      fireEvent.click(screen.getByRole('button', { name: 'Publish without running them' }))

      await waitFor(() => expect(startSetup).toHaveBeenLastCalledWith({ spaceId: 3, name: 'web-shop', machineId: 41, sourceAddress: ADDRESS, containerPort: 3000, withoutPackageScripts: true }))
      await waitFor(() => expect(getSetup).toHaveBeenLastCalledWith(13))
      expect(await screen.findByText(/You can leave this page/)).toBeInTheDocument()
      expect(screen.queryByText(/Squid Apps does not run/)).toBeNull()
    })
  })

  describe('stepsSomebodyChanged', () => {
    const SHA = 'a'.repeat(64)
    const LATER = 'b'.repeat(64)
    const stepsOf = (over: object = {}) => ({ names: ['Deploy shop'], changed: true, kept: false, sha256: SHA, versionWithThem: null, ...over })
    const ended = (resultDetail: string | null = 'Deploy shop') => setup({ projectId: 7, status: 'Failed', resultCode: 'steps_changed_by_hand', resultDetail, items: items('Failed') })
    const changedSince = () => new ApiError('They changed after somebody agreed.', 409, 200, { code: 409, msg: 'They changed after somebody agreed.', data: null, errorKind: 'steps_changed_by_hand', fieldErrors: [{ field: 'steps', message: 'Deploy shop' }, { field: 'stepsSha256', message: LATER }] })
    const keep = () => screen.queryByRole('button', { name: /^Keep (it|them) and publish$/ })
    const again = () => screen.queryByRole('button', { name: /^Let Squid make (it|them) again$/ })
    // Answered questions stay in the document here, also those of the tests before, so this is the one that is new.
    const askToReplace = async () => {
      const before = screen.queryAllByRole('dialog')
      await waitFor(() => expect(again()).toBeEnabled())
      fireEvent.click(again()!)

      return waitFor(() => {
        const asked = screen.getAllByRole('dialog').find((dialog) => !before.includes(dialog))
        expect(asked).toBeDefined()
        return asked!
      })
    }
    const answer = (asked: HTMLElement, name: string) => fireEvent.click(within(asked).getByRole('button', { name }))

    // Published from the app's page, so what was asked for is known to the page of the run.
    const publishAndEnd = async () => {
      open('/Spaces-3/apps/7')
      fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
      pick('anything.zip')
      await screen.findByText(/^The steps? /)
    }

    beforeEach(() => {
      getApp.mockResolvedValue(detail())
      appSteps.mockResolvedValue(stepsOf())
      startSetup.mockReset()
      startSetup.mockResolvedValueOnce(setup({ projectId: 7 }))
      startSetup.mockResolvedValue(setup({ id: 13, projectId: 7 }))
      getSetup.mockImplementation((id: number) => Promise.resolve(id === 12 ? ended() : setup({ id, projectId: 7 })))
    })

    it('areKept_WhenAPersonSaysSo_WithAllThatWasAskedFor', async () => {
      await publishAndEnd()
      expect(screen.getAllByRole('alert')).toHaveLength(1)
      expect(startSetup.mock.calls[0][0]).not.toHaveProperty('steps')
      fireEvent.click(keep()!)

      await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(2))
      expect(startSetup.mock.calls[1][0]).toEqual({ ...startSetup.mock.calls[0][0], steps: 'keep' })
      expect(await screen.findByText(/You can leave this page/)).toBeInTheDocument()
      expect(screen.queryByText(/not as Squid made/)).toBeNull()
    })

    it('areMadeAgain_OnlyAfterASecondYes_AndOnlyTheOnesShown', async () => {
      await publishAndEnd()
      const asked = await askToReplace()
      expect(asked).toHaveTextContent('Whatever was changed in Deploy shop is lost.')
      expect(startSetup).toHaveBeenCalledTimes(1)
      answer(asked, 'Make them again')

      await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(2))
      expect(startSetup.mock.calls[1][0]).toEqual({ ...startSetup.mock.calls[0][0], steps: 'replace', stepsSha256: SHA })
    })

    it('stay_WhenTheSecondQuestionIsAnsweredWithNo', async () => {
      await publishAndEnd()
      answer(await askToReplace(), 'Not now')
      await act(async () => {})

      expect(startSetup).toHaveBeenCalledTimes(1)
    })

    it('thatChangedMeanwhile_AreReadAnew_BeforeTheyCanBeReplaced', async () => {
      await publishAndEnd()
      await waitFor(() => expect(again()).toBeEnabled())
      startSetup.mockReset()
      startSetup.mockRejectedValueOnce(changedSince())
      startSetup.mockResolvedValue(setup({ id: 13, projectId: 7 }))
      appSteps.mockResolvedValue(stepsOf({ names: ['Deploy shop', 'Notify'], sha256: LATER }))
      answer(await askToReplace(), 'Make them again')

      expect(await screen.findByText('They changed after somebody agreed.')).toBeInTheDocument()
      expect(await screen.findByText('The steps of this app are not as Squid made them: Deploy shop, Notify')).toBeInTheDocument()
      const asked = await askToReplace()
      expect(asked).toHaveTextContent('Whatever was changed in Deploy shop, Notify is lost.')
      answer(asked, 'Make them again')
      await waitFor(() => expect(startSetup).toHaveBeenLastCalledWith(expect.objectContaining({ steps: 'replace', stepsSha256: LATER })))
    })

    it('thatThisVersionCannotUse_AreNotOfferedToBeKeptAgain: said before', async () => {
      getSetup.mockResolvedValue(ended())
      await publishAndEnd()
      fireEvent.click(keep()!)

      expect(await screen.findByText(/It cannot go online with it as it is/)).toBeInTheDocument()
      expect(keep()).toBeNull()
      expect(again()).toBeInTheDocument()
    })

    it.each([
      ['kept for good', stepsOf({ kept: true }), 'Deploy shop', /It cannot go online with it as it is/],
      ['gone', stepsOf({ names: [] }), null, /^The steps Squid made for this app are gone$/],
    ])('thatThisVersionCannotUse_AreNotOfferedToBeKeptAgain: %s', async (_, steps, named, said) => {
      appSteps.mockResolvedValue(steps)
      getSetup.mockResolvedValue(ended(named))
      await publishAndEnd()

      expect(await screen.findByText(said)).toBeInTheDocument()
      expect(keep()).toBeNull()
      expect(again()).toBeEnabled()
    })

    // The server refused because they are other ones by now, which says nothing of keeping these.
    it('thatChangedBeforeTheyWereReplaced_CanStillBeKept', async () => {
      appSteps.mockResolvedValue(stepsOf({ kept: true }))
      getSetup.mockResolvedValue(ended())
      await publishAndEnd()
      await screen.findByText(/It cannot go online with it as it is/)
      await waitFor(() => expect(again()).toBeEnabled())
      answer(await askToReplace(), 'Make them again')

      await waitFor(() => expect(startSetup).toHaveBeenLastCalledWith(expect.objectContaining({ steps: 'replace' })))
      await waitFor(() => {
        expect(screen.queryByText(/It cannot go online with it as it is/)).toBeNull()
        expect(keep()).toBeEnabled()
        expect(again()).toBeEnabled()
      })
    })

    it('thatCannotBeRead_CanOnlyBeKept', async () => {
      appSteps.mockRejectedValue(new ApiError('No', 403, 403))
      await publishAndEnd()

      expect(await screen.findByText(/could not read the steps/)).toBeInTheDocument()
      expect(again()).toBeNull()
      expect(keep()).toBeEnabled()
    })

    it('theVersionThatStillHasThem_IsNamed', async () => {
      appSteps.mockResolvedValue(stepsOf({ versionWithThem: '1.0.0' }))
      await publishAndEnd()

      expect(await screen.findByText(/Version 1\.0\.0 was published with it, so its release still shows it\./)).toBeInTheDocument()
    })

    it('openedElsewhere_SaysWhereItIsAsked_AndOffersNothingItCannotDo', async () => {
      open('/Spaces-3/apps/publishing/12')

      expect(await screen.findByText(/Publish it again, and Squid asks what becomes of it\./)).toBeInTheDocument()
      expect(keep()).toBeNull()
      expect(again()).toBeNull()
    })

    it.each([[[], false], [['MachineEdit'], true]])('deployIsOfferedOnlyToWhoMayOpenIt: %s', async (more, offered) => {
      permissions = [...PUBLISH_PERMISSIONS, ...more]
      open('/Spaces-3/apps/publishing/12')
      await screen.findByText(/not as Squid made it/)
      await act(async () => {})

      expect(screen.queryByRole('link', { name: 'Look at it in Deploy' })?.getAttribute('href') ?? null).toBe(offered ? '/Spaces-3/projects/shop/deployments/process' : null)
    })

    it('bothQuestions_AreAnsweredOneAfterTheOther', async () => {
      getSetup.mockImplementation((id: number) => Promise.resolve(id === 12 ? ended() : setup({ id, projectId: 7, status: 'Failed', resultCode: 'package_scripts_not_run', resultDetail: SCRIPTS, items: items('Failed') })))
      await publishAndEnd()
      fireEvent.click(keep()!)
      await question()
      fireEvent.click(screen.getByRole('button', { name: 'Publish without running them' }))

      await waitFor(() => expect(startSetup).toHaveBeenLastCalledWith({ ...startSetup.mock.calls[0][0], steps: 'keep', withoutPackageScripts: true }))
    })

    describe('theWayBack', () => {
      const CHECK = /Let Squid make them again/
      const openDialog = async () => {
        open('/Spaces-3/apps/7')
        expect(await screen.findByText(/Managed by you/)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Publish new version' }))
      }

      beforeEach(() => appSteps.mockResolvedValue(stepsOf({ kept: true })))

      it.each([[true], [false]])('isOfferedWithANewVersion_AndTakenOnlyWhenTicked: %s', async (ticked) => {
        await openDialog()
        const box = await screen.findByRole('checkbox', { name: CHECK })
        expect(box).not.toBeChecked()
        if (ticked) fireEvent.click(box)
        pick('anything.zip')

        await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(1))
        const sent = startSetup.mock.calls[0][0]
        expect([sent.steps, sent.stepsSha256]).toEqual(ticked ? ['replace', SHA] : [undefined, undefined])
      })

      it('goesAlongWithAnAddress', async () => {
        getApp.mockResolvedValue(detail({ canUpload: true }))
        openSetups.mockResolvedValue([])
        await openDialog()
        fireEvent.click(await screen.findByRole('checkbox', { name: CHECK }))
        fireEvent.change(await screen.findByLabelText('Or publish from a Git repository'), { target: { value: 'https://github.com/acme/shop' } })
        fireEvent.click(screen.getByRole('button', { name: 'Publish' }))

        await waitFor(() => expect(startSetup).toHaveBeenCalledWith({ spaceId: 3, projectId: 7, sourceAddress: 'https://github.com/acme/shop', steps: 'replace', stepsSha256: SHA }))
      })

      it('stepsThatChangedMeanwhile_HaveToBeTickedAgain', async () => {
        await openDialog()
        fireEvent.click(await screen.findByRole('checkbox', { name: CHECK }))
        startSetup.mockReset()
        startSetup.mockRejectedValueOnce(changedSince())
        startSetup.mockResolvedValue(setup({ id: 13 }))
        appSteps.mockResolvedValue(stepsOf({ kept: true, sha256: LATER }))
        pick('anything.zip')

        expect(await screen.findByText('They changed after somebody agreed.')).toBeInTheDocument()
        const box = await screen.findByRole('checkbox', { name: CHECK })
        expect(box).not.toBeChecked()
        fireEvent.click(box)
        pick('anything.zip')
        await waitFor(() => expect(startSetup).toHaveBeenLastCalledWith(expect.objectContaining({ stepsSha256: LATER })))
      })

      it('isNotAskedAboutStepsThatAreGone_WhileTheNewOnesAreRead', async () => {
        await openDialog()
        fireEvent.click(await screen.findByRole('checkbox', { name: CHECK }))
        startSetup.mockReset()
        startSetup.mockRejectedValueOnce(changedSince())
        let read: (steps: object) => void = () => {}
        appSteps.mockReturnValue(new Promise((resolve) => { read = resolve }))
        pick('anything.zip')

        expect(await screen.findByText('They changed after somebody agreed.')).toBeInTheDocument()
        const offered = screen.queryAllByRole('checkbox', { name: CHECK }).length
        // Before anything is compared: a test that fails while something is still being read never ends.
        await act(async () => read(stepsOf({ kept: true, sha256: LATER })))

        expect(offered).toBe(0)
        expect(screen.getByRole('checkbox', { name: CHECK })).not.toBeChecked()
      })

      it('aTick_IsForTheStepsItWasMadeFor_AndNotForThoseReadLater', async () => {
        const dialog = (sha256: string) => <NewVersionModal app={detail()} toApp={false} spaceId={3} steps={stepsOf({ kept: true, sha256 })} onStepsStale={() => {}} open onClose={() => {}} onPublished={() => {}} />
        const page = render(dialog(SHA))
        fireEvent.click(screen.getByRole('checkbox', { name: CHECK }))
        expect(screen.getByRole('checkbox', { name: CHECK })).toBeChecked()

        page.rerender(dialog(LATER))
        expect(screen.getByRole('checkbox', { name: CHECK })).not.toBeChecked()
        pick('anything.zip')

        await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(1))
        expect(startSetup.mock.calls[0][0]).not.toHaveProperty('steps')
      })

      it('aTick_StaysWithItsPublish_WhileAQuestionAboutThatIsOpen', async () => {
        const dialog = (sha256: string) => <NewVersionModal app={detail()} toApp={false} spaceId={3} steps={stepsOf({ kept: true, sha256 })} onStepsStale={() => {}} open onClose={() => {}} onPublished={() => {}} />
        startSetup.mockReset()
        startSetup.mockRejectedValueOnce(new ApiError('refused', 409, 200, { code: 409, fieldErrors: [{ field: 'withoutPackageScripts', message: 'PreDeploy.sh' }] }))
        startSetup.mockResolvedValue(setup({ id: 13 }))
        const page = render(dialog(SHA))
        fireEvent.click(screen.getByRole('checkbox', { name: CHECK }))
        pick('anything.zip')
        const without = await screen.findByRole('button', { name: 'Publish without running it' })
        page.rerender(dialog(LATER))
        fireEvent.click(without)

        await waitFor(() => expect(startSetup).toHaveBeenCalledTimes(2))
        expect(startSetup.mock.calls[1][0]).toMatchObject({ withoutPackageScripts: true, steps: 'replace', stepsSha256: SHA })
      })

      it('isForgottenWhenTheDialogIsClosed', async () => {
        await openDialog()
        fireEvent.click(await screen.findByRole('checkbox', { name: CHECK }))
        fireEvent.click(screen.getByRole('button', { name: 'Close' }))
        fireEvent.click(screen.getByRole('button', { name: 'Publish new version' }))

        await waitFor(() => expect(screen.getByRole('checkbox', { name: CHECK })).not.toBeChecked())
      })
    })

    it.each([['as Squid made them', () => appSteps.mockResolvedValue(stepsOf({ changed: false, sha256: null }))], ['changed, and nobody decided yet', () => {}], ['a server that cannot tell', () => appSteps.mockRejectedValue(new ApiError('Not found', 404, 404))]])('withoutAnyKept_TheAppsPageSaysNothingOfSteps: %s', async (_, given) => {
      given()
      open('/Spaces-3/apps/7')
      fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
      expect(await screen.findByTestId('app-file-input')).toBeInTheDocument()
      await waitFor(() => expect(appSteps).toHaveBeenCalled())

      expect(screen.queryByText(/Managed by you|manage the steps/)).toBeNull()
      expect(screen.queryByRole('checkbox')).toBeNull()
    })

    it('areNotAskedFor_WhereNobodyMayPublish', async () => {
      getApp.mockResolvedValue(detail({ canPublish: false }))
      open('/Spaces-3/apps/7')
      await screen.findByText('Recent versions')
      await act(async () => {})

      expect(appSteps).not.toHaveBeenCalled()
    })
  })

  const ports = (...pairs: Array<[string, string]>) => pairs.map(([from, to]) => ({ code: 'port_mismatch', changed: 'container_port', from, to }))

  it.each([
    ['Succeeded', 'Shop is online'],
    ['Failed', /Your app started, but did not answer/],
  ])('aRepairedPort_IsShownWithBothNumbers_WhileItGoesOn_AndOnTheAppsPage: %s', async (status, told) => {
    getSetup.mockResolvedValue(setup({ projectId: 7, status: 'Queued', repairs: ports(['8080', '4000'], ['4000', '3000']) }))
    getApp.mockResolvedValue(detail(status === 'Failed' ? { status: 'NeedsAttention', problem: { version: '1.0.1', code: 'no_answer' } } : {}))
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findByText('Your app listens on port 3000, not on 8080. Its web address does not change.')).toBeInTheDocument()

    await waitFor(() => expect(setupStreams()).toHaveLength(1))
    await tellSetup(deploying({ status, resultCode: status === 'Failed' ? 'no_answer' : null, items: items('Done', status === 'Failed' ? 'Failed' : 'Done'), repairs: ports(['8080', '4000'], ['4000', '3000']) }))

    expect(await screen.findByText(told)).toBeInTheDocument()
    expect(screen.getByText(/changed the port your app listens on from 8080 to 3000 and published it again/)).toBeInTheDocument()
  })

  it.each([
    ['a server that repairs nothing', undefined],
    ['nothing was repaired', null],
    ['something a newer server repairs', [{ code: 'x', changed: 'y', from: '1', to: '2' }]],
  ])('withoutARepairedPort_NothingIsSaidOfPorts: %s', async (_, repairs) => {
    getSetup.mockResolvedValue(setup({ projectId: 7, repairs }))
    getApp.mockResolvedValue(detail())
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findByText(/You can leave this page/)).toBeInTheDocument()
    expect(screen.queryByText(/another port/)).toBeNull()

    await waitFor(() => expect(setupStreams()).toHaveLength(1))
    await tellSetup(deploying({ status: 'Succeeded', items: items('Done', 'Done'), repairs: repairs as AppSetup['repairs'] }))
    expect(await screen.findByText('Shop is online')).toBeInTheDocument()
    expect(screen.queryByText(/changed the port/)).toBeNull()
  })

  it.each([
    ['1.0.1.1', '1.0.1', 'Published again as 1.0.1.1, with the same files. Version 1.0.1 was published with other settings and stays as it was.'],
    ['1.0.1', undefined, null],
  ])('theSameFilesUnderAnotherVersion_AreSaidWhileItGoesOn_AndOnTheAppsPage: %s', async (version, copiedFrom, told) => {
    getSetup.mockResolvedValue(setup({ projectId: 7, version, copiedFrom }))
    getApp.mockResolvedValue(detail())
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findByText(/You can leave this page/)).toHaveTextContent(told ?? 'Version 1.0.1. You can leave')

    await waitFor(() => expect(setupStreams()).toHaveLength(1))
    await tellSetup(deploying({ status: 'Succeeded', version, copiedFrom, items: items('Done', 'Done') }))

    expect(await screen.findByText('Shop is online')).toBeInTheDocument()
    if (told) expect(screen.getByText(told)).toBeInTheDocument()
    else expect(screen.queryByText(/with the same files/)).toBeNull()
  })

  it.each([
    ['variables', 'was published before without its variables, and stays as it was. Publish a new version.'],
    ['parts', 'was published before with other parts,'],
    ['steps', 'was published before with other steps,'],
    ['something newer', 'was published before with other settings,'],
  ])('aVersionThatCannotGetWhatWasChosen_SaysWhatItIsWithout: %s', async (resultDetail, told) => {
    getSetup.mockResolvedValue(setup({ projectId: 7, status: 'Failed', resultCode: 'release_without_settings', resultDetail, items: items('Failed') }))
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findByRole('alert')).toHaveTextContent(told)
  })

  it('aRepairThatCouldNotBePublished_SaysWhyItFailedBefore_AndNotThatThePortWasChanged', async () => {
    getSetup.mockResolvedValue(setup({ projectId: 7, status: 'Failed', resultCode: 'port_mismatch', resultDetail: '3000', items: items('Failed'), repairs: ports(['8080', '3000']) }))
    open('/Spaces-3/apps/publishing/12')

    const banner = await screen.findByRole('alert')
    expect(banner).toHaveTextContent('Your app is listening on port 3000. Set that port and publish again.')
    expect(screen.queryByText(/another port$|web address/)).toBeNull()
  })

  it('aPausedDeployment_SaysThatItHoldsTheApp_AndLeadsToItsTasks', async () => {
    getSetup.mockResolvedValue(deploying({ items: items('Done', 'NeedsPerson', ['open_task', 'cancel']) }))
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findByText(/Until then no other version of this app can be published/)).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Open its tasks' })).toHaveAttribute('href', '/Spaces-3/projects/shop/tasks')
  })

  it('stopping_AsksFirst_AndShowsHowItEnded', async () => {
    cancelSetup.mockResolvedValue(setup({ status: 'Cancelled' }))
    open('/Spaces-3/apps/publishing/12')
    await screen.findByRole('heading', { name: 'Publishing Shop' })
    getSetup.mockResolvedValue(setup({ status: 'Cancelled', items: items('Cancelled') }))
    await answerStop()

    expect(await screen.findByText('Publishing was stopped')).toBeInTheDocument()
    expect(cancelSetup).toHaveBeenCalledWith(12)
  })

  it('aStopThatTakesLong_SaysSo_WithoutKeepingTheQuestionOpen', async () => {
    let answer: (value: AppSetup) => void = () => {}
    cancelSetup.mockReturnValue(new Promise<AppSetup>((resolve) => { answer = resolve }))
    getSetup.mockResolvedValue(deploying())
    permissions = [...PUBLISH_PERMISSIONS, 'TaskCancel']
    open('/Spaces-3/apps/publishing/12')
    await answerStop()

    await waitFor(() => expect(onPage('Stopping…')).toBeDisabled())
    const streams = setupStreams().length
    getSetup.mockResolvedValue(deploying({ items: items('Done', 'Active') }))
    await act(async () => answer(deploying()))
    expect(await screen.findByText(/It is being stopped/)).toBeInTheDocument()
    expect(onPage('Stopping…')).toBeDisabled()

    // It reads the run again once the stop is accepted, and follows it on a new stream.
    await waitFor(() => expect(setupStreams().length).toBeGreaterThan(streams))
    await tellSetup(deploying({ status: 'Cancelled', items: items('Done', 'Cancelled') }))
    expect(await screen.findByText('Recent versions')).toBeInTheDocument()
  })

  it('aStopThatFails_CanBeTriedAgain', async () => {
    cancelSetup.mockRejectedValue(new ApiError('It is busy.', 409, 409))
    open('/Spaces-3/apps/publishing/12')
    await screen.findByRole('heading', { name: 'Publishing Shop' })
    await answerStop()

    expect(await screen.findByText('It is busy.')).toBeInTheDocument()
    expect(onPage('Stop publishing')).toBeEnabled()
  })

  it('oneStoppedElsewhere_IsNotSaidToCarryOn', async () => {
    getSetup.mockResolvedValue(deploying({ items: items('Done', 'Active') }))
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findByText(/It is about to end/)).toBeInTheDocument()
    expect(screen.queryByText(/carries on/)).not.toBeInTheDocument()
  })

  it('aVersionThatWaits_IsNotShownAsFailed', async () => {
    getApp.mockResolvedValue(detail({ status: 'NeedsAttention', problem: { version: '1.0.1', code: 'waiting' }, versions: detail({}).versions.map((version, i) => ({ ...version, isOnline: false, problem: i === 0 ? { version: version.version, code: 'waiting' } : null })) }))
    open('/Spaces-3/apps/7')

    expect((await screen.findAllByText('Waiting for someone')).length).toBeGreaterThan(0)
    expect(screen.queryByText('Did not go online')).not.toBeInTheDocument()
  })

  it.each([
    ['whileTheAppIsBeingMade', () => setup({ items: items('Active') }), PUBLISH_PERMISSIONS],
    ['aDeploymentWithoutTheRightToCancelTasks', () => deploying(), PUBLISH_PERMISSIONS],
    ['withoutTheRightToDeploy', () => setup(), ['ProjectView']],
  ])('offersNoStop: %s', async (_, running, held) => {
    permissions = [...held]
    getSetup.mockResolvedValue(running())
    open('/Spaces-3/apps/publishing/12')

    await screen.findByRole('heading', { name: 'Publishing Shop' })
    expect(onPage('Stop publishing')).toBeUndefined()
  })

  it('oneThatCannotBeRead_IsNotAskedForAgain', async () => {
    getSetup.mockRejectedValue(new ApiError('Run 12 not found', 404, 404))
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findByText('This publish could not be loaded')).toBeInTheDocument()
    expect(setupStreams()).toEqual([])
  })

  it('withoutAStream_ItIsReadEveryFewSeconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      vi.mocked(followLive).mockResolvedValue('unavailable')
      open('/Spaces-3/apps/publishing/12')
      await screen.findByRole('heading', { name: 'Publishing Shop' })

      getSetup.mockResolvedValue(deploying())
      await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS) })
      expect(await screen.findByText('Sending your project to the server')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('aNewAppWithoutAPageYet_IsFoundAgainInTheList', async () => {
    listApps.mockResolvedValue([])
    openSetups.mockResolvedValue([setup(), deploying({ id: 13, name: 'Has a page' })])
    open('/Spaces-3/apps')

    expect(await screen.findByRole('link', { name: /Shop/ })).toHaveAttribute('href', '/Spaces-3/apps/publishing/12')
    expect(screen.queryByText('Has a page')).not.toBeInTheDocument()
  })

  it('anAppWithAnOpenPublish_OffersNoSecondOne_AndLeadsToIt', async () => {
    openSetups.mockResolvedValue([setup({ projectId: 7, version: '1.0.2' })])
    open('/Spaces-3/apps/7')

    expect(await screen.findByText('Version 1.0.2 is being published')).toBeInTheDocument()
    expect(openSetups).toHaveBeenCalledWith(7)
    expect(screen.getByRole('link', { name: 'See how far it is' })).toHaveAttribute('href', '/Spaces-3/apps/publishing/12')
    expect(screen.getByRole('button', { name: 'Publish new version' })).toBeDisabled()
  })

  it('aNewVersion_IsFollowedOnItsPage', async () => {
    open('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
    pick('shop.zip')

    expect(await screen.findByRole('heading', { name: 'Publishing Shop' })).toBeInTheDocument()
    expect(startSetup).toHaveBeenCalledWith({ spaceId: 3, projectId: 7, packageId: 'shop', version: '1.0.1', packageSha256: 'sha-uploaded' })
    expect(publishApp).not.toHaveBeenCalled()
  })

  it('aNewVersion_HasTheNameOfItsApp_NotOfThePackage', async () => {
    getSetup.mockResolvedValue(setup({ projectId: 7, name: null, packageId: 'shop-2' }))
    open('/Spaces-3/apps/publishing/12')

    expect(await screen.findByRole('heading', { name: 'Publishing Shop' })).toBeInTheDocument()
  })

  it('aStartThatIsRefused_IsNotSentAnotherWay', async () => {
    startSetup.mockRejectedValue(new ApiError('shop is already being published (run 12). Wait until that is over, or cancel it.', 409, 409))
    open('/Spaces-3/apps/7')
    fireEvent.click(await screen.findByRole('button', { name: 'Publish new version' }))
    pick('shop.zip')

    expect(await screen.findByText(/already being published/)).toBeInTheDocument()
    expect(publishApp).not.toHaveBeenCalled()
  })
})
