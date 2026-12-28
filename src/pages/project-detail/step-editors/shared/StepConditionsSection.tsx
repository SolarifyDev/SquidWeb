import React, { useEffect, useMemo, useState } from 'react'
import { Checkbox, Input, Radio, Select, Spin } from 'antd'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import { getAllRunbookEnvironments } from 'pages/apis/runbook'
import { CollapsibleSection } from './CollapsibleSection'
import { Default, Val } from './Summary'
import { useProcessCapabilities, useRunbookProcessContext } from './RunbookProcessContext'

export type StepEnvironmentMode = 'all' | 'include' | 'exclude'

export interface StepConditionsValue {
  environmentMode: StepEnvironmentMode
  environmentIds: number[]
  channelIds: number[]
  runCondition: string
  conditionExpression: string
  packageRequirement: string
  required: boolean
  disabled: boolean
}

interface StepConditionsSectionProps {
  value: StepConditionsValue
  onChange: (next: StepConditionsValue) => void
  projectId?: number | null
  requiredLocked?: boolean
  requiredLockedReason?: React.ReactNode
  afterChannels?: React.ReactNode
  afterEnvironments?: React.ReactNode
  afterRunCondition?: React.ReactNode
  hideRootSection?: boolean
  hideChannels?: boolean
  hidePackageRequirement?: boolean
  requiresAcquiredPackage?: boolean
  hideDisabled?: boolean
  successOnly?: boolean
  readOnly?: boolean
}

const RUN_CONDITION_OPTIONS = [
  {
    value: 'Success',
    label: 'Success: only run when previous steps succeed (or is first step)',
  },
  {
    value: 'Always',
    label: 'Always run',
  },
  {
    value: 'Variable',
    label: 'Variable: only run when the variable expression is true',
  },
  {
    value: 'Failure',
    label: 'Failure: only run when a previous step fails',
  },
]

const PACKAGE_REQUIREMENT_OPTIONS = [
  { value: 'LetSquidDecide', label: 'Let Squid decide (default)' },
  { value: 'BeforePackageAcquisition', label: 'Before package acquisition' },
  { value: 'AfterPackageAcquisition', label: 'After package acquisition' },
]

function dedupeChannels(items: ChannelDto[]): ChannelDto[] {
  const byId = new Map<number, ChannelDto>()
  for (const item of items) {
    if (!byId.has(item.id)) byId.set(item.id, item)
  }

  const byName = new Map<string, ChannelDto>()
  for (const item of byId.values()) {
    const nameKey = item.name.trim().toLowerCase()
    const key = nameKey || String(item.id)
    if (!byName.has(key)) byName.set(key, item)
  }

  return [...byName.values()]
}

function normalizeRequirement(value: string): string {
  if (!value) return 'LetSquidDecide'
  const matched = PACKAGE_REQUIREMENT_OPTIONS.find((item) => item.value === value)
  return matched?.value ?? value
}

function joinNames(names: string[]): React.ReactNode {
  const shown = names.slice(0, 3).join(', ')
  const more = names.length - 3
  return <><Val>{shown}</Val>{more > 0 ? ` and ${more} more` : ''}</>
}

function namesOf(ids: number[], items: { id: number; name: string }[]): string[] {
  return ids.map((id) => items.find((item) => item.id === id)?.name ?? `#${id}`)
}

function summarizeEnvironments(mode: StepEnvironmentMode, ids: number[], environments: EnvironmentDto[], defaultSummary: string): React.ReactNode {
  if (mode === 'all' || ids.length === 0) {
    return <>This step will run for {defaultSummary}<Default /></>
  }
  const verb = mode === 'include' ? 'only run in' : 'skip'
  return <>This step will {verb} {joinNames(namesOf(ids, environments))}</>
}

function summarizeChannels(ids: number[], channels: ChannelDto[]): React.ReactNode {
  if (ids.length === 0) return <>This step will run for releases in any channel<Default /></>
  return <>This step will only run for releases in {joinNames(namesOf(ids, channels))}</>
}

function summarizeRunCondition(runCondition: string, expression: string): React.ReactNode {
  if (runCondition === 'Variable') return <><Val>Variable</Val>: only run when <Val>{expression || '(no expression)'}</Val> is true</>
  const option = RUN_CONDITION_OPTIONS.find((item) => item.value === runCondition) ?? RUN_CONDITION_OPTIONS[0]
  const [name, ...rest] = option.label.split(':')
  return <><Val>{name}</Val>{rest.length ? `:${rest.join(':')}` : ''}{option.value === 'Success' ? <Default /> : null}</>
}

