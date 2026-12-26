import type { ServerTaskListItemDto } from 'pages/apis/serverTask'
import type { RunbookDto, RunbookRunStatusDto } from 'pages/apis/runbook'
import { getProjects, type ProjectDto } from 'pages/apis/project'
import type { DeploymentStatusTone } from 'components/deployments/DeploymentStatusIcon'
import { taskTone } from 'pages/project-detail/deploymentTaskModel'
import { get } from 'utils/request'

const PROJECT_LOOKUP_TTL_MS = 30_000
const projectLookupCache = new Map<string, { project: ProjectDto | null; expiresAt: number }>()

export const RUNBOOK_NAME_MAX_LENGTH = 200
export const RUNBOOK_DESCRIPTION_MAX_LENGTH = 4000
export const RUNBOOK_TAG_MAX_LENGTH = 100
export const RUNBOOK_TAGS_MAX_COUNT = 50

export function hasPublishedRunbookVersion(runbook: RunbookDto) {
  return Boolean(runbook.publishedSnapshotId ?? runbook.publishedSnapshot?.id)
}

export function isActiveRunbookRun(state: string) {
  return ['pending', 'executing', 'cancelling'].includes(state.trim().toLowerCase())
}

export type RunbookTaskCategory = 'running' | 'waiting' | 'needsApproval' | 'completed'

export interface RunbookTaskStatus {
  category: RunbookTaskCategory | 'failed'
  label: string
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral'
  statusTone: DeploymentStatusTone
}

export function classifyRunbookTask(task: Pick<ServerTaskListItemDto, 'state' | 'hasPendingInterruptions' | 'isCompleted'>): RunbookTaskStatus {
  const normalized = task.state.trim().toLowerCase()
  const statusTone = taskTone(task.state, Boolean(task.hasPendingInterruptions))

  if (statusTone === 'paused' || normalized.includes('approval') || normalized.includes('manual')) {
    return { category: 'needsApproval', label: 'Needs approval', tone: 'warning', statusTone: 'paused' }
  }
  if (statusTone === 'running') return { category: 'running', label: 'Running', tone: 'info', statusTone }
  if (statusTone === 'queued') return { category: 'waiting', label: 'Waiting', tone: 'neutral', statusTone }
  if (statusTone === 'success') return { category: 'completed', label: 'Success', tone: 'success', statusTone }
  if (statusTone === 'warning') return { category: 'completed', label: 'Success', tone: 'warning', statusTone }
  if (statusTone === 'failed') {
    return { category: 'failed', label: normalized === 'timedout' || normalized === 'timed out' ? 'Timed out' : 'Failed', tone: 'danger', statusTone }
  }
  if (statusTone === 'cancelled') return { category: 'failed', label: 'Cancelled', tone: 'danger', statusTone }
  if (task.isCompleted) return { category: 'completed', label: task.state || 'Completed', tone: 'success', statusTone: 'success' }
  return { category: 'waiting', label: task.state || 'Waiting', tone: 'neutral', statusTone: 'queued' }
}

export function classifyRunbookRun(run: RunbookRunStatusDto) {
  return classifyRunbookTask({ state: run.state, hasPendingInterruptions: false, isCompleted: Boolean(run.completedTime) })
}

export function formatRunbookTaskDateTime(value: string | null | undefined) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function formatRunbookTaskDuration(seconds: number) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0
  if (safe < 60) return `${safe}s`
  const minutes = Math.floor(safe / 60)
  const remainingSeconds = safe % 60
  if (minutes < 60) return remainingSeconds ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  return remainingMinutes ? `${hours}h ${remainingMinutes}m` : `${hours}h`
}

export function findProjectByRouteName(projects: ProjectDto[], projectName: string) {
  return projects.find((project) => project.slug === projectName || project.name === projectName)
}

export async function resolveProjectByRouteName(projectName: string | undefined, spaceId: number) {
  if (!projectName) return null

  const key = `${spaceId}:${projectName}`
  const cached = projectLookupCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.project

  const findInSpace = (projects: ProjectDto[]) => findProjectByRouteName(projects.filter((project) => project.spaceId === spaceId), projectName)
  const response = await getProjects({ pageSize: 500, spaceId })
  const matched = findInSpace(response.projects ?? [])
  if (matched) {
    projectLookupCache.set(key, { project: matched, expiresAt: Date.now() + PROJECT_LOOKUP_TTL_MS })
    return matched
  }

  const pageSize = 100
  let resolved: ProjectDto | null = null
  // The legacy project list does not define an ordering across pages.
  for (let skip = 0; ; skip += pageSize) {
    const fallback = await get<{ items: ProjectDto[]; totalCount: number }>('/v2/projects', {
      params: { skip, take: pageSize, keyword: projectName, spaceId },
    })
    resolved = findInSpace(fallback.items) ?? null
    if (resolved || fallback.items.length < pageSize || skip + pageSize >= fallback.totalCount) break
  }
  projectLookupCache.set(key, { project: resolved, expiresAt: Date.now() + PROJECT_LOOKUP_TTL_MS })
  return resolved
}

