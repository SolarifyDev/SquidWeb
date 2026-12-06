import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Select, Radio, message, Checkbox } from 'antd'
import { CloseCircleFilled, ExclamationCircleFilled, SearchOutlined } from '@ant-design/icons'
import { useDelayedLoading } from 'components/ui/SmoothLoading'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import { getReleases, type ReleaseDto } from 'pages/apis/release'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import { getProjectProgression, type ProjectProgression } from 'pages/apis/projectProgression'
import { getMachines, type MachineDto } from 'pages/apis/machine'
import { getDeploymentSteps, type DeploymentStepDto } from 'pages/apis/deploymentProcess'
import { createDeployment, previewDeployment, type DeploymentPreviewResult } from 'pages/apis/deployment'
import { CollapsibleSection, ExpandAllContext, SectionDepthContext, type ExpandAllSignal } from './step-editors/shared/CollapsibleSection'
import { Empty } from './step-editors/shared/Summary'
import { DeployButton, useDeployShortcut, useDeploySubmit, type DeployOutcome } from './deployCreateDeployButton'
import { EnvironmentChip, OptionSummaryText, PreviewTable, type PreviewRowModel } from './deployCreatePreview'
import {
  FAILURE_MODE_LABEL,
  blockingProblems,
  buildDeploymentRequestPayload,
  currentVersionByEnvironment,
  deployDisabledReason,
  excludedStepsSummary,
  failureModeSummary,
  filterStepCandidates,
  inferTargetMode,
  initialEnvironmentSelection,
  overlappingMachineIds,
  parsePreselectedEnvironmentIds,
  partitionCreatedDeployments,
  pluralize,
  previewProblemsHeadline,
  retainAllowedMachines,
  retainTargetModes,
  scheduleSummary,
  skipActionIdsFor,
  targetSelectionSummary,
  toCreateDeploymentCommand,
  toIsoOrUndefined,
  toStepCandidates,
  type CreatedDeployment,
  type DeploymentTargetMode,
  type FailureMode,
  type PreviewProblem,
  type ScheduleMode,
  type StepCandidate,
} from './deployCreateModel'

interface MachineOption {
  value: string
  label: string
}

interface PreviewValidation {
  isValid: boolean
  problems: PreviewProblem[]
  byEnvironment: Record<number, DeploymentPreviewResult>
}

const PREVIEW_DEBOUNCE_MS = 400
const FAILURE_MODES: FailureMode[] = ['Off', 'EnvironmentDefault', 'On']
const ROUNDED_INPUT = 'mt-1.5 w-full rounded-[10px] border border-black/[0.12] bg-white px-3 py-2 text-[13.5px] text-[#18181b] outline-none transition-all focus:border-squid-blue focus:ring-[3px] focus:ring-squid-blue/15'

// ── Data loading ─────────────────────────────────────────────────────────────

async function findRelease(projectId: number, channels: ChannelDto[], version: string): Promise<ReleaseDto | null> {
  const res = await getReleases({ projectId, pageSize: 200 }).catch(() => null)
  const match = res?.releases.find((r) => r.version === version)
  if (match) return match

  if (channels.length === 0) return null

  const responses = await Promise.all(channels.map((ch) => getReleases({ projectId, channelId: ch.id, pageSize: 200 }).catch(() => null)))

  return responses.flatMap((r) => r?.releases ?? []).find((rel) => rel.version === version) ?? null
}

function labelFilter(input: string, option?: { label?: React.ReactNode }): boolean {
  return String(option?.label ?? '').toLowerCase().includes(input.toLowerCase())
}

function toggleId(ids: number[], id: number): number[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

// ── Header & notices ─────────────────────────────────────────────────────────

function Breadcrumb({ basePath, release }: { basePath: string; release: ReleaseDto }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[13px]">
      <Link to={`${basePath}/releases`} className="text-squid-blue hover:underline">Releases</Link>
      <span className="text-slate-300">/</span>
      <Link to={`${basePath}/releases/${encodeURIComponent(release.version)}?releaseId=${release.id}`} className="tabular-nums text-squid-blue hover:underline">{release.version}</Link>
    </nav>
  )
}

