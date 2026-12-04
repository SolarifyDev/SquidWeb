import React from 'react'
import type { DeploymentPreviewResult, DeploymentPreviewStepResult } from 'pages/apis/deployment'
import { CollapsibleSection } from './step-editors/shared/CollapsibleSection'
import { Default, Val } from './step-editors/shared/Summary'
import { availableTargets, pluralize, processLabel, stepPreviewStatus, targetStatus, type OptionSummary, type StatusTone } from './deployCreateModel'
import './deployCreate.css'

export interface PreviewRowModel {
  envId: number
  envName: string
  currentVersion: string | null
  preview?: DeploymentPreviewResult
  includedStepCount: number
  targetSummary: OptionSummary
  targetEditor: React.ReactNode
}

interface PreviewTableProps {
  rows: PreviewRowModel[]
  loading: boolean
  expandedEnvIds: number[]
  onToggleRow: (envId: number) => void
}

const TONE_DOT: Record<StatusTone, string> = {
  healthy: 'bg-[#00874d]',
  warning: 'bg-amber-500',
  none: 'bg-slate-300',
  unknown: 'bg-slate-200',
}

const TONE_TEXT: Record<StatusTone, string> = {
  healthy: 'text-[#00874d]',
  warning: 'text-amber-700',
  none: 'text-slate-500',
  unknown: 'text-slate-400',
}

const COLUMNS = ['Environment', 'Current version', 'Process', 'Targets', 'Target status']
const PREVIEW_TARGET_NAME_LIMIT = 5

export function EnvironmentChip({ name }: { name: string }) {
  return <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-[0.03em] text-slate-700">{name}</span>
}

export function OptionSummaryText({ summary }: { summary: OptionSummary }) {
  return <><Val>{summary.value}</Val>{summary.isDefault && <Default />}</>
}

function StatusText({ tone, label }: { tone: StatusTone; label: string }) {
  return (
    <span className={`inline-flex items-center gap-2 text-sm ${TONE_TEXT[tone]}`}>
      <span className={`h-2 w-2 flex-shrink-0 rounded-full ${TONE_DOT[tone]}`} aria-hidden />
      {label}
    </span>
  )
}

function SkeletonBar({ width }: { width: number }) {
  return <span className="sq-skeleton inline-block h-3 align-middle" style={{ width }} aria-hidden />
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" className={`text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} aria-hidden>
      <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
    </svg>
  )
}

function CurrentVersion({ version }: { version: string | null }) {
  if (!version) return <span className="text-slate-400">Not deployed yet</span>

  return <span className="tabular-nums text-slate-700">{version}</span>
}

function PreviewCell({ loading, children }: { loading: boolean; children: React.ReactNode }) {
  return <td className="px-3.5 py-3 text-[13px] text-[#3f3f46]">{loading ? <SkeletonBar width={72} /> : children}</td>
}

function SummaryRow({ row, loading, open, index, onToggle }: { row: PreviewRowModel; loading: boolean; open: boolean; index: number; onToggle: () => void }) {
  const status = targetStatus(row.preview)

  return (
    <tr className="dc-preview-row animate-step-enter cursor-pointer whitespace-nowrap" style={{ animationDelay: `${index * 40}ms` }} onClick={onToggle}>
      <td className="px-3.5 py-3"><EnvironmentChip name={row.envName} /></td>
      <td className="px-3.5 py-3 text-[13px]"><CurrentVersion version={row.currentVersion} /></td>
      <PreviewCell loading={loading}><span className="tabular-nums">{processLabel(row.preview, row.includedStepCount)}</span></PreviewCell>
      <td className="px-3.5 py-3 text-[13px] text-[#3f3f46]">{row.targetSummary.value}</td>
      <PreviewCell loading={loading}><StatusText tone={status.tone} label={status.label} /></PreviewCell>
      <td className="w-9 px-2 py-3">
        <button type="button" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Customize'} deployment to ${row.envName}`} className="flex items-center rounded p-1 hover:bg-black/[0.04]">
          <Chevron open={open} />
        </button>
      </td>
    </tr>
  )
}

