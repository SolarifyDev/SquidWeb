import React from 'react'
import { Input } from 'antd'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'
import { HEALTH_CHECK_TYPE_OPTIONS, POLICY_DEFAULTS, SCHEDULE_OPTIONS, SCRIPT_RUN_TYPE_OPTIONS, getScriptPolicy, optionLabel, scheduleSummary, withScriptPolicy, withScriptRunType, type ScriptSyntax } from '../machinePolicyModel'
import { DurationEditor, FieldError, PolicySection, RadioOptions, SummaryValue, type PolicySectionProps } from './sectionKit'

const DEFAULT_HEALTH = POLICY_DEFAULTS.machineHealthCheckPolicy

// Schedule, check type and the per-shell scripts.
export function HealthCheckSections(props: PolicySectionProps) {
  const health = props.draft.machineHealthCheckPolicy

  return (
    <SectionGroup title="Health Checks">
      <ScheduleSection {...props} />

      <PolicySection title="Health Check Type" subtitle="What a health check does on each target." summary={<SummaryValue text={optionLabel(HEALTH_CHECK_TYPE_OPTIONS, health.healthCheckType)} isDefault={health.healthCheckType === DEFAULT_HEALTH.healthCheckType} />}>
        <RadioOptions value={health.healthCheckType} options={HEALTH_CHECK_TYPE_OPTIONS} onChange={(healthCheckType) => props.patch('machineHealthCheckPolicy', { healthCheckType })} />
      </PolicySection>

      {health.healthCheckType === 'RunScript' ? <ScriptSection {...props} syntax="PowerShell" /> : null}
      {health.healthCheckType === 'RunScript' ? <ScriptSection {...props} syntax="Bash" /> : null}
    </SectionGroup>
  )
}

function isDefaultSchedule(props: PolicySectionProps): boolean {
  const health = props.draft.machineHealthCheckPolicy
  return health.healthCheckScheduleType === DEFAULT_HEALTH.healthCheckScheduleType && health.healthCheckIntervalSeconds === DEFAULT_HEALTH.healthCheckIntervalSeconds
}

function ScheduleSection(props: PolicySectionProps) {
  const { draft, patch, errors } = props
  const health = draft.machineHealthCheckPolicy

  return (
    <PolicySection title="Schedule" subtitle="When health checks run automatically." summary={<SummaryValue text={scheduleSummary(draft)} isDefault={isDefaultSchedule(props)} />}>
      <RadioOptions value={health.healthCheckScheduleType} options={SCHEDULE_OPTIONS} onChange={(healthCheckScheduleType) => patch('machineHealthCheckPolicy', { healthCheckScheduleType })} />

      {health.healthCheckScheduleType === 'Interval' ? (
        <div className="mt-4">
          <div className="mb-1 text-[13px] font-medium text-slate-700">Time between checks</div>
          <DurationEditor fields={['days', 'hours', 'minutes']} valueSeconds={health.healthCheckIntervalSeconds} onChange={(healthCheckIntervalSeconds) => patch('machineHealthCheckPolicy', { healthCheckIntervalSeconds })} />
        </div>
      ) : null}

      {health.healthCheckScheduleType === 'Cron' ? (
        <div className="mt-4 max-w-[360px]">
          <label htmlFor="policy-cron" className="mb-1 block text-[13px] font-medium text-slate-700">Cron expression</label>
          <Input id="policy-cron" className="font-mono" value={health.healthCheckCronExpression ?? ''} status={errors.cron ? 'error' : undefined} placeholder="0 */6 * * *" onChange={(event) => patch('machineHealthCheckPolicy', { healthCheckCronExpression: event.target.value })} />
          <FieldError message={errors.cron} />
        </div>
      ) : null}
    </PolicySection>
  )
}

function ScriptSection({ draft, setDraft, syntax }: PolicySectionProps & { syntax: ScriptSyntax }) {
  const script = getScriptPolicy(draft, syntax)
  const isCustom = script.runType === 'CustomScript'

  return (
    <PolicySection title={`${syntax} Script`} subtitle={`The health check script for targets running ${syntax}.`} summary={<SummaryValue text={optionLabel(SCRIPT_RUN_TYPE_OPTIONS, script.runType)} isDefault={!isCustom} />}>
      <RadioOptions value={script.runType} options={SCRIPT_RUN_TYPE_OPTIONS} onChange={(runType) => setDraft((policy) => withScriptRunType(policy, syntax, runType))} />

      {isCustom ? (
        <Input.TextArea className="mt-3 font-mono text-[12.5px]" rows={8} value={script.scriptBody ?? ''} aria-label={`${syntax} script`} placeholder={`Type the ${syntax} script…`} onChange={(event) => setDraft((policy) => withScriptPolicy(policy, syntax, { scriptBody: event.target.value }))} />
      ) : null}
    </PolicySection>
  )
}
