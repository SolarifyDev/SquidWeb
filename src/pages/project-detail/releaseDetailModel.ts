import { deploymentDisplayDate } from 'pages/apis/projectProgression'
import type { PackageReferenceItem } from 'pages/apis/deploymentProcess'
import type { ExternalFeedPackageNotesItem } from 'pages/apis/externalFeed'
import type { VariableDto } from 'pages/apis/variableSet'
import type { ReleaseLifecycleProgressionDeploymentDto, ReleaseLifecycleProgressionDto, ReleaseLifecycleProgressionPhaseDto, ReleaseLifecycleProgressionValue, ReleaseSelectedPackageDto } from 'pages/apis/release'

// ── Progression ──────────────────────────────────────────────────────────────

export type PhaseStatus = 'done' | 'current' | 'pending'

export type PhaseAction = 'deploy' | 'redeploy' | null

export interface PhaseDeployment extends ReleaseLifecycleProgressionDeploymentDto {
  environmentId: number
  environmentName: string
}

export interface PhaseRow {
  id: number
  name: string
  isOptional: boolean
  status: PhaseStatus
  latestDeployment: PhaseDeployment | null
  deployableEnvIds: number[]
  action: PhaseAction
}

function sortedPhases(progression: ReleaseLifecycleProgressionDto | null): ReleaseLifecycleProgressionPhaseDto[] {
  return [...(progression?.phases ?? [])].sort((a, b) => a.sortOrder - b.sortOrder)
}

function phaseStatus(progress: ReleaseLifecycleProgressionValue): PhaseStatus {
  if (progress === 'Complete') return 'done'
  if (progress === 'Current') return 'current'
  return 'pending'
}

function displayTimestamp(deployment: PhaseDeployment): number {
  const timestamp = Date.parse(deploymentDisplayDate(deployment))

  return Number.isFinite(timestamp) ? timestamp : 0
}

function latestPhaseDeployment(phase: ReleaseLifecycleProgressionPhaseDto): PhaseDeployment | null {
  const deployments = (phase.environments ?? []).flatMap((env) => env.deployment ? [{ ...env.deployment, environmentId: env.environmentId, environmentName: env.environmentName }] : [])

  return deployments.sort((a, b) => displayTimestamp(b) - displayTimestamp(a))[0] ?? null
}

function phaseAction(latestDeployment: PhaseDeployment | null, deployableEnvIds: number[]): PhaseAction {
  if (deployableEnvIds.length === 0) return null

  return latestDeployment && deployableEnvIds.length === 1 ? 'redeploy' : 'deploy'
}

function toPhaseRow(phase: ReleaseLifecycleProgressionPhaseDto): PhaseRow {
  const deployableEnvIds = (phase.environments ?? []).filter((env) => env.canDeploy).map((env) => env.environmentId)
  const latestDeployment = latestPhaseDeployment(phase)

  return { id: phase.phaseId, name: phase.phaseName, isOptional: phase.isOptional, status: phaseStatus(phase.progress), latestDeployment, deployableEnvIds, action: phaseAction(latestDeployment, deployableEnvIds) }
}

export function buildPhaseRows(progression: ReleaseLifecycleProgressionDto | null): PhaseRow[] {
  return sortedPhases(progression).map(toPhaseRow)
}

export function nextDeployEnvIds(progression: ReleaseLifecycleProgressionDto | null): number[] {
  const deployable = sortedPhases(progression).flatMap((phase) => (phase.environments ?? []).filter((env) => env.canDeploy).map((env) => env.environmentId))

  return Array.from(new Set(deployable))
}

export function deployAllLabel(environmentCount: number): string {
  return environmentCount === 2 ? 'Deploy to both environments…' : 'Deploy to all environments…'
}

export function buildEnvironmentIdsQuery(environmentIds: number[]): string {
  const params = new URLSearchParams()

  environmentIds.forEach((id) => params.append('environmentIds', `Environments-${id}`))

  return params.toString()
}

