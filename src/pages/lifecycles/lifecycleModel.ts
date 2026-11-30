// Pure logic behind the Lifecycles pages: the edit draft, its summaries, phase ordering and the API payload.
import type { LifecycleDetailDto, LifecycleDto, LifecyclePhaseDto, LifecycleSummaryDto, RetentionPolicyUnit } from 'pages/apis/lifecycle'
import { matchesQuery } from 'components/listPage/listModel'

// ── Types ────────────────────────────────────────────────────────────────────

export type RetentionUnitName = 'Days' | 'Weeks' | 'Months' | 'Years' | 'Releases'
export type ProgressRule = 'all' | 'minimum' | 'optional'

export interface RetentionDraft {
  keepAll: boolean
  quantity: number
  unit: RetentionUnitName
}

export interface PhaseEnvironmentDraft {
  environmentId: number
  automatic: boolean
}

export interface PhaseDraft {
  // Stable client-side identity (React key, reorder animation); `id` is the server id, 0 until saved.
  key: string
  id: number
  name: string
  environments: PhaseEnvironmentDraft[]
  progress: ProgressRule
  minimumCount: number
  retentionOverridden: boolean
  releaseRetention: RetentionDraft
  fileRetention: RetentionDraft
  priority: boolean
}

export interface LifecycleDraft {
  name: string
  description: string
  releaseRetention: RetentionDraft
  fileRetention: RetentionDraft
  phases: PhaseDraft[]
}

export interface LifecycleRow {
  id: number
  name: string
  slug: string
  description: string
  phases: LifecyclePhaseDto[]
  summary: LifecycleSummaryDto | null
}

export const DEFAULT_RETENTION: RetentionDraft = { keepAll: true, quantity: 30, unit: 'Days' }

// ── Retention units ──────────────────────────────────────────────────────────

const UNIT_NAMES: RetentionUnitName[] = ['Days', 'Weeks', 'Months', 'Years', 'Releases']

export function toRetentionUnitName(unit?: RetentionPolicyUnit | null): RetentionUnitName {
  return UNIT_NAMES[unit ?? 0] ?? 'Days'
}

export function toRetentionUnitValue(unit: RetentionUnitName): RetentionPolicyUnit {
  return Math.max(0, UNIT_NAMES.indexOf(unit)) as RetentionPolicyUnit
}

// Files on targets are kept by time only; releases can also be kept by count.
export function retentionUnits(includeReleases: boolean): RetentionUnitName[] {
  return includeReleases ? UNIT_NAMES : UNIT_NAMES.filter((unit) => unit !== 'Releases')
}

// ── Reading from the API ─────────────────────────────────────────────────────

export function lifecycleFromDto(dto: LifecycleDto): LifecycleRow {
  const phases = (dto.phases ?? []).slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
  return { id: dto.id, name: dto.name, slug: dto.slug, description: dto.description ?? '', phases, summary: dto.lifecycle ?? null }
}

function readLifecycleRetention(keepForever: boolean | undefined, quantity: number | undefined, unit: RetentionPolicyUnit | undefined): RetentionDraft {
  return { keepAll: keepForever ?? true, quantity: quantity || DEFAULT_RETENTION.quantity, unit: toRetentionUnitName(unit) }
}

function readPhaseRetention(keepForever: boolean | null | undefined, quantity: number | null | undefined, unit: RetentionPolicyUnit | null | undefined): RetentionDraft {
  return { keepAll: !!keepForever, quantity: quantity ?? DEFAULT_RETENTION.quantity, unit: toRetentionUnitName(unit) }
}

function hasPhaseRetention(phase: LifecyclePhaseDto): boolean {
  const values = [phase.releaseRetentionKeepForever, phase.releaseRetentionQuantity, phase.releaseRetentionUnit, phase.tentacleRetentionKeepForever, phase.tentacleRetentionQuantity, phase.tentacleRetentionUnit]
  return values.some((value) => value !== null && value !== undefined)
}

function readProgress(phase: LifecyclePhaseDto): ProgressRule {
  if (phase.isOptionalPhase) return 'optional'

  return (phase.minimumEnvironmentsBeforePromotion ?? 0) > 0 ? 'minimum' : 'all'
}

function readPhaseEnvironments(phase: LifecyclePhaseDto): PhaseEnvironmentDraft[] {
  const automatic = (phase.automaticDeploymentTargetIds ?? []).map((environmentId) => ({ environmentId, automatic: true }))
  const manual = (phase.optionalDeploymentTargetIds ?? []).map((environmentId) => ({ environmentId, automatic: false }))
  return [...automatic, ...manual]
}

