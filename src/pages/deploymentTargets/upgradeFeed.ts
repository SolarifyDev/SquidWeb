import { getMachineUpgradeEvents, machineUpgradeProgressPath, type MachineUpgradeEventItem, type MachineUpgradeLive } from 'pages/apis/machine'
import { followWork } from 'utils/followWork'

export interface UpgradeFeed {
  /** The events as last pushed or read. Throws when they cannot be read the first time, or may not be read any more. */
  events: () => Promise<MachineUpgradeEventItem[]>
  /** The events as they are now: read again while nothing is pushed. */
  latest: () => Promise<MachineUpgradeEventItem[]>
  /** Waits for the next change, at most this long. */
  next: (ms: number) => Promise<void>
}

/** Follows a target's upgrade until `signal` is aborted. `onLive` gets what is pushed, and null when nothing is pushed any more. */
export function followUpgrade(machineId: number, signal: AbortSignal, onLive: (live: MachineUpgradeLive | null) => void): UpgradeFeed {
  let held: MachineUpgradeEventItem[] | null = null
  let isPushed = false
  let refusal: { error: unknown } | null = null
  let hasNews = false
  let wake = () => {}

  const ask = async () => (await getMachineUpgradeEvents(machineId))?.events ?? []
  const tell = () => {
    hasNews = true
    wake()
  }
  const keep = (events: MachineUpgradeEventItem[]) => {
    held = events
    tell()
  }

  followWork({
    path: machineUpgradeProgressPath(machineId),
    after: () => 0,
    signal,
    ask,
    onAnswer: keep,
    onEvent: (_, data) => {
      const live = data as MachineUpgradeLive
      isPushed = true
      onLive(live)
      keep(live.events)
    },
    onConnection: (connection) => {
      if (connection === 'live') return
      isPushed = false
      onLive(null)
    },
  }).catch((error) => {
    refusal = { error }
    tell()
  })

  const events = async () => {
    if (refusal) throw refusal.error
    // What came meanwhile is newer than the answer.
    const asked = held ?? await ask()
    return held ??= asked
  }

  return {
    events,
    latest: async () => (isPushed ? events() : ask()),
    next: async (ms) => {
      if (!hasNews) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, ms)
          wake = () => { clearTimeout(timer); resolve() }
        })
      }
      hasNews = false
    },
  }
}
