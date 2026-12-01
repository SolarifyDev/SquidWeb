import type { DeploymentStepDto } from 'pages/apis/deploymentProcess'
import type { ProjectProgression } from 'pages/apis/projectProgression'
import type { CreateDeploymentCommand, DeploymentPreviewResult, DeploymentPreviewStepResult, DeploymentPreviewTargetResult, DeploymentRequestPayload } from 'pages/apis/deployment'

export type DeploymentTargetMode = 'AllApplicable' | 'IncludeSpecific' | 'ExcludeSpecific'
export type FailureMode = 'Off' | 'EnvironmentDefault' | 'On'
export type ScheduleMode = 'now' | 'later'

export interface StepCandidate {
  stepId: number
  stepOrder: number
  name: string
  isRequired: boolean
  actionIds: number[]
}

// A collapsed option row reads "<value>" plus a muted "(default)" while the user hasn't changed it.
export interface OptionSummary {
  value: string
  isDefault: boolean
}

export interface PreviewProblem {
  environment?: string
  reason: string
}

export type StatusTone = 'healthy' | 'warning' | 'none' | 'unknown'

export interface ToneLabel {
  tone: StatusTone
  label: string
}

export interface PayloadInput {
  releaseId: number
  environmentId: number
  environmentName: string
  failureMode: FailureMode
  queueTime?: string
  queueTimeExpiry?: string
  targetMode: DeploymentTargetMode
  specificMachineIds: string[]
  excludedMachineIds: string[]
  skipActionIds: number[]
}

export interface CreatedDeployment {
  environmentId: number
  deploymentId: number
  taskId: number
}

export const DEFAULT_FAILURE_MODE: FailureMode = 'Off'

export const FAILURE_MODE_LABEL: Record<FailureMode, string> = {
  Off: 'Do not use guided failure mode',
  EnvironmentDefault: 'Use the default setting from the target environment',
  On: 'Use guided failure mode',
}

// ── Query string ─────────────────────────────────────────────────────────────

export function parseEnvironmentToken(raw: string): number | null {
  const matched = String(raw ?? '').trim().match(/(\d+)$/)
  if (!matched) return null

  const value = Number(matched[1])
  return Number.isFinite(value) ? value : null
}

function environmentTokens(searchParams: URLSearchParams): string[] {
  const tokens = searchParams.getAll('environmentIds').flatMap((value) => value.split(',').map((item) => item.trim()).filter(Boolean))
  const legacyEnvironmentId = searchParams.get('environmentId')

  return legacyEnvironmentId ? [...tokens, legacyEnvironmentId] : tokens
}

// Accepts `environmentIds=Environments-1,Environments-2` (repeatable) and the legacy `environmentId=` key.
export function parsePreselectedEnvironmentIds(searchParams: URLSearchParams): number[] {
  const ids = environmentTokens(searchParams).map(parseEnvironmentToken).filter((id): id is number => id != null)

  return Array.from(new Set(ids))
}

export function initialEnvironmentSelection(preselected: number[], deployable: number[]): number[] {
  const requested = preselected.filter((id) => deployable.includes(id))
  if (requested.length > 0) return requested

  return deployable.slice(0, 1)
}

