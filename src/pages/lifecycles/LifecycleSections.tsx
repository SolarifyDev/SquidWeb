import React, { useLayoutEffect, useRef } from 'react'
import { Input } from 'antd'
import { PlusOutlined, ThunderboltFilled } from '@ant-design/icons'
import type { LifecyclePhaseDto } from 'pages/apis/lifecycle'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'
import { LifecycleDraft, PhaseDraft, isAutomaticPhase, movePhase, nameError, phaseDisplayName, progressSummary, retentionSummary } from './lifecycleModel'
import { EnvironmentOption, PhaseCard } from './PhaseCard'
import { RetentionEditor } from './RetentionEditor'
import './lifecycles.css'

export interface LifecycleSectionsProps {
  draft: LifecycleDraft
  onChange: (draft: LifecycleDraft) => void
  isNew: boolean
  showErrors: boolean
}

// ── Name / description / retention ───────────────────────────────────────────

export function LifecycleSettingsSections({ draft, onChange, isNew, showErrors }: LifecycleSectionsProps) {
  const error = showErrors ? nameError(draft) : undefined

  return (
    <SectionGroup title="Lifecycle Details" description="Identity and retention rules">
      <CollapsibleSection required error={error} title="Name" subtitle="A short, unique name for the lifecycle." summary={draft.name.trim() || 'Not set'} defaultOpen={isNew || !!error}>
        <Input aria-label="Lifecycle name" value={draft.name} status={error ? 'error' : undefined} placeholder="For example Default Lifecycle" autoFocus={isNew} onChange={(event) => onChange({ ...draft, name: event.target.value })} />
        {error ? <div className="mt-1.5 text-xs font-medium text-[#d92d20]" role="alert">{error}</div> : null}
      </CollapsibleSection>

      <CollapsibleSection title="Description" subtitle="What this lifecycle is for. Optional." summary={draft.description.trim() || 'No description'} defaultOpen={isNew}>
        <Input.TextArea aria-label="Lifecycle description" autoSize={{ minRows: 2, maxRows: 12 }} value={draft.description} placeholder="Lifecycle description" onChange={(event) => onChange({ ...draft, description: event.target.value })} />
      </CollapsibleSection>

      <CollapsibleSection title="Release retention" subtitle="How long releases and their deployments are kept. Phases can override this." summary={retentionSummary(draft.releaseRetention)}>
        <RetentionEditor label="Releases" includeReleases value={draft.releaseRetention} onChange={(releaseRetention) => onChange({ ...draft, releaseRetention })} />
      </CollapsibleSection>

      <CollapsibleSection title="Target file retention" subtitle="How long extracted packages and files stay on deployment targets." summary={retentionSummary(draft.fileRetention)}>
        <RetentionEditor label="Extracted packages and files" includeReleases={false} value={draft.fileRetention} onChange={(fileRetention) => onChange({ ...draft, fileRetention })} />
      </CollapsibleSection>
    </SectionGroup>
  )
}

// ── Phases ───────────────────────────────────────────────────────────────────

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// FLIP: remember where each card was just before a reorder, then slide it from there to its new place.
function useReorderAnimation(order: string) {
  const nodes = useRef(new Map<string, HTMLElement>())
  const before = useRef<Map<string, number> | null>(null)

  const snapshot = () => { before.current = new Map([...nodes.current].map(([key, node]) => [key, node.getBoundingClientRect().top])) }

  useLayoutEffect(() => {
    const previous = before.current
    before.current = null
    if (!previous || prefersReducedMotion()) return

    nodes.current.forEach((node, key) => {
      const delta = (previous.get(key) ?? 0) - node.getBoundingClientRect().top
      if (delta && previous.has(key) && typeof node.animate === 'function') node.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' })
    })
  }, [order])

  const register = (key: string) => (node: HTMLElement | null) => { if (node) nodes.current.set(key, node); else nodes.current.delete(key) }

  return { snapshot, register }
}

export interface PhasesSectionProps {
  phases: PhaseDraft[]
  onChange: (update: (phases: PhaseDraft[]) => PhaseDraft[]) => void
  onAdd: () => void
  addedKey: string | null
  environments: EnvironmentOption[]
  environmentName: (id: number) => string
}

function DefaultConventions() {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 px-4 py-4 text-[13px] leading-5 text-slate-500">
      <div className="font-medium text-slate-700">Uses default conventions</div>
      Releases can be deployed to any environment, in the order environments are listed on the Environments page. Add a phase to choose environments explicitly.
    </div>
  )
}

