import React, { useState } from 'react'
import type { MachineDto, MachineHealthCheckData, UpgradeInfoResponseData } from 'pages/apis/machine'
import { splitCauseAndOutput, type ConnectionTestResult } from 'pages/apis/connectionTest'
import { ConnectionFailure, ConnectionTestResultView } from 'components/connectionTest/ConnectionTestResultView'
import { StatusDot } from 'components/listPage/ListPage'
import MachineConnectionLogPanel from './MachineConnectionLogPanel'
import { ActionButton } from './targetFormFields'
import { healthTone } from './targetVisuals'
import { formatHealthLastCheckedRelative, getHealthDetailValue, getHealthLastCheckedValue, getHealthStatusValue, type ConnectivityHealthState } from './detailModel'

// The cause comes first in plain language; the raw output the server recorded under it is folded away.
function HealthFailureDetail({ detail, statedCause }: { detail: string; statedCause?: string | null }) {
  const [showOutput, setShowOutput] = useState(false)
  const { cause, output } = splitCauseAndOutput(detail, statedCause)

  return (
    <>
      <div className="mt-1 whitespace-pre-wrap break-words text-[13px] text-rose-800" data-testid="health-failure-cause">{cause}</div>
      {output && (
        <div className="mt-2">
          <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm !px-0 !text-rose-800" onClick={() => setShowOutput((prev) => !prev)}>{showOutput ? 'Hide raw output' : 'Show raw output'}</button>
          {showOutput && <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{output}</pre>}
        </div>
      )}
    </>
  )
}

function HealthSummary({ status, state, detail, lastChecked, statedCause }: { status: string; state: ConnectivityHealthState; detail: string; lastChecked: string; statedCause?: string | null }) {
  if (['Unavailable', 'Unhealthy'].includes(status)) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4" role="alert">
        <div className="flex items-center gap-2 text-[15px] font-semibold text-rose-900"><StatusDot tone={healthTone(state)} />{status}</div>
        <HealthFailureDetail detail={detail} statedCause={statedCause} />
        <div className="mt-2 text-[12.5px] text-rose-700">{lastChecked}</div>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
      <div className="flex items-center gap-2 text-[15px] font-semibold text-slate-900"><StatusDot tone={healthTone(state)} />{status}</div>
      <div className="mt-1 text-[13px] text-slate-600">{detail}</div>
      <div className="mt-2 text-[12.5px] text-slate-500">{lastChecked}</div>
    </div>
  )
}

function TentacleUpgrade({ info, currentVersion, loading, onUpgrade }: { info: UpgradeInfoResponseData; currentVersion: string; loading: boolean; onUpgrade: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4">
      <div className="flex flex-wrap items-center gap-8">
        <div><div className="text-[12.5px] text-slate-500">Current version</div><div className="mt-0.5 font-mono text-[15px] text-slate-800">{currentVersion}</div></div>
        <div><div className="text-[12.5px] text-slate-500">Target version</div><div className="mt-0.5 font-mono text-[15px] text-emerald-700">{info.latestAvailableVersion}</div></div>
      </div>
      <ActionButton variant="primary" busy={loading} busyLabel="Upgrading…" onClick={onUpgrade}>Upgrade to {info.latestAvailableVersion}</ActionButton>
    </div>
  )
}

export interface ConnectivityTabProps {
  machine: MachineDto
  healthCheckData: MachineHealthCheckData | null
  healthState: ConnectivityHealthState
  healthCheckLoading: boolean
  tentacleUpgradeInfo: UpgradeInfoResponseData | null
  tentacleUpgradeInfoLoading: boolean
  tentacleUpgradeLoading: boolean
  onCheckHealth: () => void
  onUpgradeToLatest: () => void
  connectionTestLoading: boolean
  connectionTestResult: ConnectionTestResult | null
  connectionTestError: string | null
  onTestConnection: () => void
}

// Health of the target, a live connection test, the agent upgrade (Tentacles) and the connection log.
export default function ConnectivityTab(props: ConnectivityTabProps) {
  const { machine, healthCheckData, healthState, tentacleUpgradeInfo } = props
  const status = String(getHealthStatusValue(healthCheckData) ?? healthState)
  const detail = getHealthDetailValue(healthCheckData) ?? (healthCheckData ? 'No health check detail available' : 'No health check has been run yet')
  const lastChecked = formatHealthLastCheckedRelative(getHealthLastCheckedValue(healthCheckData))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="m-0 text-[15px] font-semibold text-slate-900">Health</h2>
          <p className="m-0 mt-0.5 text-[13px] text-slate-500">Check health records the result on the target; Test connection also explains why a connection fails.</p>
        </div>
        <div className="flex items-center gap-2">
          <ActionButton variant="secondary" busy={props.connectionTestLoading} busyLabel="Testing…" onClick={props.onTestConnection}>Test connection</ActionButton>
          <ActionButton variant="loud" busy={props.healthCheckLoading} busyLabel="Checking…" onClick={props.onCheckHealth}>Check health</ActionButton>
        </div>
      </div>

      {(props.connectionTestResult || props.connectionTestError) && (
        <div data-testid="target-test-result">
          {props.connectionTestError && <ConnectionFailure title="Test could not run" cause={props.connectionTestError} />}
          {props.connectionTestResult && <ConnectionTestResultView result={props.connectionTestResult} />}
        </div>
      )}

      <HealthSummary status={status} state={healthState} detail={detail} lastChecked={lastChecked} statedCause={healthCheckData?.cause ?? healthCheckData?.Cause} />

      {props.tentacleUpgradeInfoLoading ? <div className="text-[13px] text-slate-500">Checking for a newer agent…</div> : null}
      {tentacleUpgradeInfo?.canUpgrade ? <TentacleUpgrade info={tentacleUpgradeInfo} currentVersion={tentacleUpgradeInfo.currentVersion || machine.agentVersion || 'Unknown'} loading={props.tentacleUpgradeLoading} onUpgrade={props.onUpgradeToLatest} /> : null}

      <MachineConnectionLogPanel machineId={machine.id} />
    </div>
  )
}