// ── Time ─────────────────────────────────────────────────────────────────────

function parseDate(iso: string | null | undefined): Date | null {
  if (!iso) return null

  const date = new Date(iso)

  return Number.isNaN(date.getTime()) ? null : date
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function formatDurationSeconds(totalSeconds: number): string {
  if (totalSeconds < 60) return `${totalSeconds} ${totalSeconds === 1 ? 'second' : 'seconds'}`

  const minutes = Math.floor(totalSeconds / 60)

  if (minutes < 60) return `${minutes}m ${pad2(totalSeconds % 60)}s`

  return `${Math.floor(minutes / 60)}h ${pad2(minutes % 60)}m`
}

export function formatDuration(startIso: string | null | undefined, endIso: string | null | undefined): string {
  const start = parseDate(startIso)
  const end = parseDate(endIso)

  if (!start || !end || end < start) return ''

  return formatDurationSeconds(Math.round((end.getTime() - start.getTime()) / 1000))
}

export function formatUtcOffset(minutesEastOfUtc: number): string {
  const sign = minutesEastOfUtc < 0 ? '-' : '+'
  const absolute = Math.abs(minutesEastOfUtc)

  return `${sign}${pad2(Math.floor(absolute / 60))}:${pad2(absolute % 60)}`
}

export function formatWhen(iso: string | null | undefined): string {
  const date = parseDate(iso)

  if (!date) return ''

  const day = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

  return `${day} ${time} ${formatUtcOffset(-date.getTimezoneOffset())}`
}

function toOrdinal(day: number): string {
  const remainder10 = day % 10
  const remainder100 = day % 100

  if (remainder10 === 1 && remainder100 !== 11) return `${day}st`
  if (remainder10 === 2 && remainder100 !== 12) return `${day}nd`
  if (remainder10 === 3 && remainder100 !== 13) return `${day}rd`
  return `${day}th`
}

export function formatTaskSummaryDate(iso: string | null | undefined): string {
  const date = parseDate(iso)

  if (!date) return ''

  return `${date.toLocaleDateString('en-US', { month: 'long' })} ${toOrdinal(date.getDate())} ${date.getFullYear()}`
}

export function formatShortDateTime(iso: string | null | undefined): string {
  const date = parseDate(iso)

  if (!date) return ''

  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const RELATIVE_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]]

export function formatRelativeTime(iso: string | null | undefined, now: number = Date.now()): string {
  const date = parseDate(iso)

  if (!date) return ''

  const secondsAgo = Math.round((now - date.getTime()) / 1000)

  if (Math.abs(secondsAgo) < 45) return 'just now'

  const [unit, unitSeconds] = RELATIVE_UNITS.find(([, size]) => Math.abs(secondsAgo) >= size) ?? RELATIVE_UNITS[RELATIVE_UNITS.length - 1]

  return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-Math.round(secondsAgo / unitSeconds), unit)
}

// The by-id endpoint maps its date into `assembled`; the list endpoint sends it raw as `createdDate`.
export function releaseCreatedAt(release: { assembled?: string; createdDate?: string }): string | undefined {
  return release.assembled || release.createdDate || undefined
}

// ── Packages ─────────────────────────────────────────────────────────────────

export interface PackageNoteRequest {
  feedId: number
  packageId: string
  version: string
}

export interface SelectedPackageVersions {
  byActionPackage: Map<string, string>
  byFeedPackage: Map<string, string>
  directRequests: PackageNoteRequest[]
}

export interface ReleasePackageRow {
  key: string
  title: string
  displayName: string
  version: string
  feedId: number
  packageId: string
  noteLookupKey: string
  published: string | null
}

function isPositiveId(value: number): boolean {
  return Number.isFinite(value) && value > 0
}

export function packageNoteKey(feedId: number, packageId: string, version: string): string {
  return `${feedId}::${packageId}::${version}`
}

