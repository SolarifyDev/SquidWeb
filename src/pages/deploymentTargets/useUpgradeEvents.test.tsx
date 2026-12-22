import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MachineUpgradeLive } from 'pages/apis/machine'
import type { FollowLiveRequest, LiveOutcome } from 'utils/followLive'
import { HIDDEN_MS, RETRY_STREAM_MS } from 'utils/followWork'
import { ApiError } from 'utils/request'
import MachineUpgradeLogPanel from './MachineUpgradeLogPanel'
import UpgradeEventsTab from './UpgradeEventsTab'
import { useUpgradeEvents } from './useUpgradeEvents'

const getEvents = vi.fn()
const getLog = vi.fn()
const getInfo = vi.fn()
let stream: FollowLiveRequest & { end: (outcome: LiveOutcome) => void }

vi.mock('pages/apis/machine', async (importActual) => ({
  ...(await importActual<typeof import('pages/apis/machine')>()),
  getMachineUpgradeEvents: () => getEvents(),
  getMachineUpgradeLog: () => getLog(),
  getMachineUpgradeInfo: () => getInfo(),
}))
vi.mock('utils/followLive', async (importActual) => ({
  ...(await importActual<typeof import('utils/followLive')>()),
  followLive: (request: FollowLiveRequest) => new Promise<LiveOutcome>((end) => {
    stream = { ...request, end }
    request.signal.addEventListener('abort', () => end('aborted'))
  }),
}))

const item = (kind: string, message: string) => ({ timestamp: '2026-12-22T10:00:00Z', phase: 'A', kind, message })
const push = (live: MachineUpgradeLive) => act(async () => { stream.onEvent('snapshot', live); await vi.advanceTimersByTimeAsync(0) })
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

const hide = (hidden: boolean) => act(async () => {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(0)
})

let hook: ReturnType<typeof useUpgradeEvents>

function Page() {
  hook = useUpgradeEvents(12, false)

  return (
    <>
      <UpgradeEventsTab machineName="web-1" events={hook.events} loading={hook.loading} active={hook.active} stalled={hook.stalled} error={hook.error} legacyFallback={hook.legacyFallback} targetVersion={hook.targetVersion} pollIntervalMs={3000} lastPolledAt={hook.lastPolledAt} pollCount={hook.pollCount} live={hook.liveLog != null} />
      <MachineUpgradeLogPanel machineId={12} active={hook.active} liveLog={hook.liveLog} />
    </>
  )
}

const start = async () => {
  render(<Page />)
  await act(async () => { hook.start(12, '1.9.16'); await vi.advanceTimersByTimeAsync(0) })
}

