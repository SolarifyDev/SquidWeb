import React from 'react'
import { InputNumber } from 'antd'
import type { MachineConnectivityPolicyDto } from 'pages/apis/machinePolicy'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'
import { CONNECTIVITY_OPTIONS, POLICY_DEFAULTS, clampNonNegativeInt, formatDuration, optionLabel } from '../machinePolicyModel'
import { DurationEditor, PolicySection, RadioOptions, SummaryValue, type PolicySectionProps } from './sectionKit'

type DurationKey = 'connectTimeoutSeconds' | 'retryWaitIntervalSeconds' | 'retryTimeLimitSeconds' | 'pollingRequestQueueTimeoutSeconds'

const DEFAULT_CONNECTIVITY = POLICY_DEFAULTS.machineConnectivityPolicy

const DURATION_SECTIONS: Array<{ key: DurationKey; title: string; subtitle: string }> = [
  { key: 'connectTimeoutSeconds', title: 'Connect Timeout', subtitle: 'How long to wait for a listening Tentacle or SSH target to respond.' },
  { key: 'retryWaitIntervalSeconds', title: 'Retry Wait Interval', subtitle: 'How long to wait between connection attempts.' },
  { key: 'retryTimeLimitSeconds', title: 'Retry Time Limit', subtitle: 'Stop retrying after this long, even if attempts remain.' },
  { key: 'pollingRequestQueueTimeoutSeconds', title: 'Polling Request Queue Timeout', subtitle: 'How long the server waits for a polling Tentacle to collect its next request.' },
]

// How the server reaches targets: what an unavailable target means, timeouts and retries.
export function ConnectivitySections({ draft, patch }: PolicySectionProps) {
  const connectivity = draft.machineConnectivityPolicy
  const set = (value: Partial<MachineConnectivityPolicyDto>) => patch('machineConnectivityPolicy', value)

  return (
    <SectionGroup title="Machine Connectivity">
      <PolicySection title="During Health Checks" subtitle="What happens when a target can't be reached." summary={<SummaryValue text={optionLabel(CONNECTIVITY_OPTIONS, connectivity.machineConnectivityBehavior)} isDefault={connectivity.machineConnectivityBehavior === DEFAULT_CONNECTIVITY.machineConnectivityBehavior} />}>
        <RadioOptions value={connectivity.machineConnectivityBehavior} options={CONNECTIVITY_OPTIONS} onChange={(machineConnectivityBehavior) => set({ machineConnectivityBehavior })} />
      </PolicySection>

      <PolicySection title="Retry Attempts" subtitle="How many times to retry a failed connection." summary={<SummaryValue text={`${connectivity.retryAttempts} attempt${connectivity.retryAttempts === 1 ? '' : 's'}`} isDefault={connectivity.retryAttempts === DEFAULT_CONNECTIVITY.retryAttempts} />}>
        <InputNumber className="w-[120px]" min={0} precision={0} value={connectivity.retryAttempts} aria-label="Retry attempts" onChange={(value) => set({ retryAttempts: clampNonNegativeInt(value) })} />
      </PolicySection>

      {DURATION_SECTIONS.map((section) => <ConnectivityDuration key={section.key} field={section.key} title={section.title} subtitle={section.subtitle} value={connectivity[section.key]} onChange={(value) => set({ [section.key]: value })} />)}
    </SectionGroup>
  )
}

function ConnectivityDuration({ field, title, subtitle, value, onChange }: { field: DurationKey; title: string; subtitle: string; value: number; onChange: (value: number) => void }) {
  const defaultValue = DEFAULT_CONNECTIVITY[field]
  const isDefault = value === defaultValue

  return (
    <PolicySection title={title} subtitle={subtitle} summary={<SummaryValue text={formatDuration(value)} isDefault={isDefault} />}>
      <DurationEditor fields={['hours', 'minutes', 'seconds']} valueSeconds={value} onChange={onChange} />
      {isDefault ? null : <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm mt-2" onClick={() => onChange(defaultValue)}>Reset to default ({formatDuration(defaultValue)})</button>}
    </PolicySection>
  )
}