function AvailableTargetsLine({ preview }: { preview: DeploymentPreviewResult }) {
  const names = availableTargets(preview).map((target) => target.machineName).filter(Boolean)
  const hidden = Math.max(names.length - PREVIEW_TARGET_NAME_LIMIT, 0)

  if (names.length > 0) return <p className="m-0 text-xs text-slate-500">Available targets: {names.slice(0, PREVIEW_TARGET_NAME_LIMIT).join(', ')}{hidden > 0 && ` +${hidden} more`}</p>

  return <p className="m-0 text-xs text-slate-500">{preview.canDeploy ? 'No deployment targets required for the selected steps.' : 'No available targets for this environment.'}</p>
}

function StepPreviewItem({ step }: { step: DeploymentPreviewStepResult }) {
  const status = stepPreviewStatus(step)
  const targetNames = step.matchedTargets.map((target) => target.machineName).filter(Boolean)

  return (
    <li className="px-4 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <span className={`text-sm ${step.isApplicable ? 'text-slate-700' : 'text-slate-400'}`}><span className="tabular-nums text-slate-400">{step.stepOrder}.</span> {step.stepName}</span>
        <span className="flex-shrink-0 text-xs"><StatusText tone={status.tone} label={status.label} /></span>
      </div>
      {step.requiredRoles.length > 0 && <div className="mt-0.5 text-xs text-slate-500">Roles: {step.requiredRoles.join(', ')}</div>}
      {targetNames.length > 0 && <div className="mt-0.5 text-xs text-slate-500">Targets: {targetNames.join(', ')}</div>}
    </li>
  )
}

function StepsPreviewSkeleton() {
  return (
    <ul className="m-0 list-none divide-y divide-slate-100 p-0">
      {[180, 140, 200].map((width) => <li key={width} className="px-4 py-3"><SkeletonBar width={width} /></li>)}
    </ul>
  )
}

function StepsPreviewList({ preview }: { preview: DeploymentPreviewResult }) {
  if (preview.steps.length === 0) return <p className="m-0 px-4 py-3 text-sm text-slate-500">No steps available in the deployment preview.</p>

  return <ul className="m-0 list-none divide-y divide-slate-100 p-0">{preview.steps.map((step) => <StepPreviewItem key={step.stepId} step={step} />)}</ul>
}

function StepsPreview({ preview, loading }: { preview?: DeploymentPreviewResult; loading: boolean }) {
  const stepCount = preview ? pluralize(preview.steps.length, 'step') : null

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/70 bg-white">
      <div className="flex items-center justify-between gap-3 bg-[#fbfaf8] px-5 py-3 shadow-[inset_0_-1px_0_rgba(15,23,42,0.07)]">
        <span className="text-sm font-semibold text-slate-800">Deployment steps preview</span>
        {stepCount && <span className="text-xs tabular-nums text-slate-400">{stepCount}</span>}
      </div>
      {preview && <div className="px-4 pt-3"><AvailableTargetsLine preview={preview} /></div>}
      {preview ? <StepsPreviewList preview={preview} /> : loading ? <StepsPreviewSkeleton /> : <p className="m-0 px-4 py-3 text-sm text-slate-500">No preview data.</p>}
    </div>
  )
}

function DetailsRow({ row, loading, open }: { row: PreviewRowModel; loading: boolean; open: boolean }) {
  return (
    <tr className="dc-details-row">
      <td colSpan={COLUMNS.length + 1} className="p-0">
        <div className={`dc-collapse ${open ? 'dc-open' : ''}`}>
          <div>
            <div className={`space-y-3 bg-slate-50/60 px-4 py-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
              <CollapsibleSection title="Deployment targets" subtitle="Choose which deployment targets in this environment receive the deployment" summary={<OptionSummaryText summary={row.targetSummary} />}>
                {row.targetEditor}
              </CollapsibleSection>
              <StepsPreview preview={row.preview} loading={loading} />
            </div>
          </div>
        </div>
      </td>
    </tr>
  )
}

export function PreviewTable({ rows, loading, expandedEnvIds, onToggleRow }: PreviewTableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full border-collapse">
        <thead>
          <tr className="border-b border-black/[0.06]">
            {COLUMNS.map((column) => <th key={column} className="whitespace-nowrap px-3.5 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-[#71717a]">{column}</th>)}
            <th className="w-9" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <React.Fragment key={row.envId}>
              <SummaryRow row={row} loading={loading} open={expandedEnvIds.includes(row.envId)} index={index} onToggle={() => onToggleRow(row.envId)} />
              <DetailsRow row={row} loading={loading} open={expandedEnvIds.includes(row.envId)} />
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
