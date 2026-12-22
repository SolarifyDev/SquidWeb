import { getMachineUpgradeEvents, machineUpgradeProgressPath, type MachineUpgradeEventItem, type MachineUpgradeLive } from 'pages/apis/machine'
import { followLive } from 'utils/followLive'

export interface UpgradeFeed {
  /** The events as last pushed; asked for while nothing is pushed (an older server, a blocked or broken stream). */
  events: () => Promise<MachineUpgradeEventItem[]>
  /** Waits for the next push, at most this long. */
  next: (ms: number) => Promise<void>
}

/** Follows a target's upgrade until `signal` is aborted. `onLive` gets what is pushed, and null when the page has to ask again. */
export function followUpgrade(machineId: number, signal: AbortSignal, onLive: (live: MachineUpgradeLive | null) => void): UpgradeFeed {
  let held: MachineUpgradeLive | null = null
  let pushed = false
  let wake = () => {}

  const keep = (live: MachineUpgradeLive | null) => {
    if (signal.aborted) return

    held = live
    onLive(live)
    pushed = true
    wake()
  }

  void followLive({ path: machineUpgradeProgressPath(machineId), after: 0, signal, onEvent: (_, data) => keep(data as MachineUpgradeLive), onLost: () => keep(null) }).then(() => keep(null))

  return {
    events: async () => {
      const asked = held ? null : await getMachineUpgradeEvents(machineId)

      // What was pushed meanwhile is newer than the answer.
      return held?.events ?? asked?.events ?? []
    },
    next: async (ms) => {
      if (!pushed) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, ms)
          wake = () => { clearTimeout(timer); resolve() }
        })
      }
      pushed = false
    },
  }
}
