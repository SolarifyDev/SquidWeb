import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import { getMachineUpgradeEvents, getMachineUpgradeInfo, type MachineUpgradeEventItem, type MachineUpgradeLive } from 'pages/apis/machine'
import { whileInSight } from 'utils/followWork'
import { followUpgrade, type UpgradeFeed } from './upgradeFeed'
import { UPGRADE_EVENTS_POLL_INTERVAL_MS, UPGRADE_EVENTS_STALL_TIMEOUT_MS, UPGRADE_EVENTS_TERMINAL_KINDS } from './upgradeEventsModel'

const LEGACY_MAX_DURATION_MS = 5 * 60 * 1000
const LEGACY_CHECK_INTERVAL_MS = 5_000

export interface UpgradeEventsState {
  events: MachineUpgradeEventItem[]
  loading: boolean
  error: string | null
  stalled: boolean
  active: boolean
  legacyFallback: boolean
  targetVersion: string | null
  lastPolledAt: string | null
  pollCount: number
  /** The log as the server pushes it; null while the page has to ask for it. */
  liveLog: string | null
}

const IDLE: UpgradeEventsState = { events: [], loading: false, error: null, stalled: false, active: false, legacyFallback: false, targetVersion: null, lastPolledAt: null, pollCount: 0, liveLog: null }

type Patch = (patch: Partial<UpgradeEventsState> | ((prev: UpgradeEventsState) => Partial<UpgradeEventsState>)) => void

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// One streaming session's bookkeeping, so each poll step stays small.
interface StreamRun {
  machineId: number
  signal: AbortSignal
  feed: UpgradeFeed
  patch: Patch
  targetVersion: () => string | null
  startedAt: number
  lastChangeAt: number
  lastEventCount: number
  firstPoll: boolean
  legacy: boolean
  nextLegacyCheckAt: number
}

function recordPoll(run: StreamRun, events: MachineUpgradeEventItem[]) {
  run.patch((prev) => ({ lastPolledAt: new Date().toISOString(), pollCount: prev.pollCount + 1 }))

  if (events.length !== run.lastEventCount) {
    run.lastEventCount = events.length
    run.lastChangeAt = Date.now()
    run.patch({ events, stalled: false, error: null })
  }

  // No events on the first poll → an agent that doesn't report events: judge the outcome by version instead.
  if (run.firstPoll && events.length === 0) run.legacy = true
  if (events.length > 0) run.legacy = false

  run.firstPoll = false
  run.patch({ legacyFallback: run.legacy, loading: false })
}

async function finishTerminal(run: StreamRun) {
  await sleep(UPGRADE_EVENTS_POLL_INTERVAL_MS)
  if (run.signal.aborted) return

  try {
    run.patch({ events: await run.feed.latest() })
  } catch { /* keep latest known events */ }

  run.patch({ active: false })
}

// Legacy agents: done once the reported version equals the target; give up after five minutes. Returns true when finished.
async function checkLegacyOutcome(run: StreamRun): Promise<boolean> {
  const target = run.targetVersion()
  if (!run.legacy || !target) return false

  if (Date.now() >= run.nextLegacyCheckAt) {
    run.nextLegacyCheckAt = Date.now() + LEGACY_CHECK_INTERVAL_MS
    try {
      const info = await getMachineUpgradeInfo(run.machineId)
      if (String(info.currentVersion ?? '') === String(target)) { run.patch({ legacyFallback: false, stalled: false, error: null, active: false }); return true }
    } catch { /* keep polling as best effort */ }
  }

  if (Date.now() - run.startedAt <= LEGACY_MAX_DURATION_MS) return false

  run.patch({ stalled: true, error: 'Upgrade dispatched — checking outcome timed out', active: false })
  return true
}

function checkStalled(run: StreamRun): boolean {
  if (run.legacy || Date.now() - run.lastChangeAt <= UPGRADE_EVENTS_STALL_TIMEOUT_MS) return false

  run.patch({ stalled: true, error: 'Upgrade event stream stalled — check server logs', active: false })
  return true
}