export function readPhaseDraft(phase: LifecyclePhaseDto, index: number): PhaseDraft {
  return {
    key: `phase-${phase.id || 'new'}-${index}`,
    id: phase.id ?? 0,
    name: phase.name ?? '',
    environments: readPhaseEnvironments(phase),
    progress: readProgress(phase),
    minimumCount: phase.minimumEnvironmentsBeforePromotion || 1,
    retentionOverridden: hasPhaseRetention(phase),
    releaseRetention: readPhaseRetention(phase.releaseRetentionKeepForever, phase.releaseRetentionQuantity, phase.releaseRetentionUnit),
    fileRetention: readPhaseRetention(phase.tentacleRetentionKeepForever, phase.tentacleRetentionQuantity, phase.tentacleRetentionUnit),
    priority: !!phase.isPriorityPhase,
  }
}

export function readLifecycleDraft(row?: LifecycleRow): LifecycleDraft {
  if (!row) return { name: '', description: '', releaseRetention: DEFAULT_RETENTION, fileRetention: DEFAULT_RETENTION, phases: [] }

  const summary = row.summary

  return {
    name: row.name,
    description: row.description,
    releaseRetention: readLifecycleRetention(summary?.releaseRetentionKeepForever, summary?.releaseRetentionQuantity, summary?.releaseRetentionUnit),
    fileRetention: readLifecycleRetention(summary?.tentacleRetentionKeepForever, summary?.tentacleRetentionQuantity, summary?.tentacleRetentionUnit),
    phases: row.phases.map(readPhaseDraft),
  }
}

// ── Editing phases ───────────────────────────────────────────────────────────

export function newPhase(key: string): PhaseDraft {
  return { key, id: 0, name: '', environments: [], progress: 'all', minimumCount: 1, retentionOverridden: false, releaseRetention: DEFAULT_RETENTION, fileRetention: DEFAULT_RETENTION, priority: false }
}

export function movePhase(phases: PhaseDraft[], index: number, delta: number): PhaseDraft[] {
  const target = index + delta
  if (index < 0 || index >= phases.length || target < 0 || target >= phases.length) return phases

  const next = phases.slice()
  const [moved] = next.splice(index, 1)
  next.splice(target, 0, moved)
  return next
}

export function addEnvironment(phase: PhaseDraft, environmentId: number): PhaseDraft {
  if (phase.environments.some((env) => env.environmentId === environmentId)) return phase

  return { ...phase, environments: [...phase.environments, { environmentId, automatic: false }] }
}

export function removeEnvironment(phase: PhaseDraft, index: number): PhaseDraft {
  return { ...phase, environments: phase.environments.filter((_, position) => position !== index) }
}

export function toggleAutomatic(phase: PhaseDraft, index: number): PhaseDraft {
  return { ...phase, environments: phase.environments.map((env, position) => (position === index ? { ...env, automatic: !env.automatic } : env)) }
}

// ── Summaries ────────────────────────────────────────────────────────────────

function plural(count: number, noun: string): string {
  return `${count} ${count === 1 ? noun : `${noun}s`}`
}

// "Keep all (default)", "Keep 3 releases", "Keep 30 days".
export function retentionSummary(retention: RetentionDraft): string {
  if (retention.keepAll) return 'Keep all (default)'

  return `Keep ${plural(retention.quantity, retention.unit.toLowerCase().replace(/s$/, ''))}`
}

export function phaseRetentionSummary(phase: PhaseDraft): string {
  if (!phase.retentionOverridden) return 'Inherited from the lifecycle'

  return `Releases: ${retentionSummary(phase.releaseRetention)} · Files: ${retentionSummary(phase.fileRetention)}`
}

export function progressSummary(phase: PhaseDraft): string {
  if (phase.progress === 'optional') return 'Optional phase'
  if (phase.progress === 'minimum') return `${phase.minimumCount} must complete`

  return 'All must complete'
}

export function phaseDisplayName(name: string, index: number): string {
  return name.trim() || `Phase ${index + 1}`
}

export function phaseEnvironmentSummary(phase: PhaseDraft, environmentName: (id: number) => string): string {
  if (phase.environments.length === 0) return 'Any environment'

  return phase.environments.map((env) => environmentName(env.environmentId)).join(', ')
}

export function phaseSummary(phase: PhaseDraft, environmentName: (id: number) => string): string {
  return `${phaseEnvironmentSummary(phase, environmentName)} · ${progressSummary(phase)}`
}

export function phaseChain(phases: Array<{ name: string }>): string {
  if (phases.length === 0) return 'Default conventions'

  return phases.map((phase, index) => phaseDisplayName(phase.name, index)).join(' → ')
}

