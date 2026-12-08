import { ApiError, get, post } from 'utils/request'
import { readFieldErrors, type ApiFieldError } from 'utils/apiErrors'
import type { DeploymentProcessDto } from 'pages/apis/deploymentProcess'
import type { EnvironmentDto } from 'pages/apis/environment'
import type { GetServerTaskLogsParams, ServerTaskLogPageDto } from 'pages/apis/serverTask'

export interface RunbookDto {
  id: number
  projectId: number
  spaceId: number
  name: string
  description: string
  tags: string[]
  allowedEnvironmentIds?: number[]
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

export function getRunbookRuns(id: number, projectId: number, spaceId: number, pageIndex: number,
  pageSize = RUNBOOK_RUN_PAGE_SIZE, signal?: AbortSignal) {
  return get<{ count: number; runs: RunbookRunStatusDto[] }>(`/runbooks/runs/list/${id}`, {
    params: { projectId, spaceId, pageIndex, pageSize },
    silentLoading: true,
    signal,
  })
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
  return {
    Name: input.name.trim(),
    Description: input.description?.trim() ?? '',
    Tags: (input.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
  }
}

export function getRunbooks(params: GetRunbooksRequest, signal?: AbortSignal) {
  return get<GetRunbooksResponseData>('/runbooks/list', {
    params: {
      projectId: params.projectId,
      spaceId: params.spaceId,
      pageIndex: params.pageIndex ?? 1,
      pageSize: params.pageSize ?? RUNBOOK_API_PAGE_SIZE,
    },
    signal,
  })
}

export function getAllRunbooks(projectId: number, spaceId: number, signal: AbortSignal) {
  return collectRunbookPages(async (pageIndex) => {
    const { count, runbooks } = await getRunbooks({ projectId, spaceId, pageIndex }, signal)
    return { count, items: runbooks }
  })
}

export function getAllRunbookEnvironments(spaceId: number, signal: AbortSignal) {
  return collectRunbookPages(async (pageIndex) => {
    const { items, totalCount } = await get<{ items: EnvironmentDto[]; totalCount: number }>('/v2/environments', {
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
  return get<RunbookDto>(`/runbooks/detail/${id}`, {
    params: { projectId, spaceId },
  })
}

export function createRunbook(command: CreateRunbookCommand) {
  return post<RunbookDto>('/runbooks/create', {
    spaceId: command.spaceId,
    Runbook: {
      ProjectId: command.projectId,
      SpaceId: command.spaceId,
      ...normalizeMetadata(command),
    },
  })
}

export function updateRunbook(command: UpdateRunbookCommand) {
  return post<RunbookDto>('/runbooks/update', {
    Id: command.id,
    ProjectId: command.projectId,
    spaceId: command.spaceId,
    Runbook: { ...normalizeMetadata(command), AllowedEnvironmentIds: command.allowedEnvironmentIds },
  })
}

export function copyRunbook(command: CopyRunbookCommand) {
  return post<RunbookDto>('/runbooks/copy', {
    SourceRunbookId: command.sourceRunbookId,
    ProjectId: command.projectId,
    spaceId: command.spaceId,
    Name: command.name?.trim() ?? '',
  })
}

export function deleteRunbook(command: DeleteRunbookCommand) {
  return post<{ id: number }>('/runbooks/delete', {
    Id: command.id,
    ProjectId: command.projectId,
    spaceId: command.spaceId,
  })
}

export function publishRunbook(command: PublishRunbookCommand) {
  return post<RunbookPublishedSnapshotDto>('/runbooks/publish', command)
}

export function getRunbookEligibleEnvironments(id: number, projectId: number, spaceId: number) {
  return get<RunbookEligibleEnvironmentsResponseData>(`/runbooks/eligible-environments/${id}`, {
    params: { projectId, spaceId },
  })
}

export function runRunbook(command: RunRunbookCommand) {
  return post<RunbookRunDto>('/runbooks/run', command)
}

export function cancelRunbookRun(runId: number, spaceId: number) {
  return post<void>(`/v2/runbooks/runs/${runId}/cancellation`, {}, { params: { spaceId }, skipSpaceIdInjection: true })
}

export function getRunbookRun(runId: number, spaceId: number, signal?: AbortSignal) {
  return get<RunbookRunStatusDto>(`/runbooks/runs/${runId}`, { params: { spaceId }, silentLoading: true, signal })
}

export function getRunbookRunLogs(runId: number, spaceId: number, params: GetServerTaskLogsParams, signal?: AbortSignal) {
  return get<ServerTaskLogPageDto>(`/runbooks/runs/${runId}/logs`, { params: { ...params, spaceId }, silentLoading: true, signal })
}

export function getRunbookOwnedProcess(
  runbookId: number,
  processId: number,
  projectId: number,
  spaceId?: number,
) {
  return get<{ deploymentProcess: DeploymentProcessDto }>(
    `/deployment-processes/detail/${processId}`,
    {
      params: { projectId, runbookId, spaceId },
    },
  ).then((response) => response.deploymentProcess)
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
  const message = String(
    payload.msg
      ?? payload.message
      ?? apiError?.message
      ?? (error instanceof Error ? error.message : '')
      ?? 'Request failed',
  ).trim()

  return {
    message: message || 'Request failed',
    fieldErrors: readFieldErrors(error),
    status: (error as { response?: { status?: number } } | null)?.response?.status ?? apiError?.code,
    validationCode: typeof payload.validationCode === 'string' ? payload.validationCode : undefined,
    validationField: typeof payload.validationField === 'string' ? payload.validationField : undefined,
    missingPermission: typeof payload.missingPermission === 'string' ? payload.missingPermission : undefined,
  }
}
