import React from 'react'
import { Checkbox, Input, Radio } from 'antd'
import { CollapsibleSection } from '../../shared/CollapsibleSection'
import { StepField, useStepValidationContext } from '../../shared/StepValidation'
import { TargetTagSelect } from '../../shared/TargetTagSelect'
import type { StartTriggerMode } from '../deploy-package-model'
import { Val, Default, Empty } from '../../shared/Summary'

interface ExecutionControlsSectionProps {
  targetRoles: string[]
  startTrigger: StartTriggerMode
  retriesEnabled: boolean
  retryCount: number
  maxParallelism: number
  timeoutMinutes: number
  onTargetRolesChange: (value: string[]) => void
  onStartTriggerChange: (value: StartTriggerMode) => void
  onRetriesEnabledChange: (value: boolean) => void
  onRetryCountChange: (value: number) => void
  onMaxParallelismChange: (value: number) => void
  onTimeoutMinutesChange: (value: number) => void
  rollingDeploymentSlot: React.ReactNode
  startTriggerSlot: React.ReactNode
}

function summarizeTargetTags(tags: string[]): React.ReactNode {
  if (tags.length === 0) return <Empty>No target tags</Empty>
  return <Val>{tags.join(', ')}</Val>
}

function summarizeRollingDeployment(maxParallelism: number): React.ReactNode {
  if (maxParallelism <= 0) return <>This step doesn&apos;t use a rolling deployment<Default /></>
  return <>Deploy to at most <Val>{maxParallelism}</Val> targets at once</>
}

function summarizeStartTrigger(trigger: StartTriggerMode): React.ReactNode {
  if (trigger === 'StartWithPrevious') return <>Run <Val>in parallel</Val> with the previous step</>
  return <><Val>Wait</Val> for all previous steps to complete, then start<Default /></>
}

function summarizeRetries(enabled: boolean, count: number): React.ReactNode {
  if (!enabled) return <>No<Default /></>
  return <>Retry up to <Val>{count}</Val> {count === 1 ? 'time' : 'times'}</>
}

function summarizeTimeout(minutes: number): React.ReactNode {
  if (minutes <= 0) return <>Never time out<Default /></>
  return <>Fail if still running after <Val>{minutes}</Val> {minutes === 1 ? 'minute' : 'minutes'}</>
}

export function ExecutionLocationSection() {
  return (
    <CollapsibleSection title='Execution Location' subtitle='Where will Squid run this step?' summary={<>This step will run <Val>on each deployment target</Val></>} defaultOpen fullWidth>
      <div className='ml-[216px] space-y-2'>
        <p className='m-0 text-sm text-slate-700'>This step will run on each deployment target</p>
        <p className='m-0 text-xs text-slate-500'>Execute on each deployment target with the selected target tags.</p>
      </div>
    </CollapsibleSection>
  )
}

export function TargetTagsSection({
  targetRoles,
  onTargetRolesChange,
}: {
  targetRoles: string[]
  onTargetRolesChange: (value: string[]) => void
}) {
  const validation = useStepValidationContext()
  const error = validation.fieldError('target-tags')

  return (
    <CollapsibleSection
      sectionId='target-tags'
      required
      title='Target Tags'
      subtitle='This step will deploy to deployment targets with any of these matching tags.'
      summary={summarizeTargetTags(targetRoles)}
      defaultOpen
    >
      <StepField
        label='Target tags'
        required
        fieldId='target-tags'
        hint={targetRoles.length === 0 ? 'Add at least one tag so Squid knows which targets should receive this package.' : undefined}
        error={error}
      >
        <TargetTagSelect
          value={targetRoles}
          onChange={onTargetRolesChange}
          placeholder='Runs on targets with tags (type to add new)'
        />
      </StepField>
    </CollapsibleSection>
  )
}