function DeployHeader({ basePath, release, disabledReason, deploying, onDeploy, onExpandAll }: { basePath: string; release: ReleaseDto; disabledReason: string | null; deploying: boolean; onDeploy: () => void; onExpandAll: (open: boolean) => void }) {
  return (
    <header className="sticky top-0 z-10 rounded-[14px] border border-black/[0.08] bg-white/95 px-6 pb-3.5 pt-5 shadow-card backdrop-blur-md">
      <Breadcrumb basePath={basePath} release={release} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <h1 className="m-0 text-[22px] font-semibold tracking-[-0.02em] text-[#18181b]">
            Deploy release <span className="tabular-nums">{release.version}</span>
          </h1>
          {!deploying && disabledReason == null ? (
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50 px-2.5 py-0.5 text-[11.5px] font-medium text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Ready
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          {disabledReason && !deploying && <span key={disabledReason} className="sq-swap text-[13px] text-[#71717a]">{disabledReason}</span>}
          <DeployButton deploying={deploying} disabledReason={disabledReason} onDeploy={onDeploy} />
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        <div className="inline-flex items-center rounded-lg border border-black/[0.08] bg-[#fafaf9] p-0.5">
          <button
            type="button"
            className="rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#52525b] transition-colors hover:bg-white hover:text-[#18181b] cursor-pointer"
            onClick={() => onExpandAll(true)}
          >
            Expand all
          </button>
          <span className="h-3 w-px bg-black/[0.08]" aria-hidden />
          <button
            type="button"
            className="rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[#52525b] transition-colors hover:bg-white hover:text-[#18181b] cursor-pointer"
            onClick={() => onExpandAll(false)}
          >
            Collapse all
          </button>
        </div>
      </div>
    </header>
  )
}

function PreviewProblemsCard({ problems, loading }: { problems: PreviewProblem[]; loading: boolean }) {
  return (
    <div role="status" className={`animate-step-enter flex gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-4 transition-opacity ${loading ? 'opacity-60' : ''}`}>
      <ExclamationCircleFilled className="mt-0.5 text-base text-amber-500" />
      <div className="min-w-0">
        <div className="text-sm font-semibold text-amber-900">{previewProblemsHeadline(problems)}</div>
        <ul className="m-0 mt-1.5 list-none space-y-1 p-0 text-[13px] text-amber-900/80">
          {problems.map((problem, index) => <li key={`${problem.environment}-${index}`}>{problem.environment && <EnvironmentChip name={problem.environment} />} {problem.reason}</li>)}
        </ul>
      </div>
    </div>
  )
}

function DeployErrorCard({ error }: { error: string }) {
  return (
    <div role="alert" className="animate-step-enter flex gap-3 rounded-xl border border-rose-200 bg-rose-50/70 px-5 py-4">
      <CloseCircleFilled className="mt-0.5 text-base text-rose-500" />
      <div className="min-w-0">
        <div className="text-sm font-semibold text-rose-900">The deployment was not created</div>
        <div className="mt-1 text-[13px] text-rose-900/80">{error}</div>
      </div>
    </div>
  )
}

function PageSkeleton() {
  const revealed = useDelayedLoading(true, 150)

  return (
    <div
      className="mx-auto w-full max-w-[1160px] transition-opacity duration-300 ease-out"
      style={{ opacity: revealed ? 1 : 0 }}
    >
      <div className="space-y-4" aria-busy="true" aria-label="Loading deployment options">
        <div className="relative overflow-hidden space-y-3 rounded-[14px] border border-black/[0.08] bg-white px-6 py-5 shadow-card">
          <div className="sq-loading-sheen" style={{ opacity: revealed ? 1 : 0 }} aria-hidden="true" />
          <span className="sq-skeleton block h-3 w-28" />
          <span className="sq-skeleton block h-6 w-64" />
        </div>
        <div className="divide-y divide-black/[0.05] rounded-[14px] border border-black/[0.08] bg-white shadow-card">
          {[220, 120, 180, 260].map((width) => <div key={width} className="flex gap-4 px-5 py-4"><span className="sq-skeleton block h-3 w-[180px]" /><span className="sq-skeleton block h-3" style={{ width }} /></div>)}
        </div>
      </div>
    </div>
  )
}

// ── Option sections ──────────────────────────────────────────────────────────

function OptionsCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="animate-step-enter divide-y divide-black/[0.06] rounded-[14px] border border-black/[0.08] bg-white shadow-card overflow-hidden" style={{ animationDelay: '40ms' }}>
      <SectionDepthContext.Provider value={1}>{children}</SectionDepthContext.Provider>
    </div>
  )
}

function EnvironmentsSummary({ names }: { names: string[] }) {
  if (names.length === 0) return <Empty>No environments selected</Empty>

  return <span className="inline-flex flex-wrap gap-1.5">{names.map((name) => <EnvironmentChip key={name} name={name} />)}</span>
}