function selectedPackageKey(actionName: string, packageReferenceName: string): string {
  return `${actionName.trim().toLowerCase()}::${packageReferenceName.trim().toLowerCase()}`
}

function feedPackageKey(feedId: number, packageId: string): string {
  return `${feedId}::${packageId}`
}

function recordSelectedPackage(versions: SelectedPackageVersions, selected: ReleaseSelectedPackageDto) {
  const version = (selected.version ?? '').trim()

  if (!version) return

  const actionName = (selected.actionName ?? '').trim()
  const referenceName = (selected.packageReferenceName ?? '').trim()

  if (actionName || referenceName) versions.byActionPackage.set(selectedPackageKey(actionName, referenceName), version)

  const feedId = Number(selected.feedId)
  const packageId = (selected.packageId ?? '').trim()

  if (!isPositiveId(feedId) || !packageId) return

  versions.byFeedPackage.set(feedPackageKey(feedId, packageId), version)
  versions.directRequests.push({ feedId, packageId, version })
}

export function buildSelectedPackageVersions(selectedPackages: ReleaseSelectedPackageDto[] | undefined): SelectedPackageVersions {
  const versions: SelectedPackageVersions = { byActionPackage: new Map(), byFeedPackage: new Map(), directRequests: [] }

  ;(selectedPackages ?? []).forEach((selected) => recordSelectedPackage(versions, selected))

  return versions
}

function comparePackageReferences(a: PackageReferenceItem, b: PackageReferenceItem): number {
  return (a.actionName ?? '').localeCompare(b.actionName ?? '') || (a.packageReferenceName ?? '').localeCompare(b.packageReferenceName ?? '') || (a.packageId ?? '').localeCompare(b.packageId ?? '')
}

function resolveReleaseVersion(reference: PackageReferenceItem, packageId: string, versions: SelectedPackageVersions): string {
  const byAction = versions.byActionPackage.get(selectedPackageKey(reference.actionName ?? '', reference.packageReferenceName ?? ''))
  const byFeed = isPositiveId(reference.feedId) && packageId ? versions.byFeedPackage.get(feedPackageKey(reference.feedId, packageId)) : undefined

  return byAction ?? byFeed ?? ''
}

function packageDisplayName(reference: PackageReferenceItem): string {
  const referenceName = reference.packageReferenceName?.trim()

  return referenceName ? `${reference.actionName}:${referenceName}(${reference.packageId})` : `${reference.actionName}:${reference.packageId}`
}

function toReleasePackageRow(reference: PackageReferenceItem, index: number, versions: SelectedPackageVersions): ReleasePackageRow {
  const packageId = (reference.packageId ?? '').trim()
  const version = resolveReleaseVersion(reference, packageId, versions)
  const noteLookupKey = isPositiveId(reference.feedId) && packageId && version ? packageNoteKey(reference.feedId, packageId, version) : ''

  return {
    key: `${reference.actionName}-${reference.packageReferenceName}-${reference.packageId}-${index}`,
    title: `${reference.packageId || 'Package'} from feed ${reference.feedName || 'Unknown feed'}`,
    displayName: packageDisplayName(reference),
    version,
    feedId: reference.feedId,
    packageId,
    noteLookupKey,
    published: reference.published ?? null,
  }
}

export function buildReleasePackages(references: PackageReferenceItem[], versions: SelectedPackageVersions): ReleasePackageRow[] {
  return [...references].sort(comparePackageReferences).map((reference, index) => toReleasePackageRow(reference, index, versions))
}

export function buildPackageNoteRequests(directRequests: PackageNoteRequest[], packages: ReleasePackageRow[]): PackageNoteRequest[] {
  const fromPackages = packages.filter((pkg) => pkg.noteLookupKey).map((pkg) => ({ feedId: pkg.feedId, packageId: pkg.packageId, version: pkg.version }))
  const requests = [...directRequests, ...fromPackages]
  const keys = requests.map((request) => packageNoteKey(request.feedId, request.packageId, request.version))

  return requests.filter((_, index) => keys.indexOf(keys[index]) === index)
}