export function PhasesSection({ phases, onChange, onAdd, addedKey, environments, environmentName }: PhasesSectionProps) {
  const { snapshot, register } = useReorderAnimation(phases.map((phase) => phase.key).join('|'))

  const update = (next: PhaseDraft) => onChange((list) => list.map((item) => (item.key === next.key ? next : item)))
  const move = (index: number, delta: number) => { snapshot(); onChange((list) => movePhase(list, index, delta)) }
  const remove = (key: string) => onChange((list) => list.filter((phase) => phase.key !== key))

  return (
    <section>
      <div className="mb-2 mt-6 flex items-end justify-between gap-4">
        <div>
          <h2 className="m-0 text-[15px] font-semibold text-slate-800">Phases</h2>
          <p className="m-0 mt-0.5 text-[13px] text-slate-500">Releases move through these phases in order. Projects using this lifecycle can only deploy as they allow.</p>
        </div>
        <button type="button" className="sq-btn sq-btn-secondary flex-shrink-0" onClick={onAdd}><PlusOutlined />Add Phase</button>
      </div>
      <div className="space-y-2.5">
        {phases.length === 0 ? <DefaultConventions /> : null}
        {phases.map((phase, index) => (
          <div key={phase.key} ref={register(phase.key)}>
            <PhaseCard phase={phase} index={index} count={phases.length} environments={environments} environmentName={environmentName} isNew={phase.key === addedKey} onChange={update} onMove={(delta) => move(index, delta)} onRemove={() => remove(phase.key)} />
          </div>
        ))}
      </div>
    </section>
  )
}

// ── Preview ──────────────────────────────────────────────────────────────────

function PreviewPhase({ phase, index, environmentName }: { phase: PhaseDraft; index: number; environmentName: (id: number) => string }) {
  return (
    <li className="relative pb-4 pl-5 last:pb-0">
      <span className={`absolute left-0 top-[5px] h-2 w-2 rounded-full ${phase.progress === 'optional' ? 'border border-slate-400 bg-white' : 'bg-slate-500'}`} />
      <div className="text-[13px] font-semibold text-slate-800">{phaseDisplayName(phase.name, index)}</div>
      <div className="text-xs text-slate-500">{progressSummary(phase)}</div>
      <ul className="m-0 mt-1 list-none space-y-0.5 p-0">
        {phase.environments.length === 0 ? <li className="text-xs text-slate-400">Any environment</li> : null}
        {phase.environments.map((env, position) => (
          <li key={`${env.environmentId}-${position}`} className="flex items-center gap-1.5 text-[12.5px] text-slate-700">
            {env.automatic ? <ThunderboltFilled className="text-[#0d80d8]" style={{ fontSize: 10 }} /> : <span className="inline-block h-1.5 w-1.5 rounded-full border border-slate-400" />}
            {environmentName(env.environmentId)}
          </li>
        ))}
      </ul>
    </li>
  )
}

export function LifecyclePreview({ phases, environmentName }: { phases: PhaseDraft[]; environmentName: (id: number) => string }) {
  return (
    <aside className="sq-card sticky top-[96px] px-4 py-4">
      <div className="mb-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Preview</div>
      {phases.length === 0 ? <div className="text-[13px] text-slate-500">Default conventions</div> : (
        <ol className="relative m-0 list-none p-0 before:absolute before:bottom-2 before:left-[3.5px] before:top-2 before:w-px before:bg-slate-200 before:content-['']">
          {phases.map((phase, index) => <PreviewPhase key={phase.key} phase={phase} index={index} environmentName={environmentName} />)}
        </ol>
      )}
    </aside>
  )
}

// ── List row chain ("TEST → PRD") ────────────────────────────────────────────

export function PhaseChainPills({ phases }: { phases: LifecyclePhaseDto[] }) {
  if (phases.length === 0) return <span className="text-slate-400">Default conventions</span>

  return (
    <span className="flex min-w-0 items-center gap-1 overflow-hidden">
      {phases.map((phase, index) => (
        <React.Fragment key={phase.id || index}>
          {index > 0 ? <span className="sq-phase-arrow" aria-hidden>→</span> : null}
          <span className="sq-phase-pill" data-automatic={isAutomaticPhase(phase)} data-optional={phase.isOptionalPhase} title={isAutomaticPhase(phase) ? 'Deploys automatically' : undefined}>
            {isAutomaticPhase(phase) ? <ThunderboltFilled style={{ fontSize: 9 }} /> : null}
            {phaseDisplayName(phase.name, index)}
          </span>
        </React.Fragment>
      ))}
    </span>
  )
}