function EnvironmentsSection({ selectedEnvIds, options, selectedNames, defaultOpen, onChange }: { selectedEnvIds: number[]; options: { value: number; label: string }[]; selectedNames: string[]; defaultOpen: boolean; onChange: (ids: number[]) => void }) {
  return (
    <CollapsibleSection title="Environments" subtitle="Select one or many environments" summary={<EnvironmentsSummary names={selectedNames} />} defaultOpen={defaultOpen}>
      <Select mode="multiple" className="w-full" showSearch allowClear maxTagCount="responsive" value={selectedEnvIds} onChange={onChange} options={options} optionFilterProp="label" filterOption={labelFilter} placeholder="Select environments" aria-label="Environments that this release will be deployed to" />
    </CollapsibleSection>
  )
}

function QueueTimeInputs({ queueTime, queueTimeExpiry, onQueueTimeChange, onQueueTimeExpiryChange }: { queueTime: string; queueTimeExpiry: string; onQueueTimeChange: (value: string) => void; onQueueTimeExpiryChange: (value: string) => void }) {
  return (
    <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
      <label className="block text-[12.5px] font-medium text-[#52525b]">
        Queue time
        <input type="datetime-local" value={queueTime} onChange={(e) => onQueueTimeChange(e.target.value)} className={ROUNDED_INPUT} />
      </label>
      <label className="block text-[12.5px] font-medium text-[#52525b]">
        Queue time expiry
        <input type="datetime-local" value={queueTimeExpiry} onChange={(e) => onQueueTimeExpiryChange(e.target.value)} className={ROUNDED_INPUT} />
      </label>
    </div>
  )
}

function WhenSection({ mode, queueTime, queueTimeExpiry, onModeChange, onQueueTimeChange, onQueueTimeExpiryChange }: { mode: ScheduleMode; queueTime: string; queueTimeExpiry: string; onModeChange: (mode: ScheduleMode) => void; onQueueTimeChange: (value: string) => void; onQueueTimeExpiryChange: (value: string) => void }) {
  return (
    <CollapsibleSection title="When" subtitle="Choose when to start the deployment" summary={<OptionSummaryText summary={scheduleSummary(mode, queueTime)} />}>
      <Radio.Group value={mode} onChange={(e) => onModeChange(e.target.value)} className="flex flex-col gap-1.5">
        <Radio value="now">Now <span className="text-slate-400">(default)</span></Radio>
        <Radio value="later">Later</Radio>
      </Radio.Group>
      {mode === 'later' && <QueueTimeInputs queueTime={queueTime} queueTimeExpiry={queueTimeExpiry} onQueueTimeChange={onQueueTimeChange} onQueueTimeExpiryChange={onQueueTimeExpiryChange} />}
    </CollapsibleSection>
  )
}

function StepFilterBar({ filterText, onFilterChange, onExcludeAll, onIncludeAll }: { filterText: string; onFilterChange: (value: string) => void; onExcludeAll: () => void; onIncludeAll: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <label className="flex h-8 max-w-[17rem] flex-1 items-center gap-2 rounded-lg border border-black/[0.1] bg-[#fafaf9] px-2.5 transition-colors focus-within:border-squid-blue focus-within:bg-white focus-within:ring-[3px] focus-within:ring-squid-blue/12">
        <SearchOutlined className="flex-shrink-0 text-[12px] text-[#a1a1aa]" />
        <input type="search" value={filterText} onChange={(e) => onFilterChange(e.target.value)} placeholder="Filter steps…" aria-label="Filter steps by name" className="flex-1 border-0 bg-transparent text-[13px] text-[#18181b] outline-none placeholder:text-[#a1a1aa]" />
      </label>
      <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" title="Excludes every step that isn't required" onClick={onExcludeAll}>Select all</button>
      <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" title="Clears all excluded steps" onClick={onIncludeAll}>Deselect all</button>
    </div>
  )
}

function StepExclusionItem({ step, excluded, onChange }: { step: StepCandidate; excluded: boolean; onChange: (excluded: boolean) => void }) {
  return (
    <li className="py-1">
      <Checkbox checked={excluded} disabled={step.isRequired} onChange={(e) => onChange(e.target.checked)}>
        <span className={`text-sm ${step.isRequired ? 'text-slate-400' : 'text-slate-700'}`}>
          <span className={excluded ? 'line-through decoration-slate-400' : ''}><span className="tabular-nums text-slate-400">{step.stepOrder}.</span> {step.name}</span>
          {excluded && <span className="text-slate-500"> (excluded)</span>}
        </span>
      </Checkbox>
      {step.isRequired && <div className="pl-6 text-xs text-slate-400">This step is marked as required</div>}
    </li>
  )
}

