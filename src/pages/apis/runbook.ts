import { ApiError, apiV2, type PagedResult } from 'utils/request'
import { readFieldErrors, type ApiFieldError } from 'utils/apiErrors'
import type { EnvironmentDto } from 'pages/apis/environment'
import type { GetServerTaskLogsParams, ServerTaskLogPageDto } from 'pages/apis/serverTask'

export type RunbookRunRetentionMode = 'Default' | 'Forever' | 'Runs' | 'Days'

export interface RunbookRunRetentionPolicy {
  mode: RunbookRunRetentionMode
  quantity?: number | null
}

export interface RunbookDto {
  id: number
  projectId: number
  spaceId: number
  name: string
  description: string
  tags: string[]
  allowedEnvironmentIds?: number[]
  runRetentionPolicy?: RunbookRunRetentionPolicy | null
  processId: number
  variableSetId: number
  publishedSnapshotId?: number | null
  publishedSnapshot?: RunbookPublishedSnapshotDto | null
  createdDate: string
  createdBy: number
  lastModifiedDate: string
  lastModifiedBy: number
}

export interface RunbookPublishedSnapshotDto {
  id: number
  runbookId: number
  version: number
  publishedAt: string
  publishedBy: number
}

export interface RunbookRunDto {
  id: number
  runbookId: number
  snapshotId: number
  snapshotVersion: number
  taskId: number
  projectId: number
  spaceId: number
  environmentId: number
  initiatedBy: number
  state: string
  createdDate: string
}

export interface RunbookRunStatusDto extends RunbookRunDto {
  environmentName?: string | null
  startTime: string | null
  completedTime: string | null
  errorMessage: string | null
}

export const RUNBOOK_RUN_PAGE_SIZE = 50
export const RUNBOOK_API_PAGE_SIZE = 100

export async function getRunbookRuns(id: number, projectId: number, spaceId: number, pageIndex: number,
  pageSize = RUNBOOK_RUN_PAGE_SIZE, signal?: AbortSignal) {
  const page = await apiV2.get<PagedResult<RunbookRunStatusDto>>(`/v2/runbooks/${id}/runs`, {
    params: { projectId, spaceId, pageIndex, pageSize },
    silentLoading: true,
    signal,
  })
  return { count: page?.totalCount ?? 0, runs: page?.items ?? [] }
}

export function getAllRunbookRuns(id: number, projectId: number, spaceId: number, signal: AbortSignal) {
  return collectRunbookPages(async (pageIndex) => {
    const { count, runs } = await getRunbookRuns(id, projectId, spaceId, pageIndex, RUNBOOK_API_PAGE_SIZE, signal)
    return { count, items: runs }
  })
}

export interface RunbookEligibleEnvironmentsResponseData {
  environments: EnvironmentDto[]
}

export interface GetRunbooksRequest {
  projectId: number
  spaceId?: number
  pageIndex?: number
  pageSize?: number
}

export interface GetRunbooksResponseData {
  count: number
  runbooks: RunbookDto[]
}

export interface RunbookMetadataInput {
  name: string
  description?: string
  tags?: string[]
}

export interface CreateRunbookCommand {
  projectId: number
  spaceId: number
  name: string
  description?: string
  tags?: string[]
}

export interface UpdateRunbookCommand {
  id: number
  projectId: number
  spaceId?: number
  name: string
  description?: string
  tags?: string[]
  allowedEnvironmentIds?: number[]
  runRetentionPolicy?: RunbookRunRetentionPolicy | null
}

export interface CopyRunbookCommand {
  sourceRunbookId: number
  projectId: number
  spaceId?: number
  name?: string
}

export interface DeleteRunbookCommand {
  id: number
  projectId: number
  spaceId?: number
}

export interface PublishRunbookCommand {
  id: number
  projectId: number
  spaceId: number
}

export interface RunRunbookCommand {
  id: number
  projectId: number
  spaceId: number
  environmentId: number
  expectedSnapshotId?: number
  idempotencyKey?: string
}

