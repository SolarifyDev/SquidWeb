import { apiV2, getPage, pageWindow, type RequestConfig } from 'utils/request'

export type DeploymentActivityLogNodeTypeValue = number | 'Task' | 'Step' | 'Action' | 'LogEntry'
export type DeploymentActivityLogNodeStatusValue = number | 'Pending' | 'Running' | 'Success' | 'Failed' | null
export type ServerTaskLogCategoryValue = number | 'Info' | 'Warning' | 'Error'

export interface ServerTaskSummaryDto {
  id: number
  name: string
  description: string
  state: string
  hasPendingInterruptions?: boolean
  HasPendingInterruptions?: boolean
  queueTime: string
  startTime: string | null
  completedTime: string | null
  lastModified: string
  errorMessage: string | null
  hasWarningsOrErrors: boolean
  spaceId: number | null
  projectId: number
  environmentId: number
  durationSeconds: number
  /** True when the task was imported from Octopus: read-only history. Filled on the task-details read only. */
  isImported?: boolean
}

export interface ServerTaskProgressDto {
  progressPercentage: number
  estimatedTimeRemaining: string | null
}

export interface ServerTaskLogElementDto {
  id: number
  sequenceNumber: number
  category: ServerTaskLogCategoryValue
  messageText: string
  detail: string | null
  source: string | null
  occurredAt: string
}

export interface ServerTaskActivityNodeDto {
  id: number
  parentId: number | null
  name: string
  nodeType: DeploymentActivityLogNodeTypeValue
  status: DeploymentActivityLogNodeStatusValue
  startedAt: string
  endedAt: string | null
  sortOrder: number
  logElements: ServerTaskLogElementDto[]
  children: ServerTaskActivityNodeDto[]
}

export interface ServerTaskDetailsDto {
  task: ServerTaskSummaryDto
  activityLogs: ServerTaskActivityNodeDto[]
  physicalLogSize: number
  progress: ServerTaskProgressDto
  /** The number of the last log line; a live stream goes on after it. Missing while the task has no line, and from older servers. */
  lastSequenceNumber?: number
}

export enum InterruptionType {
  GuidedFailure = 1,
  ManualIntervention = 2,
}

export type InterruptionFormControl =
  | { type: 'Paragraph'; text: string }
  | { type: 'TextArea'; label: string }
  | { type: 'SubmitButtonGroup'; buttons: string[] }

export interface InterruptionFormElement {
  name: string
  control: InterruptionFormControl
}

export interface InterruptionForm {
  elements: InterruptionFormElement[]
  values: Record<string, string>
}

export interface InterruptionDto {
  id: number
  serverTaskId: number
  interruptionType: InterruptionType
  stepName: string
  actionName: string
  machineName: string | null
  responsibleUserId: string | null
  responsibleTeamIds: string | null
  canTakeResponsibility: boolean
  isPending: boolean
  createdAt: string
  form: InterruptionForm
}

export interface GetPendingInterruptionsResponse {
  interruptions: InterruptionDto[]
}

export interface TakeResponsibilityBody {
  userId: string
}

export interface SubmitInterruptionBody {
  values: Record<string, string>
}

export interface ServerTaskLogPageDto {
  items: ServerTaskLogElementDto[]
  hasMore: boolean
  lastSequenceNumber: number | null
  nextAfterSequenceNumber: number | null
}

export interface GetServerTaskDetailsParams {
  verbose?: boolean
  tail?: number
}

export interface GetServerTaskLogsParams {
  afterSequenceNumber?: number
  take?: number
}

export type ServerTaskStateValue =
  | 'Pending'
  | 'Executing'
  | 'Success'
  | 'Failed'
  | 'Cancelling'
  | 'Cancelled'
  | 'TimedOut'
  | 'Paused'

export interface ServerTaskListItemDto {
  id: number
  name: string
  description: string
  state: ServerTaskStateValue | string
  queueTime: string
  startTime: string | null
  completedTime: string | null
  lastModifiedDate: string
  errorMessage: string | null
  hasWarningsOrErrors: boolean
  hasPendingInterruptions: boolean
  spaceId: number | null
  projectId: number
  environmentId: number
  durationSeconds: number
  isCompleted: boolean
}

export interface GetServerTaskListResponseData {
  totalCount: number
  items: ServerTaskListItemDto[]
}

export interface GetServerTaskListParams {
  projectId: number
  state?: ServerTaskStateValue
  pageIndex?: number
  pageSize?: number
}

export function getServerTaskList(params: GetServerTaskListParams): Promise<GetServerTaskListResponseData> {
  const filters = {
    projectId: params.projectId,
    ...(params.state ? { state: params.state } : {}),
  }

  return getPage<ServerTaskListItemDto>('/v2/tasks', pageWindow(params.pageIndex ?? 1, params.pageSize ?? 30), filters)
}

/** A task that does not exist resolves as null, as the legacy route answered (typed as before). */
export function getServerTask(taskId: number, config?: RequestConfig) {
  return apiV2.getOrNull<ServerTaskSummaryDto>(`/v2/tasks/${taskId}`, config) as Promise<ServerTaskSummaryDto | null>
}

export function getServerTaskDetails(taskId: number, params?: GetServerTaskDetailsParams, config?: RequestConfig) {
  return apiV2.get<ServerTaskDetailsDto>(`/v2/tasks/${taskId}/details`, { params, ...config })
}