export function toIsoOrUndefined(localDateTime: string): string | undefined {
  const text = String(localDateTime ?? '').trim()
  if (!text) return undefined

  const date = new Date(text)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

// ── Steps ────────────────────────────────────────────────────────────────────

export function toStepCandidates(steps: DeploymentStepDto[]): StepCandidate[] {
  return [...steps].sort((a, b) => a.stepOrder - b.stepOrder).map((step) => ({ stepId: step.id, stepOrder: step.stepOrder, name: step.name, isRequired: step.isRequired, actionIds: step.actions.filter((action) => !action.isDisabled).map((action) => action.id) }))
}

export function filterStepCandidates(candidates: StepCandidate[], filterText: string): StepCandidate[] {
  const keyword = filterText.trim().toLowerCase()
  if (!keyword) return candidates

  return candidates.filter((step) => step.name.toLowerCase().includes(keyword))
}

export function skipActionIdsFor(candidates: StepCandidate[], excludedStepIds: number[]): number[] {
  return Array.from(new Set(candidates.filter((step) => excludedStepIds.includes(step.stepId)).flatMap((step) => step.actionIds)))
}

// ── Current versions ─────────────────────────────────────────────────────────

// Releases arrive newest first, so the first deployment seen per environment wins (preferring the one marked current).
export function currentVersionByEnvironment(progression: ProjectProgression | null): Map<number, string> {
  const versions = new Map<number, string>()
  if (!progression) return versions

  for (const releaseProgress of progression.releases) {
    for (const [envIdText, deployments] of Object.entries(releaseProgress.deployments ?? {})) {
      const envId = Number(envIdText)
      if (!Number.isFinite(envId) || versions.has(envId) || deployments.length === 0) continue

      versions.set(envId, (deployments.find((item) => item.isCurrent) ?? deployments[0]).releaseVersion)
    }
  }

  return versions
}

// ── Option summaries ─────────────────────────────────────────────────────────

function formatLocalDateTime(localDateTime: string): string {
  return localDateTime.replace('T', ' ')
}

export function scheduleSummary(mode: ScheduleMode, queueTimeInput: string): OptionSummary {
  if (mode === 'now') return { value: 'Now', isDefault: true }

  return { value: queueTimeInput ? `Later, at ${formatLocalDateTime(queueTimeInput)}` : 'Later', isDefault: false }
}

export function pluralize(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

export function excludedStepsSummary(excludedCount: number): OptionSummary {
  if (excludedCount === 0) return { value: 'No steps excluded', isDefault: true }

  return { value: `${pluralize(excludedCount, 'step')} excluded`, isDefault: false }
}

export function failureModeSummary(mode: FailureMode): OptionSummary {
  return { value: FAILURE_MODE_LABEL[mode], isDefault: mode === DEFAULT_FAILURE_MODE }
}

export function inferTargetMode(specificIds: string[], excludedIds: string[]): DeploymentTargetMode {
  if (specificIds.length > 0) return 'IncludeSpecific'

  return excludedIds.length > 0 ? 'ExcludeSpecific' : 'AllApplicable'
}

export function targetSelectionSummary(mode: DeploymentTargetMode, specificCount: number, excludedCount: number): OptionSummary {
  if (mode === 'IncludeSpecific') return { value: specificCount > 0 ? pluralize(specificCount, 'specific target') : 'Specific targets', isDefault: false }
  if (mode === 'ExcludeSpecific') return { value: excludedCount > 0 ? pluralize(excludedCount, 'excluded target') : 'Excluded targets', isDefault: false }

  return { value: 'All included', isDefault: true }
}

// ── Target selection sync (keeps per-environment maps aligned with the selected environments) ──

function sameKeys(prev: Record<number, unknown>, next: Record<number, unknown>): boolean {
  return Object.keys(prev).length === Object.keys(next).length
}

export function retainAllowedMachines(prev: Record<number, string[]>, envIds: number[], optionsByEnvironment: Record<number, { value: string }[]>): Record<number, string[]> {
  let changed = false
  const next: Record<number, string[]> = {}

  for (const envId of envIds) {
    const allowed = new Set((optionsByEnvironment[envId] ?? []).map((option) => option.value))
    const current = prev[envId] ?? []
    next[envId] = current.filter((id) => allowed.has(id))
    if (next[envId].length !== current.length) changed = true
  }

  return changed || !sameKeys(prev, next) ? next : prev
}

export function retainTargetModes(prev: Record<number, DeploymentTargetMode>, envIds: number[], specific: Record<number, string[]>, excluded: Record<number, string[]>): Record<number, DeploymentTargetMode> {
  let changed = false
  const next: Record<number, DeploymentTargetMode> = {}

  for (const envId of envIds) {
    next[envId] = prev[envId] ?? inferTargetMode(specific[envId] ?? [], excluded[envId] ?? [])
    if (prev[envId] !== next[envId]) changed = true
  }

  return changed || !sameKeys(prev, next) ? next : prev
}

export function overlappingMachineIds(specificIds: string[], excludedIds: string[]): string[] {
  const excludedSet = new Set(excludedIds)

  return specificIds.filter((id) => excludedSet.has(id))
}

// ── Request payloads ─────────────────────────────────────────────────────────

function toMachineIds(ids: string[]): number[] {
  return ids.map(Number).filter((id) => Number.isFinite(id) && id > 0)
}

function guidedFailureFor(mode: FailureMode): boolean | undefined {
  if (mode === 'EnvironmentDefault') return undefined

  return mode === 'On'
}

export function buildDeploymentRequestPayload(input: PayloadInput): DeploymentRequestPayload {
  return {
    releaseId: input.releaseId,
    environmentId: input.environmentId,
    name: `Deploy to ${input.environmentName}`,
    comments: '',
    forcePackageDownload: false,
    forcePackageRedeployment: false,
    useGuidedFailure: guidedFailureFor(input.failureMode),
    queueTime: input.queueTime,
    queueTimeExpiry: input.queueTimeExpiry,
    formValues: {},
    specificMachineIds: input.targetMode === 'IncludeSpecific' ? toMachineIds(input.specificMachineIds) : [],
    excludedMachineIds: input.targetMode === 'ExcludeSpecific' ? toMachineIds(input.excludedMachineIds) : [],
    skipActionIds: input.skipActionIds,
  }
}

export function toCreateDeploymentCommand(payload: DeploymentRequestPayload): CreateDeploymentCommand {
  return {
    releaseId: payload.releaseId,
    environmentId: payload.environmentId,
    name: payload.name ?? '',
    comments: '',
    forcePackageDownload: false,
    forcePackageRedeployment: false,
    useGuidedFailure: payload.useGuidedFailure,
    formValues: {},
    queueTime: payload.queueTime,
    queueTimeExpiry: payload.queueTimeExpiry,
    specificMachineIds: (payload.specificMachineIds ?? []).map(String),
    excludedMachineIds: (payload.excludedMachineIds ?? []).map(String),
    skipActionIds: payload.skipActionIds,
  }
}

export function partitionCreatedDeployments(envIds: number[], settled: PromiseSettledResult<CreatedDeployment>[]): { succeeded: CreatedDeployment[], failedEnvironmentIds: number[] } {
  const succeeded = settled.flatMap((item) => (item.status === 'fulfilled' ? [item.value] : []))
  const failedEnvironmentIds = envIds.filter((_, index) => settled[index]?.status === 'rejected')

  return { succeeded, failedEnvironmentIds }
}

// ── Deploy readiness & preview problems ──────────────────────────────────────

export function blockingProblems(environment: string, reasons: string[]): PreviewProblem[] {
  if (!reasons || reasons.length === 0) return [{ environment, reason: 'Deployment preview failed' }]

  return reasons.map((reason) => ({ environment, reason }))
}

export function previewProblemsHeadline(problems: PreviewProblem[]): string {
  const environments = Array.from(new Set(problems.map((problem) => problem.environment).filter(Boolean)))

  if (environments.length === 0) return 'The deployment preview could not be built'
  if (environments.length === 1) return `This release can't be deployed to ${environments[0]} yet`

  return `This release can't be deployed to ${environments.length} environments yet`
}

export function deployDisabledReason(state: { environmentCount: number, previewLoading: boolean, previewPassed: boolean }): string | null {
  if (state.environmentCount === 0) return 'Select at least one environment'
  if (state.previewLoading) return 'Checking the deployment preview…'
  if (!state.previewPassed) return 'Resolve the preview problems first'

  return null
}

// ── Preview table ────────────────────────────────────────────────────────────

function uniqueByMachine(targets: DeploymentPreviewTargetResult[]): DeploymentPreviewTargetResult[] {
  return targets.filter((target, index, all) => all.findIndex((item) => item.machineId === target.machineId) === index)
}

// Targets matched by the applicable steps; when no step needs a role, fall back to every environment candidate.
export function availableTargets(preview: DeploymentPreviewResult): DeploymentPreviewTargetResult[] {
  const matched = uniqueByMachine(preview.steps.filter((step) => step.isApplicable).flatMap((step) => step.matchedTargets))

  return matched.length > 0 ? matched : uniqueByMachine(preview.candidateTargets ?? [])
}

export function processLabel(preview: DeploymentPreviewResult | undefined, includedStepCount: number): string {
  const count = preview ? preview.steps.filter((step) => step.isApplicable).length : includedStepCount

  return pluralize(count, 'step')
}

export function targetStatus(preview: DeploymentPreviewResult | undefined): ToneLabel {
  if (!preview) return { tone: 'unknown', label: '–' }

  const listed = availableTargets(preview).length
  const available = listed > 0 ? listed : preview.availableMachineCount
  const unavailable = preview.excludedTargets?.length ?? 0
  const suffix = unavailable > 0 ? `, ${unavailable} unavailable` : ''

  if (available > 0) return { tone: preview.canDeploy && unavailable === 0 ? 'healthy' : 'warning', label: `${available} available${suffix}` }
  if (preview.canDeploy) return { tone: 'none', label: 'No targets required' }

  return { tone: 'warning', label: `No available targets${suffix}` }
}

export function stepPreviewStatus(step: DeploymentPreviewStepResult): ToneLabel {
  const matched = step.matchedTargets.filter((target) => Boolean(target.machineName)).length

  if (!step.isApplicable) return { tone: 'none', label: step.reason || 'Not applicable' }
  if (matched === 0 && step.requiredRoles.length === 0) return { tone: 'none', label: 'No targets required' }
  if (matched === 0) return { tone: 'warning', label: step.reason || 'No matched targets' }

  return { tone: 'healthy', label: `${pluralize(matched, 'target')} matched` }
}
