import React from 'react'
import { Switch } from 'antd'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'
import { CLEANUP_OPTIONS, POLICY_DEFAULTS, cleanupSummary, formatDuration } from '../machinePolicyModel'
import { DurationEditor, PolicySection, RadioOptions, SummaryValue, type PolicySectionProps } from './sectionKit'

const DEFAULT_RPC = POLICY_DEFAULTS.machineRpcCallRetryPolicy
const DEFAULT_CLEANUP = POLICY_DEFAULTS.machineCleanupPolicy

// Retrying failed Tentacle communication.
export function RecoverySections({ draft, patch }: PolicySectionProps) {
  const rpc = draft.machineRpcCallRetryPolicy

  return (
    <SectionGroup title="Recover from Communication Errors with Tentacle">
      <PolicySection title="Retry Communication" subtitle="Re-attempt failed communication with Tentacle instead of failing straight away." summary={<SummaryValue text={rpc.enabled ? 'Enabled' : 'Disabled'} isDefault={rpc.enabled === DEFAULT_RPC.enabled} />}>
        <label className="inline-flex items-center gap-2 text-[13px] text-slate-700">
          <Switch size="small" checked={rpc.enabled} onChange={(enabled) => patch('machineRpcCallRetryPolicy', { enabled })} />
          Retry failed communication
        </label>
      </PolicySection>

      {rpc.enabled ? (
        <>
          <PolicySection title="During a Deployment or Runbook Run" subtitle="The longest to keep retrying while a deployment or runbook runs." summary={<SummaryValue text={formatDuration(rpc.deploymentRetryDurationSeconds)} isDefault={rpc.deploymentRetryDurationSeconds === DEFAULT_RPC.deploymentRetryDurationSeconds} />}>
            <DurationEditor fields={['minutes', 'seconds']} valueSeconds={rpc.deploymentRetryDurationSeconds} onChange={(deploymentRetryDurationSeconds) => patch('machineRpcCallRetryPolicy', { deploymentRetryDurationSeconds })} />
          </PolicySection>

          <PolicySection title="During a Health Check" subtitle="The longest to keep retrying during a health check." summary={<SummaryValue text={formatDuration(rpc.healthCheckRetryDurationSeconds)} isDefault={rpc.healthCheckRetryDurationSeconds === DEFAULT_RPC.healthCheckRetryDurationSeconds} />}>
            <DurationEditor fields={['minutes', 'seconds']} valueSeconds={rpc.healthCheckRetryDurationSeconds} onChange={(healthCheckRetryDurationSeconds) => patch('machineRpcCallRetryPolicy', { healthCheckRetryDurationSeconds })} />
          </PolicySection>
        </>
      ) : null}
    </SectionGroup>
  )
}

// Deleting targets that stay unavailable.
export function CleanupSections({ draft, patch }: PolicySectionProps) {
  const cleanup = draft.machineCleanupPolicy
  const isDefault = cleanup.deleteMachinesBehavior === DEFAULT_CLEANUP.deleteMachinesBehavior

  return (
    <SectionGroup title="Clean Up Unavailable Targets">
      <PolicySection title="Behavior" subtitle="Whether targets that stay unavailable are deleted automatically." summary={<SummaryValue text={cleanupSummary(draft)} isDefault={isDefault} />}>
        <RadioOptions value={cleanup.deleteMachinesBehavior} options={CLEANUP_OPTIONS} onChange={(deleteMachinesBehavior) => patch('machineCleanupPolicy', { deleteMachinesBehavior })} />

        {cleanup.deleteMachinesBehavior === 'DeleteUnavailableMachines' ? (
          <div className="mt-4">
            <div className="mb-1 text-[13px] font-medium text-slate-700">Delete after being unavailable for</div>
            <DurationEditor fields={['days', 'hours', 'minutes']} valueSeconds={cleanup.deleteMachinesAfterSeconds} onChange={(deleteMachinesAfterSeconds) => patch('machineCleanupPolicy', { deleteMachinesAfterSeconds })} />
          </div>
        ) : null}
      </PolicySection>
    </SectionGroup>
  )
}
