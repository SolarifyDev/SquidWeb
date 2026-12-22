import React from 'react'
import type { MachineUpgradeEventItem } from 'pages/apis/machine'
import { StatusChip } from 'components/listPage/ListPage'
import { UPGRADE_EVENTS_TERMINAL_KINDS, UPGRADE_STAGES, computeStageStates, formatUpgradeEventTime, getUpgradeEventVisual, getUpgradeVerdict, phaseLabel, type StageState } from './upgradeEventsModel'

function UpgradeStepper({ states }: { states: StageState[] }) {
  return (
    <div className="flex items-center gap-1 mb-4">
      {UPGRADE_STAGES.map((stage, i) => {
        const st = states[i]
        const dot = st === 'done' ? '✓' : st === 'failed' ? '✗' : st === 'current' ? '●' : '○'
        const dotColor =
          st === 'done' ? 'text-emerald-600'
            : st === 'failed' ? 'text-rose-600'
            : st === 'current' ? 'text-blue-600'
            : 'text-gray-300'
        const labelColor = st === 'pending' ? 'text-gray-400' : 'text-gray-700'
        return (
          <React.Fragment key={stage}>
            {i > 0 ? (
              <span className={`h-px flex-1 ${states[i - 1] === 'done' ? 'bg-emerald-300' : 'bg-gray-200'}`} />
            ) : null}
            <div className="flex items-center gap-1.5 shrink-0">
              <span className={`text-sm leading-none ${dotColor} ${st === 'current' ? 'animate-pulse' : ''}`}>{dot}</span>
              <span className={`text-xs font-medium ${labelColor}`}>{stage}</span>
            </div>
          </React.Fragment>
        )
      })}
    </div>
  )
}

export interface UpgradeEventsTabProps {
  machineName: string
  events: MachineUpgradeEventItem[]
  loading: boolean
  active: boolean
  stalled: boolean
  error: string | null
  legacyFallback: boolean
  targetVersion: string | null
  pollIntervalMs: number
  lastPolledAt: string | null
  pollCount: number
  /** What is shown is pushed by the server, not asked for every few seconds. */
  live: boolean
}

// The last agent upgrade: verdict banner, stage stepper and the event timeline (live while an upgrade streams).
export default function UpgradeEventsTab({ machineName, events, loading, active, stalled, error, legacyFallback, targetVersion, pollIntervalMs, lastPolledAt, pollCount, live }: UpgradeEventsTabProps) {
  const lastKind = events[events.length - 1]?.kind ?? ''
  const terminal = lastKind ? UPGRADE_EVENTS_TERMINAL_KINDS.has(lastKind) : false
  const verdict = getUpgradeVerdict(events, active, targetVersion)
  // While streaming a new run, the events can still be the PRIOR run (the server
  // returns it until the agent reports the new one). Detect that — verdict is
  // "in progress" yet the events already contain a completed terminal — and hide
  // the stale timeline so it doesn't contradict the banner.
  const staleTimeline =
    active && verdict?.icon === '⟳' && events.some((e) => UPGRADE_EVENTS_TERMINAL_KINDS.has(e.kind))
  const stageStates = computeStageStates(events, active, verdict)
  const hasScopeExec = events.some((e) => e.kind === 'scope-exec')
  const hasPhaseB = events.some((e) => String(e.phase).toUpperCase() === 'B')
  const showRestartGap = active && hasScopeExec && !hasPhaseB && !terminal
  const restartInProgress = active && lastKind === 'restart-start' && !events.some((e) => e.kind === 'healthz-pass')
  const lastPolledText = lastPolledAt ? formatUpgradeEventTime(lastPolledAt) : '--:--:--'
  const pollSeconds = Math.round(pollIntervalMs / 1000)

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="m-0 text-[15px] font-semibold text-slate-900">Agent upgrades</h2>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {active ? <StatusChip tone="info">Streaming</StatusChip> : null}
          {!live && (active || pollCount > 0) ? <StatusChip tone="neutral" dot={false}>Refresh every {pollSeconds}s · Last poll {lastPolledText} · #{pollCount}</StatusChip> : null}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        {!loading && verdict ? (
          <div className={`mb-4 rounded border px-4 py-3 text-sm font-semibold ${verdict.className}`}>
            {verdict.icon} {verdict.text}
          </div>
        ) : null}

        {!loading && events.length > 0 && !staleTimeline ? (
          <UpgradeStepper states={stageStates} />
        ) : null}

        {loading ? (
          <div className="text-sm text-gray-500">Loading upgrade events...</div>
        ) : null}

        {!loading && events.length === 0 ? (
          <div className="text-sm text-gray-500">
            No upgrades have run on this machine yet.
          </div>
        ) : null}

        {!loading && staleTimeline ? (
          <div className="text-sm text-gray-500">
            Waiting for the agent to start reporting this upgrade…
          </div>
        ) : null}

        {!loading && events.length > 0 && !staleTimeline ? (
          <div className="space-y-2">
            <div className="text-sm text-gray-700 mb-3">
              Upgrade timeline for <strong>{machineName}</strong>{targetVersion ? ` (target ${targetVersion})` : ''}:
            </div>
            {events.map((event, index) => {
              const visual = getUpgradeEventVisual(event.kind)
              return (
                <div key={`${event.timestamp}-${event.kind}-${index}`} className="flex items-start gap-3">
                  <span className="w-5 text-center leading-5">{visual.icon}</span>
                  <span className="text-xs text-gray-500 w-16 shrink-0">{formatUpgradeEventTime(event.timestamp)}</span>
                  <span className="text-xs text-gray-500 w-16 shrink-0">[{phaseLabel(event.phase)}]</span>
                  <span className={`text-sm ${visual.textClass}`}>{event.message}</span>
                </div>
              )
            })}
          </div>
        ) : null}

        {showRestartGap ? (
          <div className="mt-4 rounded border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-700">
            Service restarting (Halibut connection re-establishes after restart)…
          </div>
        ) : null}

        {restartInProgress ? (
          <div className="mt-3 rounded border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-700">
            Restarting Tentacle, typically 30-60s…
          </div>
        ) : null}

        {legacyFallback ? (
          <div className="mt-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
            Legacy fallback mode: no live events yet, checking upgrade outcome by version.
          </div>
        ) : null}

        {stalled ? (
          <div className="mt-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
            Upgrade event stream stalled.
          </div>
        ) : null}

        {error ? (
          <div className="mt-4 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </div>
        ) : null}
      </div>
    </div>
  )
}