export function isAutomaticPhase(phase: LifecyclePhaseDto): boolean {
  return (phase.automaticDeploymentTargetIds?.length ?? 0) > 0
}

export function lifecycleMatches(row: LifecycleRow, query: string): boolean {
  return matchesQuery(query, row.name, row.description, ...row.phases.map((phase) => phase.name))
}

export function nameError(draft: LifecycleDraft): string | undefined {
  return draft.name.trim() ? undefined : 'Give the lifecycle a name.'
}

// ── API payload ──────────────────────────────────────────────────────────────

export function slugifyLifecycleName(value: string): string {
  return value.toLowerCase().trim().replace(/['"]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

function retentionPayload(retention: RetentionDraft) {
  if (retention.keepAll) return { keepForever: true, quantity: 0, unit: 0 as RetentionPolicyUnit }

  return { keepForever: false, quantity: retention.quantity, unit: toRetentionUnitValue(retention.unit) }
}

// Phases that do not override retention send nulls, which the server reads as "inherit from the lifecycle".
function phaseRetentionPayload(overridden: boolean, retention: RetentionDraft) {
  if (!overridden) return { keepForever: null, quantity: null, unit: null }
  if (retention.keepAll) return { keepForever: true, quantity: null, unit: null }

  return { keepForever: false, quantity: retention.quantity, unit: toRetentionUnitValue(retention.unit) }
}

export function phasePayload(phase: PhaseDraft, index: number, lifecycleId: number): LifecyclePhaseDto {
  const release = phaseRetentionPayload(phase.retentionOverridden, phase.releaseRetention)
  const files = phaseRetentionPayload(phase.retentionOverridden, phase.fileRetention)

  return {
    id: phase.id,
    lifecycleId,
    name: phase.name.trim(),
    sortOrder: index + 1,
    automaticDeploymentTargetIds: phase.environments.filter((env) => env.automatic).map((env) => env.environmentId),
    optionalDeploymentTargetIds: phase.environments.filter((env) => !env.automatic).map((env) => env.environmentId),
    minimumEnvironmentsBeforePromotion: phase.progress === 'minimum' ? phase.minimumCount : 0,
    isOptionalPhase: phase.progress === 'optional',
    isPriorityPhase: phase.priority,
    releaseRetentionKeepForever: release.keepForever,
    releaseRetentionQuantity: release.quantity,
    releaseRetentionUnit: release.unit,
    tentacleRetentionKeepForever: files.keepForever,
    tentacleRetentionQuantity: files.quantity,
    tentacleRetentionUnit: files.unit,
  }
}

// The existing lifecycle summary (for an edit) or a fresh one (for a create), with the draft's name, description and retention applied.
export function buildLifecycleDetail(draft: LifecycleDraft, base: LifecycleSummaryDto): LifecycleDetailDto {
  const release = retentionPayload(draft.releaseRetention)
  const files = retentionPayload(draft.fileRetention)

  const lifecycle: LifecycleSummaryDto = {
    ...base,
    name: draft.name.trim(),
    description: draft.description.trim() || null,
    releaseRetentionUnit: release.unit,
    releaseRetentionQuantity: release.quantity,
    releaseRetentionKeepForever: release.keepForever,
    tentacleRetentionUnit: files.unit,
    tentacleRetentionQuantity: files.quantity,
    tentacleRetentionKeepForever: files.keepForever,
  }

  return { lifecycle, phases: draft.phases.map((phase, index) => phasePayload(phase, index, base.id)) }
}

export function newLifecycleBase(draft: LifecycleDraft, spaceId: number, fallbackSlug: string): LifecycleSummaryDto {
  return {
    id: 0,
    name: draft.name.trim(),
    slug: slugifyLifecycleName(draft.name) || fallbackSlug,
    description: null,
    spaceId,
    releaseRetentionUnit: 0,
    releaseRetentionQuantity: 0,
    releaseRetentionKeepForever: true,
    tentacleRetentionUnit: 0,
    tentacleRetentionQuantity: 0,
    tentacleRetentionKeepForever: true,
  }
}

// Deep links arrive as ?lifecycleId=… (preferred) or ?lifecycleSlug=… from older pages.
export function findLinkedLifecycle(rows: LifecycleRow[], search: string): LifecycleRow | undefined {
  const params = new URLSearchParams(search)
  const id = Number(params.get('lifecycleId'))
  const slug = params.get('lifecycleSlug')?.toLowerCase()

  return rows.find((row) => row.id === id) ?? (slug ? rows.find((row) => row.slug.toLowerCase() === slug) : undefined)
}

export function isLinkedToLifecycle(search: string): boolean {
  const params = new URLSearchParams(search)
  return params.has('lifecycleId') || params.has('lifecycleSlug')
}
