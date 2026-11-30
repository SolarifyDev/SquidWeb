import React, { useState } from 'react'
import { Checkbox, Input, InputNumber, Radio, Select } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, CloseOutlined, ThunderboltFilled } from '@ant-design/icons'
import { RowMenu } from 'components/listPage/ListPage'
import { PhaseDraft, ProgressRule, addEnvironment, phaseDisplayName, phaseSummary, removeEnvironment, toggleAutomatic } from './lifecycleModel'
import { RetentionEditor } from './RetentionEditor'
import 'pages/project-detail/step-editors/shared/step-form.css'
import './lifecycles.css'

export interface EnvironmentOption {
  id: number
  name: string
}

export interface PhaseCardProps {
  phase: PhaseDraft
  index: number
  count: number
  environments: EnvironmentOption[]
  environmentName: (id: number) => string
  isNew: boolean
  onChange: (phase: PhaseDraft) => void
  onMove: (delta: number) => void
  onRemove: () => void
}

const LEAVE_MS = 160

function Block({ title, help, children }: { title: string; help?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[13px] font-medium text-slate-700">{title}</div>
      {help ? <div className="mt-0.5 text-xs leading-5 text-slate-500">{help}</div> : null}
      <div className="mt-2">{children}</div>
    </div>
  )
}

// ── Environments ─────────────────────────────────────────────────────────────

function EnvironmentChip({ name, automatic, onToggle, onRemove }: { name: string; automatic: boolean; onToggle: () => void; onRemove: () => void }) {
  return (
    <span className="sq-env-chip">
      {name}
      <button type="button" className="sq-env-chip-mode" aria-pressed={automatic} onClick={onToggle} title={automatic ? 'Deploys automatically when a release enters this phase — click for manual' : 'Someone queues the deployment by hand — click for automatic'}>
        {automatic ? <ThunderboltFilled style={{ fontSize: 10 }} /> : null}
        {automatic ? 'Automatic' : 'Manual'}
      </button>
      <button type="button" className="sq-env-chip-remove" aria-label={`Remove ${name}`} onClick={onRemove}><CloseOutlined /></button>
    </span>
  )
}

function EnvironmentPicker({ phase, environments, onChange }: Pick<PhaseCardProps, 'phase' | 'environments' | 'onChange'>) {
  const used = new Set(phase.environments.map((env) => env.environmentId))
  const options = environments.filter((env) => !used.has(env.id)).map((env) => ({ value: env.id, label: env.name }))

  return (
    <Select<number> aria-label="Add environment" className="w-full max-w-[280px]" showSearch optionFilterProp="label" placeholder="Add environment…" value={null as unknown as number} options={options} onChange={(id) => onChange(addEnvironment(phase, id))} notFoundContent="Every environment is already in this phase" />
  )
}

function EnvironmentsBlock({ phase, environments, environmentName, onChange }: Pick<PhaseCardProps, 'phase' | 'environments' | 'environmentName' | 'onChange'>) {
  const help = phase.environments.length === 0 ? 'Any environment not named in another phase can be deployed to. Add environments to limit this phase.' : 'Click Manual / Automatic to choose how each environment is deployed.'

  return (
    <Block title="Environments" help={help}>
      {phase.environments.length > 0 ? (
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {phase.environments.map((env, position) => (
            <EnvironmentChip key={`${env.environmentId}-${position}`} name={environmentName(env.environmentId)} automatic={env.automatic} onToggle={() => onChange(toggleAutomatic(phase, position))} onRemove={() => onChange(removeEnvironment(phase, position))} />
          ))}
        </div>
      ) : null}
      <EnvironmentPicker phase={phase} environments={environments} onChange={onChange} />
    </Block>
  )
}

// ── Progression, retention, priority ─────────────────────────────────────────

function ProgressBlock({ phase, onChange }: Pick<PhaseCardProps, 'phase' | 'onChange'>) {
  return (
    <Block title="Required to progress" help="How many environments must succeed before releases move to the next phase.">
      <Radio.Group className="flex flex-col gap-2" value={phase.progress} onChange={(event) => onChange({ ...phase, progress: event.target.value as ProgressRule })}>
        <Radio value="all">All must complete <span className="text-slate-400">(default)</span></Radio>
        <Radio value="minimum">
          <span className="inline-flex items-center gap-2">
            A minimum of
            <InputNumber aria-label="Minimum environments" size="small" min={1} style={{ width: 64 }} value={phase.minimumCount} disabled={phase.progress !== 'minimum'} onChange={(value) => onChange({ ...phase, minimumCount: value ?? 1 })} />
            must complete
          </span>
        </Radio>
        <Radio value="optional">Optional — releases may skip this phase</Radio>
      </Radio.Group>
    </Block>
  )
}