describe('an agent upgrade, live', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    getEvents.mockReset().mockResolvedValue({ machineId: 12, events: [item('start', 'asked: started')] })
    getInfo.mockReset()
    getLog.mockReset().mockResolvedValue({ machineId: 12, log: 'asked log' })
  })
  afterEach(async () => { await hide(false); vi.useRealTimers() })

  it('showsWhatIsPushedAtOnce_AndAsksForNothingMeanwhile', async () => {
    await start()
    await push({ events: [item('start', 'pushed: started')], log: 'Downloading' })
    getEvents.mockClear()
    getLog.mockClear()

    await push({ events: [item('start', 'pushed: started'), item('method-selected', 'pushed: from the archive')], log: 'Downloading\nUnpacking' })

    expect(screen.getByText('pushed: from the archive')).toBeInTheDocument()
    expect(screen.getByText(/Unpacking/)).toBeInTheDocument()
    expect(screen.queryByText(/Refresh every/)).toBeNull()

    await pass(30_000)
    expect(getEvents).not.toHaveBeenCalled()
    expect(getLog).not.toHaveBeenCalled()
  })

  it.each([
    ['theStepsAreRead', getEvents, { machineId: 12, events: [item('success', 'asked: the upgrade before this one')] }],
    ['theVersionIsRead', getInfo, { currentVersion: '1.9.15' }],
  ])('showsAPushThatArrivesWhile%s_WithoutWaitingForTheNextRead', async (_, read, answer) => {
    let finish = (_: unknown) => {}
    getEvents.mockResolvedValue({ machineId: 12, events: [] })
    read.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    await start()

    await push({ events: [item('start', 'pushed: started')], log: 'Downloading' })
    await act(async () => { finish(answer); await vi.advanceTimersByTimeAsync(0) })

    expect(screen.getByText('pushed: started')).toBeInTheDocument()
    await pass(3_000)
    expect(hook.active).toBe(true)
  })

  it.each([
    ['there is no stream', () => stream.end('unavailable')],
    ['the stream breaks', () => stream.onLost!()],
  ])('asksEveryThreeSeconds_When%s', async (_, lose) => {
    await start()
    await push({ events: [item('start', 'pushed: started')], log: 'Downloading' })
    getEvents.mockClear()
    getLog.mockClear()

    await act(async () => { lose(); await vi.advanceTimersByTimeAsync(0) })
    await pass(9_000)

    expect(getEvents.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(getLog.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(screen.getByText('asked log')).toBeInTheDocument()
    expect(screen.getByText(/Refresh every 3s/)).toBeInTheDocument()
  })

  it('givesTheStreamBackWhileOutOfSight_AndGoesOnWithTheSameUpgrade', async () => {
    await start()
    await push({ events: [item('start', 'pushed: started')], log: 'Downloading' })
    const first = stream
    getEvents.mockClear()

    await hide(true)
    await pass(HIDDEN_MS + 120_000)
    expect(first.signal.aborted).toBe(true)
    expect(getEvents).not.toHaveBeenCalled()
    expect(hook).toMatchObject({ active: true, stalled: false })

    getEvents.mockResolvedValue({ machineId: 12, events: [item('start', 'asked: started'), item('restarting', 'asked: restarting')] })
    await hide(false)
    expect(stream).not.toBe(first)
    expect(screen.getByText('asked: restarting')).toBeInTheDocument()
    expect(hook).toMatchObject({ active: true, stalled: false })
  })

  it('triesTheStreamAgain_AfterAskingForAWhile', async () => {
    await start()
    const first = stream
    await act(async () => { first.end('unavailable') })

    await pass(RETRY_STREAM_MS * 1.3)

    expect(stream).not.toBe(first)
    await push({ events: [item('start', 'pushed: started'), item('restarting', 'pushed: restarting')], log: 'Downloading' })
    expect(screen.getByText('pushed: restarting')).toBeInTheDocument()
  })

  it.each([
    ['goesOn', 'theReadFailsOnce', new ApiError('busy', 503), true, null],
    ['stopsAndSaysSo', 'theTargetMayNotBeReadAnyMore', new ApiError('no', 403), false, /Failed to fetch upgrade events/],
  ])('%s_When%s', async (_, __, failure, active, error) => {
    await start()
    await act(async () => { stream.end('unavailable') })
    getEvents.mockRejectedValueOnce(failure)

    await pass(7_000)

    expect(hook.active).toBe(active)
    if (error) expect(hook.error).toMatch(error)
    else expect(hook.error).toBeNull()
  })

  it('readsOnceMoreAtTheEnd_WhenThereIsNoStream', async () => {
    getEvents.mockResolvedValueOnce({ machineId: 12, events: [item('success', 'asked: done')] })
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValue({ machineId: 12, events: [item('success', 'asked: done'), item('note', 'asked: tidied up')] })
    await start()

    await pass(3_000)

    expect(screen.getByText('asked: tidied up')).toBeInTheDocument()
    expect(hook.active).toBe(false)
  })

  it('leavesTheStream_WhenTheUpgradeIsOver', async () => {
    await start()
    await push({ events: [item('success', 'pushed: done')], log: 'done' })
    expect(stream.signal.aborted).toBe(false)

    await pass(3_000)

    expect(hook.active).toBe(false)
    expect(stream.signal.aborted).toBe(true)
  })
})