function ExcludedStepsSection({ candidates, excludedStepIds, onExcludedChange }: { candidates: StepCandidate[]; excludedStepIds: number[]; onExcludedChange: (ids: number[]) => void }) {
  const [filterText, setFilterText] = useState('')
  const visible = filterStepCandidates(candidates, filterText)

  const setExcluded = (stepId: number, excluded: boolean) => onExcludedChange(excluded ? Array.from(new Set([...excludedStepIds, stepId])) : excludedStepIds.filter((id) => id !== stepId))

  return (
    <CollapsibleSection title="Excluded steps" subtitle="Select steps to skip in this deployment" summary={<OptionSummaryText summary={excludedStepsSummary(excludedStepIds.length)} />}>
      <StepFilterBar filterText={filterText} onFilterChange={setFilterText} onExcludeAll={() => onExcludedChange(candidates.filter((step) => !step.isRequired).map((step) => step.stepId))} onIncludeAll={() => onExcludedChange([])} />
      <ul className="m-0 list-none p-0">
        {visible.map((step) => <StepExclusionItem key={step.stepId} step={step} excluded={excludedStepIds.includes(step.stepId)} onChange={(excluded) => setExcluded(step.stepId, excluded)} />)}
        {visible.length === 0 && <li className="text-sm text-slate-500">No matching steps.</li>}
      </ul>
    </CollapsibleSection>
  )
}

function FailureModeSection({ mode, onChange }: { mode: FailureMode; onChange: (mode: FailureMode) => void }) {
  return (
    <CollapsibleSection title="Failure mode" subtitle="Choose what happens when a deployment error occurs" summary={<OptionSummaryText summary={failureModeSummary(mode)} />}>
      <Radio.Group value={mode} onChange={(e) => onChange(e.target.value)} className="flex flex-col gap-1.5">
        {FAILURE_MODES.map((item) => <Radio key={item} value={item}>{FAILURE_MODE_LABEL[item]}{failureModeSummary(item).isDefault && <span className="text-slate-400"> (default)</span>}</Radio>)}
      </Radio.Group>
      <p className="m-0 text-[13px] leading-5 text-slate-500">
        With guided failure mode, Squid pauses on an error so you can correct it before proceeding. Otherwise any error fails the deployment.
      </p>
    </CollapsibleSection>
  )
}

// ── Per-environment target selection ─────────────────────────────────────────

function MachineSelect({ value, options, onChange }: { value: string[]; options: MachineOption[]; onChange: (ids: string[]) => void }) {
  return (
    <div className="pb-1 pl-6">
      <Select mode="multiple" className="w-full" value={value} onChange={onChange} options={options} optionFilterProp="label" filterOption={labelFilter} placeholder="Select targets" />
    </div>
  )
}

interface TargetEditorProps {
  mode: DeploymentTargetMode
  specificIds: string[]
  excludedIds: string[]
  options: MachineOption[]
  overlappingNames: string[]
  onModeChange: (mode: DeploymentTargetMode) => void
  onSpecificChange: (ids: string[]) => void
  onExcludedChange: (ids: string[]) => void
}