export function indexPackageNotes(items: ExternalFeedPackageNotesItem[] | undefined): Map<string, ExternalFeedPackageNotesItem> {
  const usable = (items ?? []).map((item) => ({ ...item, packageId: (item.packageId ?? '').trim(), version: (item.version ?? '').trim() })).filter((item) => isPositiveId(item.feedId) && item.packageId && item.version)

  return new Map(usable.map((item) => [packageNoteKey(item.feedId, item.packageId, item.version), item]))
}

// ── Variable snapshot ────────────────────────────────────────────────────────

export type SnapshotSourceKind = 'project' | 'library' | 'snapshot'

export interface SnapshotSource {
  label: string
  href?: string
  kind: SnapshotSourceKind
}

export interface SnapshotRow {
  key: string
  name: string
  value: string
  isSensitive: boolean
  scopes: string[]
  source: SnapshotSource
}

export interface SnapshotSourceLinks {
  projectVariableSetId: number
  projectName: string
  projectVariablesHref: string
  libraryHref: (setId: number) => string | undefined
}

export const UNKNOWN_SNAPSHOT_SOURCE: SnapshotSource = { label: 'Snapshot', kind: 'snapshot' }

export function variableSetSource(setId: number, setName: string | null | undefined, links: SnapshotSourceLinks): SnapshotSource {
  if (setId === links.projectVariableSetId) return { label: links.projectName || 'Project Variables', href: links.projectVariablesHref, kind: 'project' }

  return { label: (setName ?? '').trim() || `Variable Set #${setId}`, href: links.libraryHref(setId), kind: 'library' }
}

export function toSnapshotRow(setId: number, variable: VariableDto, index: number, source: SnapshotSource, scopes: string[]): SnapshotRow {
  return { key: `${setId}-${variable.id || index}-${variable.name}`, name: variable.name || '-', value: variable.value || '', isSensitive: Boolean(variable.isSensitive), scopes, source }
}

export function sortSnapshotRows(rows: SnapshotRow[]): SnapshotRow[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.source.label.localeCompare(b.source.label, undefined, { sensitivity: 'base' }))
}

export function filterSnapshotRows(rows: SnapshotRow[], filterText: string): SnapshotRow[] {
  const keyword = filterText.trim().toLowerCase()

  if (!keyword) return rows

  return rows.filter((row) => [row.name, row.value, row.source.label].some((text) => text.toLowerCase().includes(keyword)))
}

export function positiveIds(ids: Array<number | null | undefined>): number[] {
  return Array.from(new Set(ids.filter((id): id is number => id != null && isPositiveId(id))))
}

// ── Scope labels ─────────────────────────────────────────────────────────────

export function formatActionScopeLabel(stepOrder: number, stepName: string, actionName: string, actionId: number): string {
  const step = (stepName ?? '').trim()
  const action = (actionName ?? '').trim()
  const prefix = Number.isFinite(stepOrder) && stepOrder > 0 ? `${stepOrder}. ` : ''

  if (!action || action.toLowerCase() === step.toLowerCase()) return `${prefix}${step || `Action #${actionId}`}`.trim()
  if (!step) return `${prefix}${action}`.trim()
  return `${prefix}${step} / ${action}`.trim()
}

function scopeLookupKey(raw: string): string {
  return raw.match(/^[A-Za-z]+-(\d+)$/)?.[1] ?? raw
}

export function resolveScopeLabel(raw: string, labelsById: Map<string, string>): string {
  const normalized = raw.trim()

  if (!normalized) return ''

  return labelsById.get(normalized) ?? labelsById.get(scopeLookupKey(normalized)) ?? normalized
}