export interface RunbookApiErrorDetails {
  message: string
  fieldErrors: ApiFieldError[]
  status?: number
  validationCode?: string
  validationField?: string
  missingPermission?: string
}

function normalizeMetadata(input: RunbookMetadataInput) {
  const seen = new Set<string>()
  const tags: string[] = []
  for (const tag of input.tags ?? []) {
    const trimmed = tag.trim()
    const key = trimmed.toLocaleLowerCase()
    if (!trimmed || seen.has(key)) continue
    seen.add(key)
    tags.push(trimmed)
  }

  return {
    name: input.name.trim(),
    description: input.description?.trim() ?? '',
    tags,
  }
}

export async function getRunbooks(params: GetRunbooksRequest, signal?: AbortSignal): Promise<GetRunbooksResponseData> {
  const page = await apiV2.get<PagedResult<RunbookDto>>('/v2/runbooks', {
    params: {
      projectId: params.projectId,
      spaceId: params.spaceId,
      pageIndex: params.pageIndex ?? 1,
      pageSize: params.pageSize ?? RUNBOOK_API_PAGE_SIZE,
    },
    signal,
  })
  return { count: page?.totalCount ?? 0, runbooks: page?.items ?? [] }
}

export function getAllRunbooks(projectId: number, spaceId: number, signal: AbortSignal) {
  return collectRunbookPages(async (pageIndex) => {
    const { count, runbooks } = await getRunbooks({ projectId, spaceId, pageIndex }, signal)
    return { count, items: runbooks }
  })
}

export function getAllRunbookEnvironments(spaceId: number, signal: AbortSignal) {
  return collectRunbookPages(async (pageIndex) => {
    const { items, totalCount } = await apiV2.get<{ items: EnvironmentDto[]; totalCount: number }>('/v2/environments', {
      params: { spaceId, skip: (pageIndex - 1) * RUNBOOK_API_PAGE_SIZE, take: RUNBOOK_API_PAGE_SIZE },
      signal,
    })
    return { items, count: totalCount }
  })
}

// List and history endpoints expose only paging. Collect every page before filtering.
export async function collectRunbookPages<T extends { id: number }>(
  loadPage: (pageIndex: number) => Promise<{ count: number; items: T[] }>, pageSize = RUNBOOK_API_PAGE_SIZE,
) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const first = await loadPage(1)
    const count = first.count
    const records = new Map(first.items.map((item) => [item.id, item]))
    if (first.items.length !== Math.min(count, pageSize) || records.size !== first.items.length) continue
    if (count <= pageSize) return first.items

    for (let index = 2; (index - 1) * pageSize < count; index += 1) {
      const page = await loadPage(index)
      if (page.count !== count || page.items.length !== Math.min(pageSize, count - (index - 1) * pageSize)
        || new Set(page.items.map((item) => item.id)).size !== page.items.length
        || page.items.some((item) => records.has(item.id))) break
      for (const item of page.items) records.set(item.id, item)
    }
    if (records.size !== count) continue

    // A stable total alone cannot detect changes that shifted all subsequent offsets.
    const latest = await loadPage(1)
    if (latest.count === count && latest.items.length === first.items.length
      && latest.items.every((item, index) => item.id === first.items[index].id)) {
      for (const item of latest.items) records.set(item.id, item)
      return [...records.values()]
    }
  }
  throw new Error('Runbook data changed while loading. Retry to refresh the results.')
}

export function getRunbook(id: number, projectId: number, spaceId?: number) {
  return apiV2.get<RunbookDto>(`/v2/runbooks/${id}`, {
    params: { projectId, spaceId },
  })
}

export function createRunbook(command: CreateRunbookCommand) {
  return apiV2.post<RunbookDto>('/v2/runbooks', {
    spaceId: command.spaceId,
    runbook: {
      projectId: command.projectId,
      spaceId: command.spaceId,
      ...normalizeMetadata(command),
    },
  })
}