export function RollingDeploymentControl({
  maxParallelism,
  onMaxParallelismChange,
}: {
  maxParallelism: number
  onMaxParallelismChange: (value: number) => void
}) {
  return (
    <CollapsibleSection
      title='Rolling Deployment'
      subtitle='Configure a rolling deployment to control the number of deployment targets this step can deploy to at once.'
      summary={summarizeRollingDeployment(maxParallelism)}
      defaultOpen
    >
      <Checkbox
        checked={maxParallelism > 0}
        onChange={(event) => onMaxParallelismChange(event.target.checked ? Math.max(maxParallelism, 1) : 0)}
      >
        <span className='text-sm'>Configure a rolling deployment</span>
      </Checkbox>
      {maxParallelism > 0 ? (
        <div className='mt-2 max-w-[220px]'>
          <label className='mb-1 block text-xs font-medium text-slate-600'>Maximum parallel targets</label>
          <Input
            size='small'
            type='number'
            min={1}
            value={String(maxParallelism)}
            onChange={(event) => {
              const parsed = Number.parseInt(event.target.value, 10)
              if (!Number.isFinite(parsed) || parsed < 1) {
                onMaxParallelismChange(1)
                return
              }
              onMaxParallelismChange(parsed)
            }}
          />
        </div>
      ) : null}
    </CollapsibleSection>
  )
}

export function StartTriggerControl({
  startTrigger,
  onStartTriggerChange,
}: {
  startTrigger: StartTriggerMode
  onStartTriggerChange: (value: StartTriggerMode) => void
}) {
  return (
    <CollapsibleSection
      title='Start Trigger'
      subtitle='Control whether this step waits for the previous step to complete, or runs in parallel with it.'
      summary={summarizeStartTrigger(startTrigger)}
      defaultOpen
    >
      <Radio.Group
        value={startTrigger}
        onChange={(event) => onStartTriggerChange(event.target.value as StartTriggerMode)}
        className='flex flex-col gap-2'
      >
        <Radio value='StartWithPrevious'>
          <span className='text-sm'>Run in parallel with the previous step</span>
        </Radio>
        <Radio value='StartAfterPrevious'>
          <span className='text-sm'>Wait for all previous steps to complete, then start</span>
        </Radio>
      </Radio.Group>
    </CollapsibleSection>
  )
}

export function RetriesAndTimeoutSection({
  retriesEnabled,
  retryCount,
  timeoutMinutes,
  onRetriesEnabledChange,
  onRetryCountChange,
  onTimeoutMinutesChange,
}: Pick<
  ExecutionControlsSectionProps,
  | 'retriesEnabled'
  | 'retryCount'
  | 'timeoutMinutes'
  | 'onRetriesEnabledChange'
  | 'onRetryCountChange'
  | 'onTimeoutMinutesChange'
>) {
  return (
    <>
      <CollapsibleSection title='Retries' subtitle='Upon failure, this step will automatically retry' summary={summarizeRetries(retriesEnabled, retryCount)} defaultOpen>
        <Checkbox checked={retriesEnabled} onChange={(event) => onRetriesEnabledChange(event.target.checked)}>
          <span className='text-sm'>Allow retries (max. 3)</span>
        </Checkbox>
        {retriesEnabled ? (
          <div className='max-w-[180px]'>
            <label className='mb-1 block text-xs font-medium text-slate-600'>Retries</label>
            <Input
              size='small'
              type='number'
              min={1}
              max={3}
              value={String(retryCount)}
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10)
                if (!Number.isFinite(parsed)) {
                  onRetryCountChange(1)
                  return
                }
                onRetryCountChange(Math.min(Math.max(parsed, 1), 3))
              }}
            />
          </div>
        ) : null}
      </CollapsibleSection>

      <CollapsibleSection
        title='Time out'
        subtitle='If this step is still running after the set time has lapsed, we will assume the task is stuck and force failure. We recommend using this option in conjunction with retries where appropriate.'
        summary={summarizeTimeout(timeoutMinutes)}
        defaultOpen
      >
        <label className='mb-1 block text-xs font-medium text-slate-600'>
          Time out after minutes (0 means never time out)
        </label>
        <Input
          size='small'
          type='number'
          min={0}
          value={String(timeoutMinutes)}
          onChange={(event) => {
            const parsed = Number.parseInt(event.target.value, 10)
            if (!Number.isFinite(parsed) || parsed < 0) {
              onTimeoutMinutesChange(0)
              return
            }
            onTimeoutMinutesChange(parsed)
          }}
        />
        <p className='mb-0 mt-1 text-xs text-slate-500'>
          The execution timeout encompasses all processes involved in executing a step, such as connecting to a target,
          bootstrapper scripts, package cache cleanups, and install work, but is contained to each machine.
        </p>
      </CollapsibleSection>
    </>
  )
}