/** Its progress as server-sent events; see `followLive`. */
export const serverTaskEventsPath = (taskId: number) => `/v2/tasks/${taskId}/events`

export function getServerTaskLogs(taskId: number, params?: GetServerTaskLogsParams, config?: RequestConfig) {
  return apiV2.get<ServerTaskLogPageDto>(`/v2/tasks/${taskId}/logs`, { params, ...config })
}

export function getServerTaskNodeLogs(taskId: number, nodeId: number, params?: GetServerTaskLogsParams) {
  return apiV2.get<ServerTaskLogPageDto>(`/v2/tasks/${taskId}/nodes/${nodeId}/logs`, { params })
}

export function cancelServerTask(taskId: number) {
  return apiV2.post<void>(`/v2/tasks/${taskId}/cancellation`)
}

// The legacy route answered every pending interruption at once; the canonical list pages, so read pages until one comes back short.
const ALL_ROWS = { skip: 0, take: Number.MAX_SAFE_INTEGER }

export function getServerTaskInterruptions(taskId: number, config?: RequestConfig) {
  const normalizeInterruptionType = (value: unknown): InterruptionType => {
    const asNumber = Number(value)
    if (Number.isFinite(asNumber)) {
      if (asNumber === InterruptionType.GuidedFailure) return InterruptionType.GuidedFailure
      if (asNumber === InterruptionType.ManualIntervention) return InterruptionType.ManualIntervention
    }

    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase()
      if (normalized === 'guidedfailure' || normalized === 'guided failure') {
        return InterruptionType.GuidedFailure
      }
      if (normalized === 'manualintervention' || normalized === 'manual intervention') {
        return InterruptionType.ManualIntervention
      }
    }

    return InterruptionType.GuidedFailure
  }

  const normalizeControl = (control: any): InterruptionFormControl => {
    const type = String(control?.type ?? control?.Type ?? '')
    if (type === 'Paragraph') {
      return { type: 'Paragraph', text: String(control?.text ?? control?.Text ?? '') }
    }
    if (type === 'TextArea') {
      return { type: 'TextArea', label: String(control?.label ?? control?.Label ?? '') }
    }
    if (type === 'SubmitButtonGroup') {
      const buttonsRaw = control?.buttons ?? control?.Buttons
      return {
        type: 'SubmitButtonGroup',
        buttons: Array.isArray(buttonsRaw) ? buttonsRaw.map((item: unknown) => String(item)) : [],
      }
    }
    return { type: 'Paragraph', text: '' }
  }

  const normalizeInterruption = (item: any): InterruptionDto => {
    const rawForm = item?.form ?? item?.Form ?? {}
    const rawElements = rawForm?.elements ?? rawForm?.Elements ?? []
    const rawValues = rawForm?.values ?? rawForm?.Values ?? {}
    const responsibleTeamIdsRaw = item?.responsibleTeamIds ?? item?.ResponsibleTeamIds
    const responsibleTeamIds = responsibleTeamIdsRaw == null ? null : String(responsibleTeamIdsRaw).trim() || null

    return {
      id: Number(item?.id ?? item?.Id ?? 0),
      serverTaskId: Number(item?.serverTaskId ?? item?.ServerTaskId ?? 0),
      interruptionType: normalizeInterruptionType(item?.interruptionType ?? item?.InterruptionType),
      stepName: String(item?.stepName ?? item?.StepName ?? ''),
      actionName: String(item?.actionName ?? item?.ActionName ?? ''),
      machineName: item?.machineName ?? item?.MachineName ?? null,
      responsibleUserId: item?.responsibleUserId ?? item?.ResponsibleUserId ?? null,
      responsibleTeamIds,
      canTakeResponsibility: Boolean(item?.canTakeResponsibility ?? item?.CanTakeResponsibility ?? true),
      isPending: Boolean(item?.isPending ?? item?.IsPending ?? false),
      createdAt: String(item?.createdAt ?? item?.CreatedAt ?? item?.createdDate ?? item?.CreatedDate ?? ''),
      form: {
        elements: Array.isArray(rawElements)
          ? rawElements.map((element: any): InterruptionFormElement => ({
            name: String(element?.name ?? element?.Name ?? ''),
            control: normalizeControl(element?.control ?? element?.Control ?? {}),
          }))
          : [],
        values: rawValues && typeof rawValues === 'object' ? Object.fromEntries(
          Object.entries(rawValues).map(([key, value]) => [key, String(value ?? '')]),
        ) : {},
      },
    }
  }

  return getPage<unknown>(`/v2/tasks/${taskId}/interruptions`, ALL_ROWS, {}, config)
    .then((page): GetPendingInterruptionsResponse => ({ interruptions: page.items.map(normalizeInterruption) }))
}

export function takeInterruptionResponsibility(interruptionId: number, body: TakeResponsibilityBody) {
  return apiV2.post<void, TakeResponsibilityBody>(`/v2/interruptions/${interruptionId}/responsibility`, body)
}

export function submitInterruption(interruptionId: number, body: SubmitInterruptionBody) {
  return apiV2.post<void, SubmitInterruptionBody>(`/v2/interruptions/${interruptionId}/submission`, body)
}