export function clearProjectLookupCache() {
  projectLookupCache.clear()
}

export function buildProjectBasePath(spaceId: string, projectName: string) {
  return `/${spaceId}/projects/${encodeURIComponent(projectName)}`
}

export function buildRunbooksPath(spaceId: string, projectName: string) {
  return `${buildProjectBasePath(spaceId, projectName)}/operations/runbooks`
}

export function buildRunbookPath(spaceId: string, projectName: string, runbookId: number) {
  return `${buildRunbooksPath(spaceId, projectName)}/${runbookId}`
}

export function buildRunbookProcessPath(spaceId: string, projectName: string, runbookId: number) {
  return `${buildRunbookPath(spaceId, projectName, runbookId)}/process`
}

export function buildRunbookRunsPath(spaceId: string, projectName: string, runbookId: number) {
  return `${buildRunbookPath(spaceId, projectName, runbookId)}/runs`
}

export function buildRunbookSettingsPath(spaceId: string, projectName: string, runbookId: number) {
  return `${buildRunbookPath(spaceId, projectName, runbookId)}/settings`
}

export function parsePositiveId(value: string | undefined) {
  if (!value || !/^\d+$/.test(value)) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

export function formatRunbookDate(value: string | null | undefined) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString()
}

export function normalizeRunbookTags(tags: string[]): string[] {
  const seen = new Set<string>()
  const normalized: string[] = []

  for (const tag of tags) {
    const value = tag.trim()
    const key = value.toLocaleLowerCase()
    if (!value || seen.has(key)) continue
    seen.add(key)
    normalized.push(value)
  }

  return normalized
}

export function validateRunbookMetadata({
  name,
  description,
  tags,
}: {
  name: string
  description?: string
  tags?: string[]
}) {
  const normalizedName = name.trim()
  const normalizedTags = normalizeRunbookTags(tags ?? [])

  if (!normalizedName) return { field: 'name', message: 'Runbook name is required.' }
  if (normalizedName.length > RUNBOOK_NAME_MAX_LENGTH) {
    return { field: 'name', message: `Runbook name must be at most ${RUNBOOK_NAME_MAX_LENGTH} characters.` }
  }
  if ((description ?? '').length > RUNBOOK_DESCRIPTION_MAX_LENGTH) {
    return { field: 'description', message: `Runbook description must be at most ${RUNBOOK_DESCRIPTION_MAX_LENGTH} characters.` }
  }
  if (normalizedTags.length > RUNBOOK_TAGS_MAX_COUNT) {
    return { field: 'tags', message: `A Runbook can have at most ${RUNBOOK_TAGS_MAX_COUNT} tags.` }
  }
  if (normalizedTags.some((tag) => tag.length > RUNBOOK_TAG_MAX_LENGTH)) {
    return { field: 'tags', message: `Runbook tags must be at most ${RUNBOOK_TAG_MAX_LENGTH} characters.` }
  }

  return null
}

export function resolveRunbookValidationField(error: {
  validationField?: string
  validationCode?: string
  message: string
}): 'name' | 'description' | 'tags' | 'scope' | null {
  const explicitField = error.validationField?.trim().toLowerCase().split('.').at(-1)?.split('[')[0]
  if (explicitField) {
    if (explicitField === 'name') return 'name'
    if (explicitField === 'description') return 'description'
    if (explicitField === 'tags') return 'tags'
    if (explicitField === 'allowedenvironmentids') return 'scope'
  }

  const code = error.validationCode?.trim().toLowerCase()
  if (code) {
    if (code.includes('name')) return 'name'
    if (code.includes('description')) return 'description'
    if (code.includes('tag')) return 'tags'
    if (code.includes('environment')) return 'scope'
  }

  return null
}

export function isRunbookPermissionError(error: {
  message: string
  status?: number
  missingPermission?: string
}) {
  if (error.status === 403) return true
  if (error.status != null && error.status >= 500) return false
  const missingPermission = error.missingPermission?.trim()
  if (missingPermission === 'RunbookView' || missingPermission === 'RunbookEdit') return true

  const message = error.message.toLowerCase()
  return message.includes('runbookview')
    || message.includes('runbookedit')
    || message.includes('permission denied')
    || message.includes('not authorized')
}