function TargetEditor({ mode, specificIds, excludedIds, options, overlappingNames, onModeChange, onSpecificChange, onExcludedChange }: TargetEditorProps) {
  return (
    <>
      <Radio.Group value={mode} onChange={(e) => onModeChange(e.target.value)} className="flex flex-col gap-1.5">
        <Radio value="AllApplicable">Include all applicable deployment targets <span className="text-slate-400">(default)</span></Radio>
        <Radio value="IncludeSpecific">Include specific deployment targets</Radio>
        {mode === 'IncludeSpecific' && <MachineSelect value={specificIds} options={options} onChange={onSpecificChange} />}
        <Radio value="ExcludeSpecific">Exclude specific deployment targets</Radio>
        {mode === 'ExcludeSpecific' && <MachineSelect value={excludedIds} options={options} onChange={onExcludedChange} />}
      </Radio.Group>
      {overlappingNames.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">Specific and excluded targets overlap: {overlappingNames.join(', ')}</div>}
    </>
  )
}

function PreviewCard({ count, children }: { count: number; children: React.ReactNode }) {
  return (
    <section className="animate-step-enter overflow-hidden rounded-[14px] border border-black/[0.08] bg-white shadow-card" style={{ animationDelay: '80ms' }}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 bg-[#fafaf9] px-5 py-3.5 shadow-[inset_0_-1px_0_rgba(24,24,27,0.06)]">
        <h2 className="m-0 text-[13.5px] font-semibold text-[#18181b]">Preview and customize</h2>
        <span className="text-[12.5px] text-[#71717a]"><span className="tabular-nums font-medium text-[#3f3f46]">{pluralize(count, 'deployment')}</span> will be created. Expand a row to customize it.</span>
      </div>
      {children}
    </section>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

const DeployCreate: React.FC = () => {
  const navigate = useNavigate()
  const { spaceId, projectName, version } = useParams<{ spaceId: string, projectName: string, version: string }>()
  const [searchParams] = useSearchParams()
  const preselectedEnvIds = useMemo(() => parsePreselectedEnvironmentIds(searchParams), [searchParams])

  const [loading, setLoading] = useState(true)
  const [release, setRelease] = useState<ReleaseDto | null>(null)
  const [progression, setProgression] = useState<ProjectProgression | null>(null)
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([])
  const [machines, setMachines] = useState<MachineDto[]>([])
  const [steps, setSteps] = useState<DeploymentStepDto[]>([])
  const [availableEnvIds, setAvailableEnvIds] = useState<number[]>([])
  const [selectedEnvIds, setSelectedEnvIds] = useState<number[]>([])
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>('now')
  const [queueTimeInput, setQueueTimeInput] = useState('')
  const [queueTimeExpiryInput, setQueueTimeExpiryInput] = useState('')
  const [specificMachineIdsByEnvironment, setSpecificMachineIdsByEnvironment] = useState<Record<number, string[]>>({})
  const [excludedMachineIdsByEnvironment, setExcludedMachineIdsByEnvironment] = useState<Record<number, string[]>>({})
  const [deploymentTargetModeByEnvironment, setDeploymentTargetModeByEnvironment] = useState<Record<number, DeploymentTargetMode>>({})
  const [excludedStepIds, setExcludedStepIds] = useState<number[]>([])
  const [failureMode, setFailureMode] = useState<FailureMode>('Off')
  const [validationLoading, setValidationLoading] = useState(false)
  const [validationPassed, setValidationPassed] = useState(false)
  const [previewProblems, setPreviewProblems] = useState<PreviewProblem[]>([])
  const [validationByEnvironment, setValidationByEnvironment] = useState<Record<number, DeploymentPreviewResult>>({})
  const [expandedPreviewRows, setExpandedPreviewRows] = useState<number[]>([])
  const [deployError, setDeployError] = useState<string | null>(null)
  const [expandAllSignal, setExpandAllSignal] = useState<ExpandAllSignal | null>(null)

  const { project: contextProject } = useProjectContext()
  const basePath = `/${spaceId}/projects/${encodeURIComponent(projectName ?? '')}`

  useEffect(() => {
    if (!projectName || !version) {
      setLoading(false)
      return
    }

    setLoading(true)

    ;(async () => {
      try {
        const foundProject = await resolveActiveProject(projectName, contextProject)
        if (!foundProject) return

        const [chanRes, progRes, envRes, machineRes, stepRes] = await Promise.all([
          getChannels({ projectId: foundProject.id, pageSize: 1000 }).catch(() => null),
          getProjectProgression(foundProject.id).catch(() => null),
          getEnvironments({ pageSize: 1000 }).catch(() => null),
          getMachines({ pageSize: 2000, spaceId: foundProject.spaceId }).catch(() => null),
          getDeploymentSteps({ processId: foundProject.deploymentProcessId, pageIndex: 1, pageSize: 2000 }).catch(() => null),
        ])

        const channels = chanRes?.channels.filter((c) => c.projectId === foundProject.id) ?? []
        const decodedVersion = decodeURIComponent(version)
        setRelease(await findRelease(foundProject.id, channels, decodedVersion))
        setProgression(progRes ?? null)
        setEnvironments(envRes?.environments ?? [])
        setMachines(machineRes?.machines ?? [])
        setSteps(stepRes?.steps ?? [])

        const nextEnvIds = progRes?.releases.find((rp) => rp.release.version === decodedVersion)?.nextDeployments ?? []
        setAvailableEnvIds(nextEnvIds)
        setSelectedEnvIds(initialEnvironmentSelection(preselectedEnvIds, nextEnvIds))
      } catch {
        message.error('Failed to load deployment data.')
      } finally {
        setLoading(false)
      }
    })()
  }, [projectName, version, preselectedEnvIds])

  const envMap = useMemo(() => new Map(environments.map((e) => [e.id, e])), [environments])
  const environmentName = useCallback((id: number) => envMap.get(id)?.name ?? `Environment ${id}`, [envMap])
  const envOptions = useMemo(() => availableEnvIds.map((id) => ({ value: id, label: environmentName(id) })), [availableEnvIds, environmentName])
  const machineNameById = useMemo(() => new Map(machines.map((machine) => [String(machine.id), machine.name])), [machines])

  const machineOptionsByEnvironment = useMemo<Record<number, MachineOption[]>>(() => {
    const enabledMachines = machines.filter((machine) => !machine.isDisabled).sort((a, b) => a.name.localeCompare(b.name))

    return Object.fromEntries(selectedEnvIds.map((envId) => [envId, enabledMachines.filter((machine) => machine.environmentIds.includes(envId)).map((machine) => ({ value: String(machine.id), label: machine.name }))]))
  }, [machines, selectedEnvIds])

  useEffect(() => {
    setSpecificMachineIdsByEnvironment((prev) => retainAllowedMachines(prev, selectedEnvIds, machineOptionsByEnvironment))
    setExcludedMachineIdsByEnvironment((prev) => retainAllowedMachines(prev, selectedEnvIds, machineOptionsByEnvironment))
  }, [machineOptionsByEnvironment, selectedEnvIds])

  useEffect(() => {
    setDeploymentTargetModeByEnvironment((prev) => retainTargetModes(prev, selectedEnvIds, specificMachineIdsByEnvironment, excludedMachineIdsByEnvironment))
  }, [selectedEnvIds, specificMachineIdsByEnvironment, excludedMachineIdsByEnvironment])

  const stepCandidates = useMemo(() => toStepCandidates(steps), [steps])
  const skipActionIds = useMemo(() => skipActionIdsFor(stepCandidates, excludedStepIds), [stepCandidates, excludedStepIds])
  const currentVersions = useMemo(() => currentVersionByEnvironment(progression), [progression])
  const queueTime = useMemo(() => (scheduleMode === 'later' ? toIsoOrUndefined(queueTimeInput) : undefined), [scheduleMode, queueTimeInput])
  const queueTimeExpiry = useMemo(() => (scheduleMode === 'later' ? toIsoOrUndefined(queueTimeExpiryInput) : undefined), [scheduleMode, queueTimeExpiryInput])

  const targetModeFor = useCallback((envId: number) => deploymentTargetModeByEnvironment[envId] ?? inferTargetMode(specificMachineIdsByEnvironment[envId] ?? [], excludedMachineIdsByEnvironment[envId] ?? []), [deploymentTargetModeByEnvironment, specificMachineIdsByEnvironment, excludedMachineIdsByEnvironment])

  const buildPayload = useCallback((environmentId: number) => buildDeploymentRequestPayload({
    releaseId: release?.id ?? 0,
    environmentId,
    environmentName: environmentName(environmentId),
    failureMode,
    queueTime,
    queueTimeExpiry,
    targetMode: deploymentTargetModeByEnvironment[environmentId] ?? 'AllApplicable',
    specificMachineIds: specificMachineIdsByEnvironment[environmentId] ?? [],
    excludedMachineIds: excludedMachineIdsByEnvironment[environmentId] ?? [],
    skipActionIds,
  }), [release?.id, environmentName, failureMode, queueTime, queueTimeExpiry, deploymentTargetModeByEnvironment, specificMachineIdsByEnvironment, excludedMachineIdsByEnvironment, skipActionIds])

  const runEnvironmentValidation = useCallback(async (environmentIds: number[], signal?: AbortSignal): Promise<PreviewValidation> => {
    if (!release || environmentIds.length === 0) return { isValid: false, problems: [{ reason: 'Please select at least one environment.' }], byEnvironment: {} }

    const problems: PreviewProblem[] = []
    const byEnvironment: Record<number, DeploymentPreviewResult> = {}

    for (const envId of environmentIds) {
      const result = await previewDeployment({ deploymentRequestPayload: buildPayload(envId) }, { signal })
      byEnvironment[envId] = result

      if (!result.canDeploy) problems.push(...blockingProblems(environmentName(envId), result.blockingReasons))
    }

    return { isValid: problems.length === 0, problems, byEnvironment }
  }, [release, environmentName, buildPayload])

  const applyValidation = useCallback((validation: PreviewValidation) => {
    setValidationPassed(validation.isValid)
    setPreviewProblems(validation.problems)
    setValidationByEnvironment(validation.byEnvironment)
  }, [])

  // The last preview stays on screen (dimmed) while the next one loads, so the table and problems don't flicker.
  useEffect(() => {
    if (!release || selectedEnvIds.length === 0) {
      applyValidation({ isValid: false, problems: [], byEnvironment: {} })
      setValidationLoading(false)
      return
    }

    setValidationLoading(true)
    setValidationPassed(false)

    const controller = new AbortController()
    const timeoutId = window.setTimeout(async () => {
      try {
        const result = await runEnvironmentValidation(selectedEnvIds, controller.signal)
        if (!controller.signal.aborted) applyValidation(result)
      } catch (error: any) {
        if (!controller.signal.aborted) applyValidation({ isValid: false, problems: [{ reason: error?.message || 'Failed to load deployment preview.' }], byEnvironment: {} })
      } finally {
        if (!controller.signal.aborted) setValidationLoading(false)
      }
    }, PREVIEW_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timeoutId)
      controller.abort()
    }
  }, [release?.id, selectedEnvIds, queueTime, queueTimeExpiry, deploymentTargetModeByEnvironment, specificMachineIdsByEnvironment, excludedMachineIdsByEnvironment, skipActionIds, runEnvironmentValidation, applyValidation])

  // ── Deploy ──

  const createDeploymentFor = async (envId: number): Promise<CreatedDeployment> => {
    const result = await createDeployment(toCreateDeploymentCommand(buildPayload(envId)))

    return { environmentId: envId, deploymentId: result.deployment.id, taskId: result.taskId }
  }

  const showDeployError = (error: string): DeployOutcome => {
    setDeployError(error)
    message.error(error)
    return 'stayed'
  }

  const rejectByPreview = (validation: PreviewValidation): DeployOutcome => {
    applyValidation(validation)
    message.error('Deployment preview failed. Please review the reasons.')
    return 'stayed'
  }

  const openCreatedDeployments = (succeeded: CreatedDeployment[], deployedRelease: ReleaseDto): DeployOutcome => {
    const releasePath = `${basePath}/releases/${encodeURIComponent(deployedRelease.version)}`
    message.success(`Deployment to ${succeeded.map((item) => envMap.get(item.environmentId)?.name).filter(Boolean).join(', ')} created.`)

    if (succeeded.length === 1) navigate(`${releasePath}/deployments/${succeeded[0].deploymentId}`, { state: { taskId: succeeded[0].taskId, environmentId: succeeded[0].environmentId } })
    else navigate(`${releasePath}?releaseId=${deployedRelease.id}`)

    return 'navigated'
  }

  // Keep only the failed environments selected so a retry doesn't deploy the successful ones twice.
  const reportFailedEnvironments = (succeededCount: number, failedEnvironmentIds: number[]): DeployOutcome => {
    const failedNames = failedEnvironmentIds.map(environmentName).join(', ')
    if (succeededCount === 0) return showDeployError(`Failed to create deployments: ${failedNames}.`)

    setSelectedEnvIds(failedEnvironmentIds)
    setDeployError(`Created ${pluralize(succeededCount, 'deployment')}, but ${failedEnvironmentIds.length} failed: ${failedNames}. Deploy again to retry them.`)
    message.warning(`Created ${succeededCount} deployment(s), failed ${failedEnvironmentIds.length}: ${failedNames}.`)
    return 'stayed'
  }

  const deploy = async (): Promise<DeployOutcome> => {
    setDeployError(null)
    if (!release || selectedEnvIds.length === 0) return showDeployError('Please select at least one environment.')

    try {
      const validation = await runEnvironmentValidation(selectedEnvIds)
      if (!validation.isValid) return rejectByPreview(validation)

      setValidationByEnvironment(validation.byEnvironment)

      const settled = await Promise.allSettled(selectedEnvIds.map(createDeploymentFor))
      const { succeeded, failedEnvironmentIds } = partitionCreatedDeployments(selectedEnvIds, settled)

      if (failedEnvironmentIds.length === 0) return openCreatedDeployments(succeeded, release)

      return reportFailedEnvironments(succeeded.length, failedEnvironmentIds)
    } catch (error: any) {
      return showDeployError(error?.message || 'Failed to create deployment.')
    }
  }

  const { deploying, submit } = useDeploySubmit(deploy)
  const disabledReason = deployDisabledReason({ environmentCount: selectedEnvIds.length, previewLoading: validationLoading, previewPassed: validationPassed })

  useDeployShortcut(disabledReason == null && !deploying, submit)

  // ── Target selection ──

  const setDeploymentTargetMode = (envId: number, mode: DeploymentTargetMode) => {
    setDeploymentTargetModeByEnvironment((prev) => ({ ...prev, [envId]: mode }))
    if (mode !== 'IncludeSpecific') setSpecificMachineIdsByEnvironment((prev) => ({ ...prev, [envId]: [] }))
    if (mode !== 'ExcludeSpecific') setExcludedMachineIdsByEnvironment((prev) => ({ ...prev, [envId]: [] }))
  }

  const renderTargetEditor = (envId: number) => {
    const specificIds = specificMachineIdsByEnvironment[envId] ?? []
    const excludedIds = excludedMachineIdsByEnvironment[envId] ?? []
    const overlappingNames = overlappingMachineIds(specificIds, excludedIds).map((id) => machineNameById.get(id) ?? id)

    return <TargetEditor mode={targetModeFor(envId)} specificIds={specificIds} excludedIds={excludedIds} options={machineOptionsByEnvironment[envId] ?? []} overlappingNames={overlappingNames} onModeChange={(mode) => setDeploymentTargetMode(envId, mode)} onSpecificChange={(ids) => setSpecificMachineIdsByEnvironment((prev) => ({ ...prev, [envId]: ids }))} onExcludedChange={(ids) => setExcludedMachineIdsByEnvironment((prev) => ({ ...prev, [envId]: ids }))} />
  }

  const toPreviewRow = (envId: number): PreviewRowModel => ({
    envId,
    envName: environmentName(envId),
    currentVersion: currentVersions.get(envId) ?? null,
    preview: validationByEnvironment[envId],
    includedStepCount: stepCandidates.filter((step) => !excludedStepIds.includes(step.stepId)).length,
    targetSummary: targetSelectionSummary(targetModeFor(envId), specificMachineIdsByEnvironment[envId]?.length ?? 0, excludedMachineIdsByEnvironment[envId]?.length ?? 0),
    targetEditor: renderTargetEditor(envId),
  })

  const broadcastExpandAll = (open: boolean) => setExpandAllSignal((prev) => ({ open, version: (prev?.version ?? 0) + 1 }))

  if (loading) return <PageSkeleton />
  if (!release) return <div className="p-6 text-slate-500">Release not found.</div>

  const previewEnvIds = selectedEnvIds.filter((id) => envMap.has(id))

  return (
    <div className="mx-auto w-full max-w-[1160px] px-6 py-5 sq-page-enter">
      <ExpandAllContext.Provider value={expandAllSignal}>
        <div className="space-y-4">
          <DeployHeader basePath={basePath} release={release} disabledReason={disabledReason} deploying={deploying} onDeploy={submit} onExpandAll={broadcastExpandAll} />

          {deployError && <DeployErrorCard error={deployError} />}
          {previewProblems.length > 0 && <PreviewProblemsCard problems={previewProblems} loading={validationLoading} />}

          <OptionsCard>
            <EnvironmentsSection selectedEnvIds={selectedEnvIds} options={envOptions} selectedNames={previewEnvIds.map(environmentName)} defaultOpen={preselectedEnvIds.length === 0} onChange={setSelectedEnvIds} />
            <WhenSection mode={scheduleMode} queueTime={queueTimeInput} queueTimeExpiry={queueTimeExpiryInput} onModeChange={setScheduleMode} onQueueTimeChange={setQueueTimeInput} onQueueTimeExpiryChange={setQueueTimeExpiryInput} />
            <ExcludedStepsSection candidates={stepCandidates} excludedStepIds={excludedStepIds} onExcludedChange={setExcludedStepIds} />
            <FailureModeSection mode={failureMode} onChange={setFailureMode} />
          </OptionsCard>

          {selectedEnvIds.length > 0 && (
            <PreviewCard count={selectedEnvIds.length}>
              <PreviewTable rows={previewEnvIds.map(toPreviewRow)} loading={validationLoading} expandedEnvIds={expandedPreviewRows} onToggleRow={(envId) => setExpandedPreviewRows((prev) => toggleId(prev, envId))} />
            </PreviewCard>
          )}
        </div>
      </ExpandAllContext.Provider>
    </div>
  )
}

export default DeployCreate