// One poll; true when the stream is finished.
async function pollOnce(run: StreamRun): Promise<boolean> {
  const events = await run.feed.events()
  recordPoll(run, events)

  const lastKind = events[events.length - 1]?.kind
  if (lastKind && UPGRADE_EVENTS_TERMINAL_KINDS.has(lastKind)) { await finishTerminal(run); return true }

  if (await checkLegacyOutcome(run)) return true
  if (checkStalled(run)) return true

  await run.feed.next(UPGRADE_EVENTS_POLL_INTERVAL_MS)
  return false
}

async function stream(run: StreamRun) {
  while (!run.signal.aborted) {
    try {
      if (await pollOnce(run)) return
    } catch (error: unknown) {
      if (run.signal.aborted) return

      const status = (error as { response?: { status?: number } })?.response?.status
      run.patch({ loading: false, stalled: false, active: false, error: status ? `Failed to fetch upgrade events (${status})` : 'Failed to fetch upgrade events' })
      return
    }
  }
}

// Live upgrade events for a target: streams while an upgrade runs, and loads the last run once when the Events tab opens.
export function useUpgradeEvents(machineId: number | null, eventsTabOpen: boolean) {
  const [state, setState] = useState<UpgradeEventsState>(IDLE)
  const abortRef = useRef<AbortController | null>(null)
  const targetVersionRef = useRef<string | null>(null)
  const snapshotFetchedFor = useRef<number | null>(null)

  const patch: Patch = useCallback((update) => setState((prev) => ({ ...prev, ...(typeof update === 'function' ? update(prev) : update) })), [])

  const stop = useCallback(() => {
    if (!abortRef.current) return

    abortRef.current.abort()
    abortRef.current = null
    patch({ active: false })
  }, [patch])

  const setTargetVersion = useCallback((version: string | null) => {
    targetVersionRef.current = version
    patch({ targetVersion: version })
  }, [patch])

  const start = useCallback((id: number, targetVersion: string | null = null) => {
    stop()

    const controller = new AbortController()
    abortRef.current = controller
    targetVersionRef.current = targetVersion
    setState({ ...IDLE, loading: true, active: true, targetVersion })

    const run = { machineId: id, patch, targetVersion: () => targetVersionRef.current, startedAt: Date.now(), lastChangeAt: Date.now(), lastEventCount: 0, firstPoll: true, legacy: false, nextLegacyCheckAt: 0 }
    const onLive = (live: MachineUpgradeLive | null) => patch({ liveLog: live?.log ?? null })

    // `run` is kept while the page is out of sight, so what it knows of the upgrade goes on.
    void whileInSight(controller.signal, (signal) => stream(Object.assign(run, { signal, feed: followUpgrade(id, signal, onLive) }))).finally(() => controller.abort())
  }, [patch, stop])

  useEffect(() => {
    stop()
    targetVersionRef.current = null
    setState(IDLE)
  }, [machineId, stop])

  useEffect(() => stop, [stop])

  useSnapshotOnOpen(machineId, eventsTabOpen && !state.active, snapshotFetchedFor, patch)

  return { ...state, start, stop, setTargetVersion }
}

// Once per machine, when the Events tab opens with no live stream, show the last recorded upgrade.
function useSnapshotOnOpen(machineId: number | null, shouldLoad: boolean, fetchedFor: MutableRefObject<number | null>, patch: Patch) {
  useEffect(() => {
    if (!shouldLoad || machineId == null || fetchedFor.current === machineId) return

    fetchedFor.current = machineId
    let cancelled = false
    patch({ loading: true })

    getMachineUpgradeEvents(machineId)
      .then((data) => { if (!cancelled) patch({ events: data?.events ?? [] }) })
      .catch(() => { /* the empty state covers "no upgrades yet" */ })
      .finally(() => { if (!cancelled) patch({ loading: false }) })

    return () => { cancelled = true }
  }, [machineId, shouldLoad, fetchedFor, patch])
}