function summarizePackageRequirement(value: string): React.ReactNode {
  const normalized = normalizeRequirement(value)
  if (normalized === 'LetSquidDecide') return <>Let Squid decide<Default /></>
  const label = PACKAGE_REQUIREMENT_OPTIONS.find((item) => item.value === normalized)?.label ?? normalized
  return <>Run this step <Val>{label.toLowerCase()}</Val></>
}

function summarizeRequired(required: boolean): React.ReactNode {
  return required ? 'This step is required and cannot be skipped' : 'This step is not required and can be skipped'
}

function summarizeDisabled(disabled: boolean): React.ReactNode {
  return disabled ? <>This step is <Val>disabled</Val></> : <>This step is enabled<Default /></>
}

export function StepConditionsSection({
  value,
  onChange,
  projectId,
  requiredLocked = false,
  requiredLockedReason,
  afterChannels,
  afterEnvironments,
  afterRunCondition,
  hideRootSection = false,
  hideChannels = false,
  hidePackageRequirement = false,
  requiresAcquiredPackage = false,
  hideDisabled = false,
  successOnly = false,
  readOnly = false,
}: StepConditionsSectionProps) {
  const runbookContext = useRunbookProcessContext()
  const capabilities = useProcessCapabilities()
  const supportsChannels = !hideChannels && capabilities.supportsChannels
  const runbookSpaceId = runbookContext?.spaceId
  const needsEnvironments = !readOnly || value.environmentIds.length > 0
  const [loading, setLoading] = useState(false)
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([])
  const [channels, setChannels] = useState<ChannelDto[]>([])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    ;(async () => {
      try {
        const [envs, channelRes] = await Promise.all([
          !needsEnvironments ? Promise.resolve([])
            : runbookSpaceId != null ? getAllRunbookEnvironments(runbookSpaceId, controller.signal).catch(() => [])
              : getEnvironments({ pageSize: 1000 }).then(({ environments }) => environments).catch(() => []),
          supportsChannels && typeof projectId === 'number'
            ? getChannels({ projectId, pageSize: 1000 }).catch(() => null)
            : Promise.resolve(null),
        ])
        if (controller.signal.aborted) return

        setEnvironments([...(envs ?? [])].sort((a, b) => a.sortOrder - b.sortOrder))
        setChannels(dedupeChannels(channelRes?.channels ?? []).sort((a, b) => a.name.localeCompare(b.name)))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    })()

    return () => controller.abort()
  }, [needsEnvironments, projectId, runbookSpaceId, supportsChannels])

  const environmentOptions = useMemo(
    () => environments.map((env) => ({ label: env.name, value: env.id })),
    [environments],
  )

  const channelOptions = useMemo(
    () => channels.map((channel) => ({ label: channel.name, value: channel.id })),
    [channels],
  )

  const showEnvironmentPicker = value.environmentMode === 'include' || value.environmentMode === 'exclude'

  const body = (
    <>
      <CollapsibleSection
        title='Environments'
        subtitle={capabilities.terminology.environmentSubtitle}
        summary={summarizeEnvironments(value.environmentMode, value.environmentIds, environments, capabilities.terminology.environmentDefaultSummary)}
        defaultOpen={false}
      >
        {loading ? (
          <div className='flex items-center gap-2 text-xs text-slate-500'>
            <Spin size='small' />
            <span>Loading environments...</span>
          </div>
        ) : (
          <>
            <Radio.Group
              value={value.environmentMode}
              onChange={(event) => {
                const mode = event.target.value as StepEnvironmentMode
                if (mode === 'all') {
                  onChange({
                    ...value,
                    environmentMode: mode,
                    environmentIds: [],
                  })
                  return
                }
                onChange({ ...value, environmentMode: mode })
              }}
              className='flex flex-col gap-2'
            >
              <Radio value='all'>
                <span className='text-sm'>Run for any environment (default)</span>
              </Radio>
              <Radio value='include'>
                <span className='text-sm'>Run only for specific environments</span>
              </Radio>
              {value.environmentMode === 'include' ? (
                <Select
                  mode='multiple'
                  value={value.environmentIds}
                  options={environmentOptions}
                  onChange={(ids) =>
                    onChange({
                      ...value,
                      environmentIds: (ids as number[]).map(Number),
                    })
                  }
                  placeholder='Select environments'
                  size='small'
                  className='w-full mt-2'
                />
              ) : null}
              <Radio value='exclude'>
                <span className='text-sm'>Skip specific environments</span>
              </Radio>
              {value.environmentMode === 'exclude' ? (
                <Select
                  mode='multiple'
                  value={value.environmentIds}
                  options={environmentOptions}
                  onChange={(ids) =>
                    onChange({
                      ...value,
                      environmentIds: (ids as number[]).map(Number),
                    })
                  }
                  placeholder='Select environments to skip'
                  size='small'
                  className='w-full mt-2'
                />
              ) : null}
            </Radio.Group>
            {showEnvironmentPicker ? (
              <p className='text-xs text-slate-500 m-0'>
                Choose the specific environments under which you want this step to run.
              </p>
            ) : null}
          </>
        )}
      </CollapsibleSection>

      {afterEnvironments}

      {supportsChannels ? (
        <CollapsibleSection
          title='Channels'
          subtitle='Choose which channels this step applies to.'
          summary={summarizeChannels(value.channelIds, channels)}
          defaultOpen={false}
        >
          {loading ? (
            <div className='flex items-center gap-2 text-xs text-slate-500'>
              <Spin size='small' />
              <span>Loading channels...</span>
            </div>
          ) : (
            <>
              <p className='text-xs text-slate-500 m-0'>
                If nothing is selected this step will run for releases in any channel, otherwise it will only run for
                releases belonging to the selected channels.
              </p>
              <Select
                mode='multiple'
                value={value.channelIds}
                options={channelOptions}
                onChange={(ids) => {
                  const unique = Array.from(new Set((ids as number[]).map(Number)))
                  onChange({ ...value, channelIds: unique })
                }}
                placeholder='Select channels'
                size='small'
                className='w-full'
              />
            </>
          )}
        </CollapsibleSection>
      ) : null}

      {afterChannels}

      <CollapsibleSection
        title='Run Condition'
        subtitle='Limit when this step runs by setting a condition.'
        summary={summarizeRunCondition(value.runCondition, value.conditionExpression)}
        defaultOpen={false}
      >
        <Radio.Group
          value={value.runCondition}
          onChange={(event) => onChange({ ...value, runCondition: event.target.value })}
          className='flex flex-col gap-2'
        >
          {RUN_CONDITION_OPTIONS.map((option) => (
            <Radio key={option.value} value={option.value} disabled={readOnly || (successOnly && option.value !== 'Success' && value.runCondition !== option.value)}>
              <span className='text-sm'>{option.label}</span>
            </Radio>
          ))}
        </Radio.Group>
        {value.runCondition === 'Variable' ? (
          <div className='space-y-1'>
            <label className='block text-xs font-medium text-slate-600'>Variable expression</label>
            <Input
              value={value.conditionExpression}
              onChange={(event) => onChange({ ...value, conditionExpression: event.target.value })}
              placeholder='#{IsProduction}'
              size='small'
            />
          </div>
        ) : null}
      </CollapsibleSection>

      {afterRunCondition}

      {!hidePackageRequirement ? (
        <CollapsibleSection
          title='Package Requirement'
          subtitle={requiresAcquiredPackage ? 'Package scripts run after the package is acquired.' : 'Configure package acquisition behavior for this step.'}
          summary={summarizePackageRequirement(value.packageRequirement)}
          defaultOpen={false}
        >
          <Select
            value={normalizeRequirement(value.packageRequirement)}
            options={requiresAcquiredPackage
              ? PACKAGE_REQUIREMENT_OPTIONS.map((option) => ({ ...option, disabled: option.value === 'BeforePackageAcquisition' }))
              : PACKAGE_REQUIREMENT_OPTIONS}
            onChange={(next) => onChange({ ...value, packageRequirement: String(next) })}
            size='small'
            className='w-full'
          />
        </CollapsibleSection>
      ) : null}

      <CollapsibleSection
        title='Required'
        subtitle={capabilities.terminology.requiredSubtitle}
        summary={summarizeRequired(requiredLocked || value.required)}
        defaultOpen={false}
      >
        {requiredLockedReason ? <p className='text-xs text-slate-500 m-0'>{requiredLockedReason}</p> : null}
        <Checkbox
          checked={requiredLocked ? true : value.required}
          disabled={readOnly || requiredLocked}
          onChange={(event) => onChange({ ...value, required: event.target.checked })}
        >
          <span className='text-sm'>
            {capabilities.terminology.requiredCheckboxLabel}
          </span>
        </Checkbox>
      </CollapsibleSection>

      {!hideDisabled ? (
        <CollapsibleSection
          title='Disabled'
          subtitle={capabilities.terminology.disabledSubtitle}
          summary={summarizeDisabled(value.disabled)}
          defaultOpen={false}
        >
          <Checkbox
            checked={value.disabled}
            onChange={(event) => onChange({ ...value, disabled: event.target.checked })}
          >
            <span className='text-sm'>Disable this step</span>
          </Checkbox>
        </CollapsibleSection>
      ) : null}
    </>
  )

  if (hideRootSection) return body

  return (
    <CollapsibleSection
      title='Conditions'
      subtitle='Configure when and where this step should run.'
      defaultOpen={false}
      fullWidth
    >
      {body}
    </CollapsibleSection>
  )
}