function RetentionBlock({ phase, onChange }: Pick<PhaseCardProps, 'phase' | 'onChange'>) {
  if (!phase.retentionOverridden) {
    return (
      <Block title="Retention" help="Inherited from the lifecycle.">
        <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" onClick={() => onChange({ ...phase, retentionOverridden: true })}>Override for this phase</button>
      </Block>
    )
  }

  return (
    <Block title="Retention" help="This phase keeps its own retention policy.">
      <div className="space-y-4">
        <RetentionEditor label="Releases" includeReleases value={phase.releaseRetention} onChange={(releaseRetention) => onChange({ ...phase, releaseRetention })} />
        <RetentionEditor label="Extracted packages and files on targets" includeReleases={false} value={phase.fileRetention} onChange={(fileRetention) => onChange({ ...phase, fileRetention })} />
        <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={() => onChange({ ...phase, retentionOverridden: false })}>Use the lifecycle’s policy</button>
      </div>
    </Block>
  )
}

function PriorityBlock({ phase, onChange }: Pick<PhaseCardProps, 'phase' | 'onChange'>) {
  return (
    <Block title="Priority" help="Early access: deployments in priority phases jump the task queue.">
      <Checkbox checked={phase.priority} onChange={(event) => onChange({ ...phase, priority: event.target.checked })}>Priority phase</Checkbox>
    </Block>
  )
}

// ── Card ─────────────────────────────────────────────────────────────────────

function PhaseHeader({ phase, index, count, environmentName, open, onToggle, onMove, onRemove }: Omit<PhaseCardProps, 'environments' | 'onChange' | 'isNew'> & { open: boolean; onToggle: () => void }) {
  const badges = [phase.priority ? 'Priority' : null, phase.retentionOverridden ? 'Own retention' : null].filter(Boolean)

  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="sq-phase-number">{index + 1}</span>
      <button type="button" aria-expanded={open} onClick={onToggle} className="sq-header min-w-0 flex-1 rounded-md border-0 bg-transparent p-0 text-left">
        <span className="block truncate text-sm font-semibold text-slate-800">{phaseDisplayName(phase.name, index)}{badges.length > 0 ? <span className="ml-2 text-xs font-normal text-slate-400">{badges.join(' · ')}</span> : null}</span>
        <span className="block truncate text-[12.5px] text-slate-500">{phaseSummary(phase, environmentName)}</span>
      </button>
      <button type="button" className="sq-btn sq-btn-icon" aria-label="Move phase up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUpOutlined /></button>
      <button type="button" className="sq-btn sq-btn-icon" aria-label="Move phase down" disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDownOutlined /></button>
      <RowMenu label="Phase actions" items={[{ key: 'remove', label: 'Remove phase', danger: true, onClick: onRemove }]} />
    </div>
  )
}

function PhaseBody(props: PhaseCardProps) {
  const { phase, onChange, isNew } = props

  return (
    <div className="space-y-5 border-t border-slate-100 px-4 py-4 pl-[52px]">
      <Block title="Phase name">
        <Input aria-label="Phase name" className="max-w-[420px]" value={phase.name} placeholder="For example Test or Production" autoFocus={isNew} onChange={(event) => onChange({ ...phase, name: event.target.value })} />
      </Block>
      <EnvironmentsBlock {...props} />
      <ProgressBlock phase={phase} onChange={onChange} />
      <RetentionBlock phase={phase} onChange={onChange} />
      <PriorityBlock phase={phase} onChange={onChange} />
    </div>
  )
}

// One ordered phase: number, name and a one-line summary; expands (animated) into its settings.
export function PhaseCard(props: PhaseCardProps) {
  const [open, setOpen] = useState(props.isNew)
  const [leaving, setLeaving] = useState(false)

  const remove = () => {
    setLeaving(true)
    window.setTimeout(props.onRemove, LEAVE_MS)
  }

  const motion = leaving ? 'sq-phase-leave' : props.isNew ? 'sq-phase-enter' : ''

  return (
    <section className={`sq-card ${open ? 'sq-open' : ''} ${motion}`}>
      <PhaseHeader {...props} open={open} onToggle={() => setOpen(!open)} onRemove={remove} />
      <div className="sq-collapse">
        <div className="sq-collapse-inner">
          <PhaseBody {...props} />
        </div>
      </div>
    </section>
  )
}