export function updateRunbook(command: UpdateRunbookCommand) {
  return apiV2.put<RunbookDto>(`/v2/runbooks/${command.id}`, {
    id: command.id,
    projectId: command.projectId,
    spaceId: command.spaceId,
    runbook: {
      ...normalizeMetadata(command),
      ...(command.allowedEnvironmentIds !== undefined ? { allowedEnvironmentIds: command.allowedEnvironmentIds } : {}),
      ...(command.runRetentionPolicy !== undefined ? { runRetentionPolicy: command.runRetentionPolicy } : {}),
    },
  })
}

export function copyRunbook(command: CopyRunbookCommand) {
  return apiV2.post<RunbookDto>(`/v2/runbooks/${command.sourceRunbookId}/copies`, {
    sourceRunbookId: command.sourceRunbookId,
    projectId: command.projectId,
    spaceId: command.spaceId,
    name: command.name?.trim() ?? '',
  })
}

export function deleteRunbook(command: DeleteRunbookCommand) {
  return apiV2.delete<{ id: number }>(`/v2/runbooks/${command.id}`, {
    params: {
      projectId: command.projectId,
      ...(command.spaceId != null ? { spaceId: command.spaceId } : {}),
    },
  })
}

export function publishRunbook(command: PublishRunbookCommand) {
  return apiV2.post<RunbookPublishedSnapshotDto>(`/v2/runbooks/${command.id}/publications`, command)
}

export function getRunbookEligibleEnvironments(id: number, projectId: number, spaceId: number) {
  return apiV2.get<RunbookEligibleEnvironmentsResponseData>(`/v2/runbooks/${id}/eligible-environments`, {
    params: { projectId, spaceId },
  })
}

export function runRunbook(command: RunRunbookCommand) {
  return apiV2.post<RunbookRunDto>(`/v2/runbooks/${command.id}/runs`, command)
}

export function cancelRunbookRun(runId: number, spaceId: number) {
  return apiV2.post<void>(`/v2/runbooks/runs/${runId}/cancellation`, {}, { params: { spaceId }, skipSpaceIdInjection: true })
}

export function getRunbookRun(runId: number, spaceId: number, signal?: AbortSignal) {
  return apiV2.get<RunbookRunStatusDto>(`/v2/runbooks/runs/${runId}`, { params: { spaceId }, silentLoading: true, signal })
}

export function getRunbookRunLogs(runId: number, spaceId: number, params: GetServerTaskLogsParams, signal?: AbortSignal) {
  return apiV2.get<ServerTaskLogPageDto>(`/v2/runbooks/runs/${runId}/logs`, { params: { ...params, spaceId }, silentLoading: true, signal })
}

export function getRunbookApiErrorDetails(error: unknown): RunbookApiErrorDetails {
  const apiError = error instanceof ApiError ? error : null
  const raw = apiError?.raw
    ?? (error as { response?: { data?: unknown } } | null)?.response?.data
    ?? (error as { raw?: unknown } | null)?.raw
    ?? error

  const payload = raw && typeof raw === 'object'
    ? raw as Record<string, unknown>
    : {}
  const fieldErrors = readFieldErrors(error)
  const message = String(
    payload.msg
      ?? payload.message
      ?? apiError?.message
      ?? (error instanceof Error ? error.message : '')
      ?? 'Request failed',
  ).trim()

  return {
    message: message || 'Request failed',
    fieldErrors,
    status: (error as { response?: { status?: number } } | null)?.response?.status ?? apiError?.code ?? apiError?.status,
    validationCode: typeof payload.errorKind === 'string'
      ? payload.errorKind
      : typeof payload.validationCode === 'string'
        ? payload.validationCode
        : undefined,
    validationField: typeof payload.validationField === 'string'
      ? payload.validationField
      : fieldErrors[0]?.field,
    missingPermission: typeof payload.missingPermission === 'string' ? payload.missingPermission : undefined,
  }
}
