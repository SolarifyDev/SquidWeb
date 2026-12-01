import React, { useState } from 'react'
import { message } from 'antd'
import { ExpandableFormCard, FormField, InfoHint, MultiSelectField, NoteBlock } from './targetFormFields'
import type { Option, TargetTagOptions } from './useTargetFormOptions'

// Pieces every add-target form shares: the page frame, the expander state and the name / environments / tags sections.

// ── Expander state ───────────────────────────────────────────────────────────

export interface SectionToggles<K extends string> {
  expanded: Record<K, boolean>
  toggle: (key: K) => void
  toggleAll: () => void
  open: (...keys: K[]) => void
  allCollapsed: boolean
}

export function useSectionToggles<K extends string>(initial: Record<K, boolean>): SectionToggles<K> {
  const [expanded, setExpanded] = useState(initial)
  const allCollapsed = Object.values(expanded).every((value) => value === false)

  const toggle = (key: K) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }))
  const open = (...keys: K[]) => setExpanded((prev) => ({ ...prev, ...Object.fromEntries(keys.map((key) => [key, true])) }))
  const toggleAll = () => setExpanded((prev) => Object.fromEntries(Object.keys(prev).map((key) => [key, allCollapsed])) as Record<K, boolean>)

  return { expanded, toggle, toggleAll, open, allCollapsed }
}

// ── Frame ────────────────────────────────────────────────────────────────────

interface AddFormFrameProps {
  title: React.ReactNode
  intro?: React.ReactNode
  toggles?: { allCollapsed: boolean; toggleAll: () => void }
  footer: React.ReactNode
  after?: React.ReactNode
  children: React.ReactNode
}

// Heading + "Expand all", the expander cards, then a sticky action bar (Cancel / Back on the left of the primary action).
export function AddFormFrame({ title, intro, toggles, footer, after, children }: AddFormFrameProps) {
  return (
    <div>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="m-0 text-[17px] font-semibold tracking-[-0.01em] text-slate-900">{title}</h2>
          {intro ? <p className="m-0 mt-1 max-w-[680px] text-[13.5px] leading-5 text-slate-500">{intro}</p> : null}
        </div>
        {toggles ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={toggles.toggleAll}>{toggles.allCollapsed ? 'Expand all' : 'Collapse all'}</button> : null}
      </div>
      <div className="space-y-3">{children}</div>
      {after ? <div className="mt-4 space-y-3">{after}</div> : null}
      <div className="sticky bottom-0 z-10 mt-6 -mx-1 flex justify-end gap-2 border-t border-slate-200 bg-white/95 px-1 py-3 backdrop-blur">{footer}</div>
    </div>
  )
}

// ── Basics: name, environments, target tags ──────────────────────────────────

type BasicsKey = 'displayName' | 'environments' | 'targetTags'

interface TargetBasicsProps {
  toggles: { expanded: Record<BasicsKey, boolean>; toggle: (key: BasicsKey) => void }
  name: string
  onName: (name: string) => void
  environments: number[]
  onEnvironments: (ids: number[]) => void
  environmentOptions: Option<number>[]
  loadingEnvironments: boolean
  tags: string[]
  setTags: React.Dispatch<React.SetStateAction<string[]>>
  tagOptions: TargetTagOptions
  between?: React.ReactNode
}

function namesOf(ids: number[], options: Option<number>[]): string {
  return ids.map((id) => options.find((option) => option.value === id)?.label ?? String(id)).join(', ')
}

export function TargetTagsField({ label = 'Target tags', helper, tags, setTags, tagOptions }: { label?: string; helper?: React.ReactNode; tags: string[]; setTags: React.Dispatch<React.SetStateAction<string[]>>; tagOptions: TargetTagOptions }) {
  const [search, setSearch] = useState('')

  return (
    <MultiSelectField
      label={label}
      helper={helper}
      options={tagOptions.options}
      loading={tagOptions.loading}
      value={tags}
      onChange={(values) => { void tagOptions.change(values, setTags) }}
      searchValue={search}
      onSearch={setSearch}
      onCreateFromSearch={(name) => { setSearch(''); void tagOptions.createFromSearch(name, setTags) }}
    />
  )
}

export function TargetBasicsSections({ toggles, name, onName, environments, onEnvironments, environmentOptions, loadingEnvironments, tags, setTags, tagOptions, between }: TargetBasicsProps) {
  const card = (key: BasicsKey) => ({ expanded: toggles.expanded[key], onToggle: () => toggles.toggle(key) })

  return (
    <>
      <ExpandableFormCard title="Display Name" subtitle="A short, memorable, unique name for this deployment target." summary={name.trim() || undefined} {...card('displayName')}>
        <FormField label="Display name" value={name} onChange={onName} />
      </ExpandableFormCard>

      {between}

      <ExpandableFormCard title="Environments" subtitle="Choose at least one environment for the deployment target." summary={environments.length ? namesOf(environments, environmentOptions) : undefined} {...card('environments')}>
        <MultiSelectField label="Select environments" options={environmentOptions} loading={loadingEnvironments} value={environments} onChange={onEnvironments} />
      </ExpandableFormCard>

      <ExpandableFormCard title={<span className="inline-flex items-center gap-1">Target Tags <InfoHint /></span>} subtitle="Add at least one target tag to make this deployment target selectable by deployment and runbook processes." summary={tags.length ? tags.join(', ') : undefined} {...card('targetTags')}>
        <TargetTagsField tags={tags} setTags={setTags} tagOptions={tagOptions} />
        <NoteBlock>You are required to add at least one target tag.</NoteBlock>
      </ExpandableFormCard>
    </>
  )
}

// ── Status notes for the install / verify steps ──────────────────────────────

export function WaitingNote({ timedOut, waiting, timeout }: { timedOut: boolean; waiting: React.ReactNode; timeout: React.ReactNode }) {
  if (timedOut) return <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800" role="alert">{timeout}</div>

  return (
    <div className="flex items-center gap-3 rounded-lg border border-sky-100 bg-sky-50 px-4 py-3 text-[13px] text-slate-700" aria-live="polite">
      <span className="sq-btn-spinner" style={{ color: '#0d80d8' }} aria-hidden />
      {waiting}
    </div>
  )
}

export function ScriptBlock({ label, script, onCopy }: { label: React.ReactNode; script: string; onCopy: () => void }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-1.5">
        <span className="text-[13px] font-medium text-slate-700">{label}</span>
        <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onCopy} disabled={!script}>Copy</button>
      </div>
      <pre className="m-0 overflow-x-auto whitespace-pre-wrap break-all bg-slate-900 p-4 text-[13px] leading-relaxed text-slate-100">{script}</pre>
    </div>
  )
}

export async function copyText(text: string, success = 'Copied', empty = 'Nothing to copy'): Promise<void> {
  const value = text.trim()

  if (!value) {
    message.warning(empty)
    return
  }

  try {
    await navigator.clipboard.writeText(value)
    message.success(success)
  } catch (error) {
    console.error('Failed to copy', error)
    message.error('Failed to copy')
  }
}
