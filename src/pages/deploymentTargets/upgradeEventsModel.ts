import type { MachineUpgradeEventItem } from 'pages/apis/machine'

// Pure logic behind the target's upgrade timeline: terminal outcome, stage progress and display labels.

export const UPGRADE_EVENTS_POLL_INTERVAL_MS = 3_000
export const UPGRADE_EVENTS_STALL_TIMEOUT_MS = 90_000
export const UPGRADE_EVENTS_TERMINAL_KINDS = new Set([
  'success',
  'method-exhausted',
  'restart-fail',
  'healthz-fail',
  'rollback-ok',
  'rollback-fail',
])

export function formatUpgradeEventTime(timestamp: string): string {
  const ts = Date.parse(timestamp)
  if (Number.isNaN(ts)) return timestamp
  return new Date(ts).toLocaleTimeString([], { hour12: false })
}

export function getUpgradeEventVisual(kind: string): { icon: string; textClass: string } {
  if (kind === 'success') return { icon: '✓', textClass: 'text-emerald-700' }
  if (kind === 'baseline-was-fail') return { icon: 'i', textClass: 'text-sky-700' }
  if (kind.endsWith('-fail') || kind === 'method-exhausted' || kind === 'rollback-fail') return { icon: '✗', textClass: 'text-rose-700' }
  if (kind === 'rollback-start') return { icon: '↺', textClass: 'text-rose-700' }
  if (kind === 'rollback-ok') return { icon: '↩', textClass: 'text-amber-700' }
  if (kind === 'healthz-pass') return { icon: '✓', textClass: 'text-slate-700' }

  return { icon: '•', textClass: 'text-slate-700' }
}

// Operator-friendly labels for the upgrade phases. The structured `phase` field
// stays 'A'/'B' (the events-parity data contract); only the display is relabelled
// so the timeline reads in plain language instead of "Phase A/B" jargon.
export function phaseLabel(phase: string): string {
  const p = String(phase).toUpperCase()
  if (p === 'A') return 'Prep'
  if (p === 'B') return 'Install'
  return phase
}

// A run is over with its terminal event, except when it goes back to the previous version after a failure: then that is still to come.
export function isFinishedRun(events: MachineUpgradeEventItem[]): boolean {
  const kinds = events.map((e) => e.kind)
  const terminalAt = kinds.reduce((last, kind, i) => (UPGRADE_EVENTS_TERMINAL_KINDS.has(kind) ? i : last), -1)

  return terminalAt >= 0 && !kinds.includes('rollback-start', terminalAt)
}

// The version a 'success' event reports. The agent writes the success event
// message as "Upgrade to <version> complete", so this lets us tell whether a
// terminal success belongs to the run we're currently watching.
export function successVersionFromEvent(event: MachineUpgradeEventItem | null): string | null {
  const m = /Upgrade to (\S+) complete/.exec(event?.message ?? '')
  return m ? m[1] : null
}

// True once the events list reflects the run we're upgrading TO (rather than the
// prior run the server keeps returning until the agent truncates + reports the
// new run). A terminal success whose version matches the target proves the new
// run finished; otherwise, while streaming, the terminal we see is stale.
export function eventsReflectTargetRun(terminalEvent: MachineUpgradeEventItem | null, targetVersion: string | null): boolean {
  if (!targetVersion) return true
  if (terminalEvent?.kind !== 'success') return false
  return successVersionFromEvent(terminalEvent) === targetVersion
}

// Top-level verdict for the upgrade, derived from the TERMINAL event so the
// operator sees a clear success/failure at a glance instead of having to read
// the timeline. Scans from the end for the terminal kind rather than trusting
// the last event — the script can append a non-terminal 'gc' event after
// 'success', so the terminal outcome isn't always the final line.
export interface UpgradeVerdict {
  icon: string
  text: string
  className: string
}

export function getUpgradeVerdict(events: MachineUpgradeEventItem[], active: boolean, targetVersion: string | null): UpgradeVerdict | null {
  if (events.length === 0) return null

  let terminalEvent: MachineUpgradeEventItem | null = null
  for (let i = events.length - 1; i >= 0; i--) {
    if (UPGRADE_EVENTS_TERMINAL_KINDS.has(events[i].kind)) {
      terminalEvent = events[i]
      break
    }
  }
  const terminalKind = terminalEvent?.kind ?? ''

  // While a NEW upgrade is streaming, the server keeps returning the PRIOR run's
  // events until the agent truncates and reports the new run. A terminal event
  // present in that window is stale (the previous version's outcome), so never
  // surface it as this upgrade's result — show "in progress" until the events
  // reflect the version we're upgrading to.
  if (active && !eventsReflectTargetRun(terminalEvent, targetVersion)) {
    return {
      icon: '⟳',
      text: `Upgrade in progress${targetVersion ? ` to ${targetVersion}` : ''}…`,
      className: 'border-blue-200 bg-blue-50 text-blue-700',
    }
  }

  if (terminalKind === 'success') {
    const onVersion = targetVersion ?? successVersionFromEvent(terminalEvent)
    return {
      icon: '✓',
      text: `Upgrade succeeded${onVersion ? ` — now on ${onVersion}` : ''}.`,
      className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    }
  }

  if (terminalKind === 'rollback-ok') {
    return {
      icon: '↩',
      text: 'Upgrade failed and was rolled back to the previous version.',
      className: 'border-amber-200 bg-amber-50 text-amber-700',
    }
  }

  if (terminalKind.endsWith('-fail') || terminalKind === 'method-exhausted' || terminalKind === 'rollback-fail') {
    const failMsg = terminalEvent?.message ?? ''
    return {
      icon: '✗',
      text: `Upgrade failed${failMsg ? ` — ${failMsg}` : ''}.`,
      className: 'border-rose-200 bg-rose-50 text-rose-700',
    }
  }

  if (active) {
    return {
      icon: '⟳',
      text: `Upgrade in progress${targetVersion ? ` to ${targetVersion}` : ''}…`,
      className: 'border-blue-200 bg-blue-50 text-blue-700',
    }
  }

  return {
    icon: 'ℹ',
    text: 'Last upgrade did not reach a terminal state.',
    className: 'border-gray-200 bg-gray-50 text-gray-600',
  }
}

// Coarse upgrade milestones derived from the structured event kinds, for an
// at-a-glance "where are we" stepper. The granular download / verify / extract
// detail lives in the live raw log below; these are the milestones the events
// expose.
export const UPGRADE_STAGES = ['Download', 'Install', 'Restart', 'Healthy', 'Done'] as const

export function stageIndexForKind(kind: string): number {
  if (kind === 'swapped') return 1
  if (kind === 'restart-start') return 2
  if (kind === 'healthz-pass') return 3
  if (kind === 'success' || kind === 'gc') return 4
  return 0 // start / baseline / disk-precheck / method-selected / scope-exec
}

export type StageState = 'done' | 'current' | 'pending' | 'failed'

export function computeStageStates(events: MachineUpgradeEventItem[], active: boolean, verdict: { icon: string } | null): StageState[] {
  const succeeded = verdict?.icon === '✓'
  const failed = verdict?.icon === '✗' || verdict?.icon === '↩'

  let reached = 0
  for (const e of events) {
    if (!UPGRADE_EVENTS_TERMINAL_KINDS.has(e.kind) || e.kind === 'success') {
      reached = Math.max(reached, stageIndexForKind(e.kind))
    }
  }

  return UPGRADE_STAGES.map((_, i): StageState => {
    if (succeeded) return 'done'
    if (i < reached) return 'done'
    if (i === reached) return failed ? 'failed' : active ? 'current' : 'done'
    return 'pending'
  })
}
