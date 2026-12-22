import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Dropdown, Select, Switch, message, type MenuProps } from 'antd'
import { CheckOutlined, CopyOutlined, DownloadOutlined, MoreOutlined, SearchOutlined, VerticalAlignBottomOutlined } from '@ant-design/icons'
import { getDeployment, type DeploymentDto } from 'pages/apis/deployment'
import { getChannels } from 'pages/apis/channel'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import { getLifecycles, type LifecycleDto } from 'pages/apis/lifecycle'
import type { ProjectDto } from 'pages/apis/project'
import type { ReleaseDto } from 'pages/apis/release'
import { getTeams } from 'pages/apis/team'
import {
  cancelServerTask,
  getServerTaskDetails,
  getServerTaskInterruptions,
  submitInterruption,
  takeInterruptionResponsibility,
  type DeploymentActivityLogNodeStatusValue,
  type DeploymentActivityLogNodeTypeValue,
  type InterruptionDto,
  InterruptionType,
  type ServerTaskActivityNodeDto,
  type ServerTaskDetailsDto,
  type ServerTaskLogCategoryValue,
  type ServerTaskLogElementDto,
} from 'pages/apis/serverTask'
import { getAuthUser } from 'utils/auth'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import { findReleasesOfVersion } from './releaseLookup'
import { chronologicalLogs, earliestStart, elapsedSeconds, runningPaths, taskTone } from './deploymentTaskModel'
import { InterruptionCard, LiveStepRail, LogNode, StepList, TaskActivityBar, TaskFacts, TaskHeaderMeta, TaskSkeleton, TaskStatusTile, useNow, type InterruptionField, type LogTreeContext } from './deploymentTaskView'

type ActiveTabKey = 'taskSummary' | 'taskLog'
type NormalizedNodeStatus = 'Pending' | 'Running' | 'Success' | 'Failed' | 'Unknown'
type NormalizedNodeType = 'Task' | 'Step' | 'Action' | 'LogEntry' | 'Unknown'
type NormalizedLogCategory = 'Info' | 'Warning' | 'Error' | 'Unknown'
type HealthCheckEventKind = 'starting' | 'target' | 'completed'

interface FormattedHealthCheckLog {
  messageText: string
  detail?: string | null
  category?: NormalizedLogCategory
}

interface LocationState {
  taskId?: number
  environmentId?: number
}

const POLL_INTERVAL_MS = 3000
const DEFAULT_TAIL = 50
const DETAIL_TAIL_OPTIONS = [50, 100, 200, 500]

const logOptionsKey = (verbose: boolean, tail: number) => `${verbose}:${tail}`

/** What the page shows around the log. None of it needs the deployment, so both load at the same time. */
async function loadSurroundings(projectName: string, version: string, spaceId: number, contextProject: ProjectDto | null) {
  const projectRequest = resolveActiveProject(projectName, contextProject).catch(() => null)

  const [project, releases, channelRes, environmentRes, lifecycleRes, teamRes] = await Promise.all([
    projectRequest,
    projectRequest.then((found) => (found ? findReleasesOfVersion(found.id, version) : [])),
    projectRequest.then((found) => (found ? getChannels({ projectId: found.id, pageSize: 1000 }) : null)).catch(() => null),
    getEnvironments({ pageSize: 1000 }).catch(() => null),
    getLifecycles({ pageSize: 100 }).catch(() => null),
    getTeams({ spaceId }).catch(() => null),
  ])

  return {
    project,
    releases,
    channels: channelRes?.channels ?? [],
    environments: environmentRes?.environments ?? [],
    lifecycles: lifecycleRes?.lifecycles ?? [],
    teamNameById: Object.fromEntries((teamRes?.teams ?? []).map((team) => [String(team.id), team.name])),
  }
}

function toEnvironmentToken(environmentId: number): string {
  return `Environments-${environmentId}`
}

function buildEnvironmentIdsQuery(environmentIds: number[]): string {
  const params = new URLSearchParams()
  environmentIds.forEach((id) => params.append('environmentIds', toEnvironmentToken(id)))
  return params.toString()
}

function parseDeploymentId(input: string | undefined): number | null {
  if (!input) return null
  const direct = Number(input)
  if (Number.isFinite(direct)) return direct
  const suffix = input.match(/(\d+)$/)
  if (!suffix) return null
  const parsed = Number(suffix[1])
  return Number.isFinite(parsed) ? parsed : null
}

function parseSpaceNumericId(spaceId: string | undefined): number {
  const raw = String(spaceId ?? '')
  const match = raw.match(/^Spaces-(\d+)$/i)
  if (match) return Number(match[1])
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1
}

function parseResponsibleTeamIds(rawValue: string | null | undefined): string[] {
  if (!rawValue?.trim()) return []
  return rawValue
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

function isTaskActive(state: string | null | undefined): boolean {
  return state === 'Pending'
    || state === 'Executing'
    || state === 'Cancelling'
    || state === 'Paused'
    || state === 'Suspended'
}

function hasTaskPendingInterruptions(task: ServerTaskDetailsDto['task'] | null | undefined): boolean {
  if (!task) return false
  return Boolean(task.hasPendingInterruptions ?? task.HasPendingInterruptions)
}

function interruptionTypeLabel(type: InterruptionType): string {
  if (type === InterruptionType.GuidedFailure) return 'Guided Failure'
  if (type === InterruptionType.ManualIntervention) return 'Manual Intervention'
  return 'Interruption'
}

function interruptionTitle(interruption: InterruptionDto | null | undefined): string {
  if (!interruption) return 'Interruption'

  const stepName = interruption.stepName?.trim() ?? ''
  if (stepName) return stepName

  const actionName = interruption.actionName?.trim() ?? ''
  if (actionName) return actionName

  return interruptionTypeLabel(interruption.interruptionType)
}

function toInterruptionErrorMessage(error: any): string {
  const rawMessage = String(error?.message ?? '').trim()
  if (!rawMessage) return 'Failed to load pending interruptions.'

  const lower = rawMessage.toLowerCase()
  if (lower.includes('metadata property') && lower.includes('control.type')) {
    return 'Interruption form payload cannot be parsed by the server (JSON polymorphic metadata order issue).'
  }

  return rawMessage
}

function uniquePendingInterruptions(items: InterruptionDto[]): InterruptionDto[] {
  const map = new Map<number, InterruptionDto>()
  for (const item of items) {
    if (!item.isPending) continue
    if (!map.has(item.id)) map.set(item.id, item)
  }
  return Array.from(map.values())
}

function normalizeNodeStatus(value: DeploymentActivityLogNodeStatusValue): NormalizedNodeStatus {
  if (value == null) return 'Unknown'

  if (typeof value === 'number') {
    if (value === 0) return 'Pending'
    if (value === 1) return 'Running'
    if (value === 2) return 'Success'
    if (value === 3) return 'Failed'
    return 'Unknown'
  }

  if (value === 'Pending' || value === 'Running' || value === 'Success' || value === 'Failed') return value
  return 'Unknown'
}

function finalizeNodeStatusForCompletedTask(
  nodeStatus: NormalizedNodeStatus,
  taskState: string | null | undefined,
): NormalizedNodeStatus {
  if (isTaskActive(taskState)) return nodeStatus
  if (nodeStatus !== 'Running' && nodeStatus !== 'Pending') return nodeStatus

  if (taskState === 'Success') return 'Success'
  if (taskState === 'Failed' || taskState === 'TimedOut' || taskState === 'Cancelled' || taskState === 'Cancelling') {
    return 'Failed'
  }

  return nodeStatus
}

function normalizeNodeType(value: DeploymentActivityLogNodeTypeValue): NormalizedNodeType {
  if (typeof value === 'number') {
    if (value === 0) return 'Task'
    if (value === 1) return 'Step'
    if (value === 2) return 'Action'
    if (value === 3) return 'LogEntry'
    return 'Unknown'
  }

  if (value === 'Task' || value === 'Step' || value === 'Action' || value === 'LogEntry') return value
  return 'Unknown'
}

function normalizeLogCategory(value: ServerTaskLogCategoryValue): NormalizedLogCategory {
  if (typeof value === 'number') {
    if (value === 0) return 'Info'
    if (value === 1) return 'Warning'
    if (value === 2) return 'Error'
    return 'Unknown'
  }

  if (value === 'Info' || value === 'Warning' || value === 'Error') return value
  return 'Unknown'
}

function parseJsonObject(value: string | null | undefined): Record<string, unknown> | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed.startsWith('{')) return null

  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
  } catch {
    return null
  }

  return null
}

function readStringField(source: Record<string, unknown> | null, names: string[]): string | null {
  if (!source) return null
  for (const name of names) {
    const value = source[name]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

function readNumberField(source: Record<string, unknown> | null, names: string[]): number | null {
  if (!source) return null
  for (const name of names) {
    const value = source[name]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return null
}

function readBooleanField(source: Record<string, unknown> | null, names: string[]): boolean | null {
  if (!source) return null
  for (const name of names) {
    const value = source[name]
    if (typeof value === 'boolean') return value
    if (typeof value === 'number') return value !== 0
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase()
      if (normalized === 'true') return true
      if (normalized === 'false') return false
    }
  }
  return null
}

function detectHealthCheckEventKind(log: ServerTaskLogElementDto, payload: Record<string, unknown> | null): HealthCheckEventKind | null {
  const eventType = readStringField(payload, ['eventType', 'EventType', 'type', 'Type', 'name', 'Name'])
  if (eventType) {
    const normalized = eventType.toLowerCase().replace(/\s+/g, '')
    if (normalized.includes('healthcheckstartingevent')) return 'starting'
    if (normalized.includes('healthchecktargetresultevent')) return 'target'
    if (normalized.includes('healthcheckcompletedevent')) return 'completed'
  }

  const combined = `${log.messageText ?? ''} ${log.detail ?? ''} ${log.source ?? ''}`.toLowerCase()
  if (combined.includes('healthcheckstartingevent')) return 'starting'
  if (combined.includes('healthchecktargetresultevent')) return 'target'
  if (combined.includes('healthcheckcompletedevent')) return 'completed'
  return null
}

function parseCountFromText(sourceText: string, pattern: RegExp): number | null {
  const matched = sourceText.match(pattern)
  if (!matched || matched.length < 2) return null
  const parsed = Number(matched[1])
  return Number.isFinite(parsed) ? parsed : null
}

function formatHealthCheckLog(log: ServerTaskLogElementDto): FormattedHealthCheckLog | null {
  const detailObject = parseJsonObject(log.detail)
  const messageObject = parseJsonObject(log.messageText)
  const payload = detailObject ?? messageObject
  const kind = detectHealthCheckEventKind(log, payload)
  if (!kind) return null

  const sourceText = `${log.messageText ?? ''} ${log.detail ?? ''}`

  if (kind === 'starting') {
    const targetCount = readNumberField(payload, ['targetCount', 'TargetCount', 'healthCheckTargetCount', 'HealthCheckTargetCount'])
      ?? parseCountFromText(sourceText, /(\d+)\s+targets?/i)
    const stepName = readStringField(payload, ['stepName', 'StepName'])
    const actionName = readStringField(payload, ['actionName', 'ActionName'])
    const messageText = targetCount != null
      ? `[Health Check] Starting health check for ${targetCount} target${targetCount === 1 ? '' : 's'}...`
      : '[Health Check] Starting health check...'
    const detail = [stepName, actionName].filter(Boolean).join(' / ') || null
    return { messageText, detail }
  }

  if (kind === 'target') {
    const machineName = readStringField(payload, ['machineName', 'MachineName']) ?? 'target'
    const healthy = readBooleanField(payload, ['healthCheckHealthy', 'HealthCheckHealthy', 'healthy', 'Healthy'])
    const healthCheckDetail = readStringField(payload, ['healthCheckDetail', 'HealthCheckDetail', 'detail', 'Detail'])
    const isHealthy = healthy !== false
    const icon = isHealthy ? '✅' : '❌'
    const fallback = isHealthy ? 'ok' : 'unhealthy'
    return {
      messageText: `${icon} ${machineName}: ${healthCheckDetail || fallback}`,
      detail: isHealthy ? null : '⚠️ Excluded from remaining steps',
      category: isHealthy ? 'Info' : 'Warning',
    }
  }

  const healthyCount = readNumberField(payload, ['healthCheckHealthyCount', 'HealthCheckHealthyCount', 'healthyCount', 'HealthyCount'])
    ?? parseCountFromText(sourceText, /(\d+)\s+healthy/i)
  const unhealthyCount = readNumberField(payload, ['healthCheckUnhealthyCount', 'HealthCheckUnhealthyCount', 'unhealthyCount', 'UnhealthyCount'])
    ?? parseCountFromText(sourceText, /(\d+)\s+unhealthy/i)
  const messageText = healthyCount != null && unhealthyCount != null
    ? `[Health Check] Completed: ${healthyCount} healthy, ${unhealthyCount} unhealthy`
    : '[Health Check] Completed'
  const detail = (unhealthyCount ?? 0) > 0
    ? `⚠️ ${unhealthyCount} unhealthy target${unhealthyCount === 1 ? '' : 's'} excluded from remaining steps`
    : null
  return {
    messageText,
    detail,
    category: (unhealthyCount ?? 0) > 0 ? 'Warning' : 'Info',
  }
}

function sortActivityNodes(nodes: ServerTaskActivityNodeDto[]): ServerTaskActivityNodeDto[] {
  return [...nodes].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
    return a.id - b.id
  })
}

function formatStepDisplayName(name: string, sortOrder: number): string {
  if (!name) return `Step ${sortOrder}`
  if (/^Step\s+\d+\s*:/i.test(name.trim())) return name
  return `Step ${sortOrder}: ${name}`
}

function flattenNodeIds(nodes: ServerTaskActivityNodeDto[]): number[] {
  const result: number[] = []

  const walk = (items: ServerTaskActivityNodeDto[]) => {
    for (const item of items) {
      result.push(item.id)
      if (item.children.length > 0) walk(item.children)
    }
  }

  walk(nodes)
  return result
}

function buildParentMap(nodes: ServerTaskActivityNodeDto[]): Map<number, number | null> {
  const map = new Map<number, number | null>()

  const walk = (items: ServerTaskActivityNodeDto[]) => {
    for (const item of items) {
      map.set(item.id, item.parentId ?? null)
      if (item.children.length > 0) walk(item.children)
    }
  }

  walk(nodes)
  return map
}

function getNodePath(parentMap: Map<number, number | null>, nodeId: number): number[] {
  const path: number[] = []
  let current: number | null | undefined = nodeId

  while (typeof current === 'number') {
    path.push(current)
    current = parentMap.get(current)
  }

  return path.reverse()
}

function formatTaskLogsText(roots: ServerTaskActivityNodeDto[]): string {
  const lines: string[] = []

  const walk = (node: ServerTaskActivityNodeDto, depth: number) => {
    const indent = '  '.repeat(depth)
    const status = normalizeNodeStatus(node.status)
    lines.push(`${indent}${node.name} [${status}]`)

    const logs = chronologicalLogs(node.logElements ?? [])
    for (const [index, log] of logs.entries()) {
      const category = normalizeLogCategory(log.category)
      lines.push(`${indent}  ${index + 1}: [${category}] ${log.messageText}`)
    }

    const children = sortActivityNodes(node.children ?? [])
    for (const child of children) walk(child, depth + 1)
  }

  for (const root of roots) walk(root, 0)
  return lines.join('\n')
}

function exportTaskLogs(taskId: number, roots: ServerTaskActivityNodeDto[]) {
  const content = formatTaskLogsText(roots)
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `task-${taskId}-log.txt`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function countLogIssues(nodes: ServerTaskActivityNodeDto[]): number {
  let count = 0
  const walk = (items: ServerTaskActivityNodeDto[]) => {
    for (const node of items) {
      for (const log of node.logElements ?? []) {
        const cat = normalizeLogCategory(log.category)
        if (cat === 'Warning' || cat === 'Error') count += 1
      }
      if (node.children?.length) walk(node.children)
    }
  }
  walk(nodes)
  return count
}

const DeploymentDetail: React.FC = () => {
  const navigate = useNavigate()
  const { spaceId, projectName, version, deploymentId: deploymentIdParam } = useParams<{
    spaceId: string
    projectName: string
    version: string
    deploymentId: string
  }>()
  const location = useLocation()
  const locationState = (location.state ?? null) as LocationState | null

  const decodedVersion = decodeURIComponent(version ?? '')
  const deploymentId = parseDeploymentId(deploymentIdParam)
  const encodedProjectName = encodeURIComponent(projectName ?? '')
  const encodedVersion = encodeURIComponent(decodedVersion)
  const baseProjectPath = `/${spaceId}/projects/${encodedProjectName}`

  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<ActiveTabKey>('taskLog')
  const [verbose, setVerbose] = useState(false)
  const [tail, setTail] = useState<number>(DEFAULT_TAIL)
  const [logFilter, setLogFilter] = useState('')
  const [issuesOnly, setIssuesOnly] = useState(false)
  const [autoFollow, setAutoFollow] = useState(true)
  const [copiedLog, setCopiedLog] = useState(false)
  const logEndRef = useRef<HTMLDivElement>(null)
  const [project, setProject] = useState<ProjectDto | null>(null)
  const [release, setRelease] = useState<ReleaseDto | null>(null)
  const [lifecycle, setLifecycle] = useState<LifecycleDto | null>(null)
  const [deployment, setDeployment] = useState<DeploymentDto | null>(null)
  const [taskDetails, setTaskDetails] = useState<ServerTaskDetailsDto | null>(null)
  const detailsReadWith = useRef<string | null>(null)
  const { project: contextProject } = useProjectContext()
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([])
  const [expandedNodeIds, setExpandedNodeIds] = useState<number[]>([])
  const [interruptionsLoading, setInterruptionsLoading] = useState(false)
  const [interruptions, setInterruptions] = useState<InterruptionDto[]>([])
  const [interruptionDraftValues, setInterruptionDraftValues] = useState<Record<number, Record<string, string>>>({})
  const [interruptionLoadError, setInterruptionLoadError] = useState<string | null>(null)
  const [responsibilityLoadingId, setResponsibilityLoadingId] = useState<number | null>(null)
  const [submittingInterruptionId, setSubmittingInterruptionId] = useState<number | null>(null)
  const [locallyClaimedInterruptionIds, setLocallyClaimedInterruptionIds] = useState<number[]>([])
  const [cancellingTask, setCancellingTask] = useState(false)
  const [teamNameById, setTeamNameById] = useState<Record<string, string>>({})

  const authUser = useMemo(() => getAuthUser(), [])
  const currentUserIdentifier = useMemo(() => {
    if (!authUser) return null
    if (authUser.id != null) return String(authUser.id)
    if (authUser.userName) return authUser.userName
    if (authUser.displayName) return authUser.displayName
    return null
  }, [authUser])
  const currentUserCandidates = useMemo(() => {
    const values = [authUser?.id != null ? String(authUser.id) : null, authUser?.userName ?? null, authUser?.displayName ?? null]
      .filter((value): value is string => Boolean(value && value.trim()))
      .map((value) => value.trim().toLowerCase())
    return new Set(values)
  }, [authUser])

  const envMap = useMemo(() => new Map(environments.map((item) => [item.id, item])), [environments])

  const taskSummary = taskDetails?.task ?? null
  const taskState = taskSummary?.state ?? null
  // History imported from Octopus is read-only: no polling, no cancel, no interruption handling.
  const taskIsImported = Boolean(taskSummary?.isImported)
  const taskHasPendingInterruptions = !taskIsImported && hasTaskPendingInterruptions(taskSummary)
  const taskMayBeWaitingInterruption = !taskIsImported && (taskState === 'Paused' || taskState === 'Suspended')
  const taskId = deployment?.taskId ?? taskSummary?.id ?? locationState?.taskId ?? null
  const environmentId = deployment?.environmentId ?? locationState?.environmentId ?? null
  const pendingInterruptions = useMemo(() => uniquePendingInterruptions(interruptions), [interruptions])
  const hasPendingInterruptionsByList = pendingInterruptions.length > 0
  const shouldShowInterruptionPanel = taskHasPendingInterruptions || hasPendingInterruptionsByList || taskMayBeWaitingInterruption
  const activeInterruption = pendingInterruptions.length > 0 ? pendingInterruptions[0] : null
  const activeInterruptionAssignedUserId = activeInterruption?.responsibleUserId ?? null
  const activeInterruptionTeamIds = useMemo(
    () => parseResponsibleTeamIds(activeInterruption?.responsibleTeamIds),
    [activeInterruption?.responsibleTeamIds],
  )
  const activeInterruptionTeamNames = useMemo(
    () => activeInterruptionTeamIds.map((teamId) => teamNameById[teamId] ?? `Team #${teamId}`),
    [activeInterruptionTeamIds, teamNameById],
  )
  const activeInterruptionCanTakeResponsibility = activeInterruption?.canTakeResponsibility ?? true
  const activeInterruptionAssignedToCurrentUser = useMemo(() => {
    if (activeInterruptionAssignedUserId == null) return false
    return currentUserCandidates.has(String(activeInterruptionAssignedUserId).trim().toLowerCase())
  }, [activeInterruptionAssignedUserId, currentUserCandidates])
  const activeInterruptionClaimedLocally = Boolean(
    activeInterruption != null && locallyClaimedInterruptionIds.includes(activeInterruption.id),
  )
  const activeInterruptionClaimedByCurrentUser = Boolean(
    activeInterruptionAssignedToCurrentUser || activeInterruptionClaimedLocally,
  )
  const activeInterruptionClaimedByOtherUser = Boolean(
    activeInterruptionAssignedUserId != null && !activeInterruptionClaimedByCurrentUser,
  )
  const activeInterruptionCanSubmit = Boolean(
    activeInterruptionCanTakeResponsibility && activeInterruptionClaimedByCurrentUser,
  )
  const activeInterruptionTitle = interruptionTitle(activeInterruption)
  const activeInterruptionElements = activeInterruption?.form?.elements ?? []
  const activeInterruptionDetailElements = activeInterruptionElements.filter((element) => element.control.type !== 'SubmitButtonGroup')
  const activeInterruptionSubmitGroups = activeInterruptionElements.filter((element) => element.control.type === 'SubmitButtonGroup')
  const showCancelButton = taskId != null && !taskIsImported && (
    taskState === 'Pending'
    || taskState === 'Executing'
    || taskState === 'Paused'
    || taskState === 'Suspended'
    || taskState === 'Cancelling'
  )
  const canCancelTask = taskId != null && !taskIsImported && (
    taskState === 'Pending'
    || taskState === 'Executing'
    || taskState === 'Paused'
    || taskState === 'Suspended'
  )
  const cancelInProgress = cancellingTask || taskState === 'Cancelling'

  const environmentName = environmentId != null ? envMap.get(environmentId)?.name ?? `Environment ${environmentId}` : '—'
  const releaseVersion = release?.version ?? decodedVersion
  const deploymentTitle = `Deploy ${project?.name ?? projectName ?? ''} release ${releaseVersion} to ${environmentName}`

  const getNodeDisplayName = (node: ServerTaskActivityNodeDto): string => {
    const nodeType = normalizeNodeType(node.nodeType)
    if (nodeType === 'Task') return deploymentTitle
    if (nodeType === 'Step') return formatStepDisplayName(node.name, node.sortOrder)
    return node.name
  }

  const rootNodes = useMemo(() => sortActivityNodes(taskDetails?.activityLogs ?? []), [taskDetails])
  const allNodeIds = useMemo(() => flattenNodeIds(rootNodes), [rootNodes])
  const allExpanded = allNodeIds.length > 0 && allNodeIds.every((id) => expandedNodeIds.includes(id))
  const lifecyclePhases = useMemo(
    () => lifecycle?.phases?.slice().sort((a, b) => a.sortOrder - b.sortOrder) ?? [],
    [lifecycle],
  )

  const nextLifecycleEnvironmentIds = useMemo(() => {
    if (environmentId == null || lifecyclePhases.length === 0) return []

    const phaseEnvironmentIds = lifecyclePhases.map((phase) => {
      const merged = [...(phase.automaticDeploymentTargetIds ?? []), ...(phase.optionalDeploymentTargetIds ?? [])]
      return Array.from(new Set(merged))
    })

    const currentPhaseIndex = phaseEnvironmentIds.findIndex((envIds) => envIds.includes(environmentId))
    if (currentPhaseIndex < 0) return []

    for (let index = currentPhaseIndex + 1; index < phaseEnvironmentIds.length; index += 1) {
      if (phaseEnvironmentIds[index].length > 0) return phaseEnvironmentIds[index]
    }

    return []
  }, [environmentId, lifecyclePhases])

  const nextLifecycleEnvironmentNames = useMemo(
    () => nextLifecycleEnvironmentIds
      .map((id) => envMap.get(id)?.name)
      .filter((name): name is string => Boolean(name)),
    [nextLifecycleEnvironmentIds, envMap],
  )

  const nextLifecycleDeployLabel = useMemo(() => {
    if (nextLifecycleEnvironmentNames.length === 0) return 'Deploy to...'
    if (nextLifecycleEnvironmentNames.length === 1) return `Deploy to ${nextLifecycleEnvironmentNames[0]}...`
    return `Deploy to ${nextLifecycleEnvironmentNames[0]}...`
  }, [nextLifecycleEnvironmentNames])

  const nextLifecycleDeployHref = useMemo(() => {
    if (nextLifecycleEnvironmentIds.length === 0) return null
    const query = buildEnvironmentIdsQuery(nextLifecycleEnvironmentIds)
    return `${baseProjectPath}/releases/${encodedVersion}/deployments/create?${query}`
  }, [baseProjectPath, encodedVersion, nextLifecycleEnvironmentIds])

  const redeployHref = useMemo(() => {
    const params = new URLSearchParams()
    if (environmentId != null) params.append('environmentIds', toEnvironmentToken(environmentId))
    if (deploymentId != null) params.append('previousDeploymentId', `Deployments-${deploymentId}`)
    const query = params.toString()
    return `${baseProjectPath}/releases/${encodedVersion}/deployments/create${query ? `?${query}` : ''}`
  }, [baseProjectPath, encodedVersion, environmentId, deploymentId])

  const parentMap = useMemo(() => buildParentMap(rootNodes), [rootNodes])

  const summaryNodes = useMemo(() => {
    if (rootNodes.length === 1 && rootNodes[0].children.length > 0) return sortActivityNodes(rootNodes[0].children)
    return rootNodes
  }, [rootNodes])

  useEffect(() => {
    if (!projectName || !decodedVersion || deploymentId == null) {
      setLoading(false)
      return
    }

    let cancelled = false
    setLoading(true)

    ;(async () => {
      try {
        const [deploymentResult, surroundings] = await Promise.all([
          getDeployment(deploymentId, { verbose, tail }),
          loadSurroundings(projectName, decodedVersion, parseSpaceNumericId(spaceId), contextProject),
        ])
        if (cancelled) return

        const foundRelease = surroundings.releases.find((item) => item.id === deploymentResult.deployment.releaseId) ?? surroundings.releases[0] ?? null
        const lifecycleId = surroundings.channels.find((item) => item.id === foundRelease?.channelId)?.lifecycleId ?? surroundings.project?.lifecycleId

        detailsReadWith.current = deploymentResult.taskDetails ? logOptionsKey(verbose, tail) : null
        setDeployment(deploymentResult.deployment)
        setTaskDetails(deploymentResult.taskDetails ?? null)
        setProject(surroundings.project)
        setEnvironments(surroundings.environments)
        setTeamNameById(surroundings.teamNameById)
        setRelease(foundRelease)
        setLifecycle(surroundings.lifecycles.find((item) => item.id === lifecycleId) ?? null)
      } catch (error: any) {
        if (!cancelled) message.error(error?.message || 'Failed to load deployment details.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [deploymentId, projectName, decodedVersion, spaceId])

  useEffect(() => {
    if (taskId == null || loading || detailsReadWith.current === logOptionsKey(verbose, tail)) return

    let cancelled = false

    ;(async () => {
      try {
        const details = await getServerTaskDetails(taskId, { verbose, tail })
        if (cancelled) return
        detailsReadWith.current = logOptionsKey(verbose, tail)
        setTaskDetails(details)
      } catch {
        if (!cancelled) message.error('Failed to load task details.')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [taskId, loading, verbose, tail])

  useEffect(() => {
    if (taskId == null || taskIsImported || !isTaskActive(taskState)) return

    let cancelled = false

    const timer = window.setInterval(() => {
      getServerTaskDetails(taskId, { verbose, tail }, { silentLoading: true })
        .then((details) => {
          if (!cancelled) setTaskDetails(details)
        })
        .catch(() => {
          // keep polling while active
        })
    }, POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [taskId, taskState, taskIsImported, verbose, tail])

  useEffect(() => {
    const shouldLoadInterruptions = taskHasPendingInterruptions || taskMayBeWaitingInterruption
    if (taskId == null || !shouldLoadInterruptions) {
      setInterruptions([])
      setInterruptionsLoading(false)
      setInterruptionLoadError(null)
      return
    }

    let cancelled = false
    setInterruptionsLoading(true)
    setInterruptionLoadError(null)

    getServerTaskInterruptions(taskId, { silentLoading: true })
      .then((response) => {
        if (cancelled) return
        const pending = uniquePendingInterruptions(response.interruptions ?? [])
        setInterruptions(pending)
        setInterruptionDraftValues((prev) => {
          const next: Record<number, Record<string, string>> = { ...prev }
          for (const item of pending) {
            next[item.id] = {
              ...(item.form?.values ?? {}),
              ...(prev[item.id] ?? {}),
            }
          }
          return next
        })
      })
      .catch((error: any) => {
        if (!cancelled) {
          const errorMessage = toInterruptionErrorMessage(error)
          setInterruptionLoadError(errorMessage)
          message.error(errorMessage)
        }
      })
      .finally(() => {
        if (!cancelled) setInterruptionsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [taskId, taskState, taskHasPendingInterruptions, taskMayBeWaitingInterruption])

  useEffect(() => {
    setExpandedNodeIds((prev) => {
      if (allNodeIds.length === 0) return []
      if (prev.length === 0) return allNodeIds
      return prev.filter((id) => allNodeIds.includes(id))
    })
  }, [allNodeIds])

  useEffect(() => {
    if (!shouldShowInterruptionPanel) return
    setActiveTab('taskSummary')
  }, [shouldShowInterruptionPanel, activeInterruption?.id])

  const toggleNode = (nodeId: number, expandable: boolean) => {
    if (!expandable) return
    setExpandedNodeIds((prev) => prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId])
  }

  const toggleAllNodes = () => {
    if (allExpanded) {
      setExpandedNodeIds([])
      return
    }

    setExpandedNodeIds(allNodeIds)
  }

  const handleSummaryJump = (nodeId: number) => {
    const path = getNodePath(parentMap, nodeId)
    setExpandedNodeIds((prev) => Array.from(new Set([...prev, ...path])))
    setActiveTab('taskLog')

    window.setTimeout(() => {
      const element = document.getElementById(`task-log-node-${nodeId}`)
      element?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 50)
  }

  const overflowMenuItems: MenuProps['items'] = [
    { key: 'redeploy', label: 'Re-deploy...' },
    { key: 'deployTo', label: 'Deploy to...' },
    { type: 'divider' },
    { key: 'viewPrevious', label: 'View previous deployments' },
  ]

  const handleOverflowMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'redeploy') {
      navigate(redeployHref)
      return
    }

    if (key === 'deployTo') {
      navigate(`${baseProjectPath}/releases/${encodedVersion}/deployments/create`)
      return
    }

    if (key === 'viewPrevious') {
      navigate(`${baseProjectPath}/tasks`)
    }
  }

  const updateInterruptionDraftValue = (interruptionId: number, fieldName: string, value: string) => {
    setInterruptionDraftValues((prev) => ({
      ...prev,
      [interruptionId]: {
        ...(prev[interruptionId] ?? {}),
        [fieldName]: value,
      },
    }))
  }

  const reloadInterruptions = async (targetTaskId: number) => {
    try {
      setInterruptionsLoading(true)
      setInterruptionLoadError(null)
      const response = await getServerTaskInterruptions(targetTaskId)
      const pending = uniquePendingInterruptions(response.interruptions ?? [])
      setInterruptions(pending)
      setLocallyClaimedInterruptionIds((prev) => {
        if (prev.length === 0) return prev
        const allowed = new Set(
          pending
            .filter((item) => {
              if (item.responsibleUserId == null) return true
              return currentUserCandidates.has(String(item.responsibleUserId).trim().toLowerCase())
            })
            .map((item) => item.id),
        )
        return prev.filter((id) => allowed.has(id))
      })
      setInterruptionDraftValues((prev) => {
        const next: Record<number, Record<string, string>> = { ...prev }
        for (const item of pending) {
          next[item.id] = {
            ...(item.form?.values ?? {}),
            ...(prev[item.id] ?? {}),
          }
        }
        return next
      })
      return pending
    } catch (error: any) {
      const errorMessage = toInterruptionErrorMessage(error)
      setInterruptionLoadError(errorMessage)
      message.error(errorMessage)
      throw error
    } finally {
      setInterruptionsLoading(false)
    }
  }

  const handleTakeResponsibility = async (interruptionId: number) => {
    if (taskId == null) return
    if (!currentUserIdentifier) {
      message.warning('Current user is unavailable, unable to take responsibility.')
      return
    }
    const interruption = pendingInterruptions.find((item) => item.id === interruptionId)
    if (interruption && interruption.canTakeResponsibility === false) {
      message.warning('You are not a member of a responsible team for this interruption.')
      return
    }

    setResponsibilityLoadingId(interruptionId)
    try {
      await takeInterruptionResponsibility(interruptionId, { userId: currentUserIdentifier })
      setLocallyClaimedInterruptionIds((prev) => prev.includes(interruptionId) ? prev : [...prev, interruptionId])
      await reloadInterruptions(taskId)
    } catch (error: any) {
      message.error(error?.message || 'Failed to take responsibility.')
    } finally {
      setResponsibilityLoadingId(null)
    }
  }

  const handleSubmitInterruption = async (interruption: InterruptionDto, result: string) => {
    if (taskId == null) return
    if (interruption.canTakeResponsibility === false) {
      message.warning('You are not a member of a responsible team for this interruption.')
      return
    }

    setSubmittingInterruptionId(interruption.id)
    try {
      const draftValues = interruptionDraftValues[interruption.id] ?? {}
      const values = {
        ...(interruption.form?.values ?? {}),
        ...draftValues,
        Result: result,
      }

      await submitInterruption(interruption.id, { values })

      const details = await getServerTaskDetails(taskId, { verbose, tail })
      setTaskDetails(details)

      if (hasTaskPendingInterruptions(details.task)) {
        await reloadInterruptions(taskId)
      } else {
        setInterruptions([])
      }

    } catch (error: any) {
      message.error(error?.message || 'Failed to submit interruption.')
    } finally {
      setSubmittingInterruptionId(null)
    }
  }

  const handleCancelTask = async () => {
    if (taskId == null || !canCancelTask || cancelInProgress) return

    setCancellingTask(true)
    try {
      await cancelServerTask(taskId)
      message.success('Cancellation requested.')
      const details = await getServerTaskDetails(taskId, { verbose, tail }).catch(() => null)
      if (details) setTaskDetails(details)
    } catch (error: any) {
      message.error(error?.message || 'Failed to cancel deployment task.')
    } finally {
      setCancellingTask(false)
    }
  }

  const startedAt = earliestStart(rootNodes[0]?.startedAt, taskSummary?.startTime, deployment?.created)
  const statusOf = (node: ServerTaskActivityNodeDto) => finalizeNodeStatusForCompletedTask(normalizeNodeStatus(node.status), taskState)
  const activeTask = isTaskActive(taskState) && !taskIsImported
  const tone = taskTone(taskState, taskHasPendingInterruptions || hasPendingInterruptionsByList)
  const now = useNow(activeTask)
  const celebrate = useFinishFeedback(taskState)

  useEffect(() => {
    if (!activeTask) return
    const running = runningPaths(rootNodes, (node) => statusOf(node) === 'Running').flat()
    if (running.length > 0) setExpandedNodeIds((prev) => Array.from(new Set([...prev, ...running])))
  }, [rootNodes, activeTask]) // eslint-disable-line react-hooks/exhaustive-deps

  const issueCount = useMemo(() => countLogIssues(rootNodes), [rootNodes])

  useEffect(() => {
    if (!activeTask || !autoFollow || activeTab !== 'taskLog') return
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [taskDetails, activeTask, autoFollow, activeTab])

  const handleCopyAllLogs = async () => {
    try {
      await navigator.clipboard.writeText(formatTaskLogsText(rootNodes))
      setCopiedLog(true)
      message.success('Logs copied to clipboard')
      window.setTimeout(() => setCopiedLog(false), 1800)
    } catch {
      message.error('Failed to copy logs')
    }
  }

  const normalizedLogQuery = logFilter.trim().toLowerCase()

  const renderLogLines = (node: ServerTaskActivityNodeDto, depth: number) => chronologicalLogs(node.logElements ?? []).map((log, index) => {
    const healthCheckLog = formatHealthCheckLog(log)
    const detailText = healthCheckLog?.detail ?? (verbose ? log.detail : null)
    const category = healthCheckLog?.category ?? normalizeLogCategory(log.category)
    const text = healthCheckLog?.messageText ?? log.messageText

    if (issuesOnly && category !== 'Warning' && category !== 'Error') return null
    if (normalizedLogQuery && !text.toLowerCase().includes(normalizedLogQuery) && !(detailText ?? '').toLowerCase().includes(normalizedLogQuery)) {
      return null
    }

    return (
      <div key={`${node.id}-log-${log.id}-${log.sequenceNumber}`} className="sq-task-line" data-category={category} style={{ paddingLeft: depth * 18 + 22 }}>
        <span className="sq-task-line-no">{index + 1}</span>
        <div className="min-w-0 whitespace-pre-wrap break-words">
          {text}
          {detailText ? <div className="text-[#71717a]">{detailText}</div> : null}
        </div>
      </div>
    )
  })

  const logTree: LogTreeContext = {
    expanded: new Set(expandedNodeIds),
    now,
    paused: tone === 'paused',
    verbose,
    toggle: toggleNode,
    statusOf,
    nameOf: getNodeDisplayName,
    typeOf: (node) => normalizeNodeType(node.nodeType),
    renderLogLines,
    sortChildren: sortActivityNodes,
  }

  if (loading) return <TaskSkeleton />

  if (deploymentId == null) return <div className="px-6 py-8 text-sm text-slate-500">Invalid deployment id.</div>

  if (!deployment) return <div className="px-6 py-8 text-sm text-slate-500">Deployment not found.</div>

  const interruptionFields: InterruptionField[] = activeInterruption ? activeInterruptionDetailElements.flatMap((element) => (element.control.type === 'TextArea' ? [{ name: element.name, label: element.control.label || element.name, value: interruptionDraftValues[activeInterruption.id]?.[element.name] ?? '' }] : [])) : []
  const interruptionInstructions = activeInterruptionDetailElements.flatMap((element) => (element.control.type === 'Paragraph' ? [element.control.text] : []))
  const interruptionButtons = activeInterruptionSubmitGroups.flatMap((element) => (element.control.type === 'SubmitButtonGroup' ? element.control.buttons : []))

  const interruptionBlockedReason = !activeInterruptionCanTakeResponsibility
    ? 'You are not in a team responsible for this step.'
    : activeInterruptionClaimedByOtherUser ? `Being handled by ${activeInterruptionAssignedUserId}.` : null

  const steps = summaryNodes.map((node) => ({ node, status: statusOf(node), name: getNodeDisplayName(node) }))

  return (
    <div className="min-h-full overflow-hidden bg-[var(--sq-bg-surface)]">
      <TaskActivityBar tone={tone} active={activeTask} celebrate={celebrate} />

      <div className="border-b border-black/[0.07] px-6 pb-4 pt-4">
        <nav className="mb-2" aria-label="Breadcrumb">
          <ol className="m-0 flex list-none items-center gap-1 p-0 text-[13px]">
            <li><Link to={`${baseProjectPath}/releases`} className="text-squid-blue hover:underline">Releases</Link></li>
            <li className="mx-1 text-[#d4d4d8]">/</li>
            <li><Link to={`${baseProjectPath}/releases/${encodedVersion}${release?.id ? `?releaseId=${release.id}` : ''}`} className="text-squid-blue hover:underline">{releaseVersion}</Link></li>
          </ol>
        </nav>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <TaskStatusTile tone={tone} celebrate={celebrate} />
            <div className="min-w-0">
              <h1 className="m-0 truncate text-[21px] font-semibold leading-7 tracking-[-0.02em] text-[#18181b]">{deploymentTitle}</h1>
              <TaskHeaderMeta tone={tone} state={taskState} startedAt={startedAt} completedAt={taskSummary?.completedTime} active={activeTask} isImported={taskIsImported} now={now} />
            </div>
          </div>

          <div className="flex flex-shrink-0 items-center gap-2">
            {showCancelButton ? (
              <button type="button" className="sq-btn sq-btn-destructive" disabled={cancelInProgress || !canCancelTask} aria-busy={cancelInProgress} onClick={handleCancelTask}>
                {cancelInProgress ? <><span className="sq-btn-spinner" aria-hidden />Cancelling…</> : 'Cancel'}
              </button>
            ) : nextLifecycleDeployHref ? (
              <Link to={nextLifecycleDeployHref} className="sq-btn sq-btn-primary no-underline hover:no-underline">{nextLifecycleDeployLabel}</Link>
            ) : (
              <Link to={redeployHref} className="sq-btn sq-btn-secondary no-underline hover:no-underline">Re-deploy…</Link>
            )}
            <Dropdown menu={{ items: overflowMenuItems, onClick: handleOverflowMenuClick }} trigger={['click']} placement="bottomRight">
              <button type="button" className="sq-btn sq-btn-icon" aria-label="Overflow Menu Button"><MoreOutlined /></button>
            </Dropdown>
          </div>
        </div>
      </div>

      {/* Persistent live step timeline strip — instant clarity during and after deployment */}
      <LiveStepRail steps={steps} active={activeTask} paused={tone === 'paused'} tone={tone} now={now} onJump={handleSummaryJump} />

      <div className="border-b border-black/[0.07] px-4" role="tablist">
        <button type="button" role="tab" aria-selected={activeTab === 'taskLog'} className="sq-task-tab" onClick={() => setActiveTab('taskLog')}>
          Live Output
          {activeTask ? <span className="h-1.5 w-1.5 rounded-full bg-squid-blue" aria-hidden /> : null}
        </button>
        <button type="button" role="tab" aria-selected={activeTab === 'taskSummary'} className="sq-task-tab" onClick={() => setActiveTab('taskSummary')}>
          Task Summary
          {shouldShowInterruptionPanel && <span className="h-2 w-2 rounded-full bg-amber-500" aria-label="Needs your attention" />}
        </button>
      </div>

      {activeTab === 'taskSummary' ? (
        <div key="summary" className="animate-step-enter space-y-5 px-6 py-5">
          {shouldShowInterruptionPanel && (
            <InterruptionCard
              title={activeInterruptionTitle}
              typeLabel={activeInterruption ? interruptionTypeLabel(activeInterruption.interruptionType) : 'Interruption'}
              instructions={interruptionInstructions}
              fields={interruptionFields}
              buttons={interruptionButtons}
              assignee={activeInterruptionAssignedUserId == null ? null : activeInterruptionClaimedByCurrentUser ? 'you' : String(activeInterruptionAssignedUserId)}
              teamNames={activeInterruptionTeamNames}
              claimedByMe={activeInterruptionCanSubmit}
              blockedReason={interruptionBlockedReason}
              claimDisabledReason={currentUserIdentifier ? null : 'Your user could not be identified — sign in again.'}
              claiming={activeInterruption != null && responsibilityLoadingId === activeInterruption.id}
              submitting={activeInterruption != null && submittingInterruptionId === activeInterruption.id}
              loading={activeInterruption == null && !interruptionLoadError}
              error={interruptionLoadError}
              onClaim={() => activeInterruption && handleTakeResponsibility(activeInterruption.id)}
              onFieldChange={(name, value) => activeInterruption && updateInterruptionDraftValue(activeInterruption.id, name, value)}
              onSubmit={(button) => activeInterruption && handleSubmitInterruption(activeInterruption, button)}
              onRetry={() => taskId != null && void reloadInterruptions(taskId)}
              onViewLog={() => setActiveTab('taskLog')}
            />
          )}

          <TaskFacts environmentName={environmentName} releaseVersion={releaseVersion} startedAt={startedAt} completedAt={taskSummary?.completedTime} active={activeTask} now={now} />
          <StepList steps={steps} active={activeTask} paused={tone === 'paused'} now={now} onJump={handleSummaryJump} />
        </div>
      ) : (
        <div key="log" className="animate-step-enter px-6 py-4">
          <div className="sticky top-0 z-10 -mx-6 mb-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-black/[0.06] bg-white/95 px-6 py-2.5 backdrop-blur-md">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex h-8 w-52 items-center gap-1.5 rounded-lg border border-black/[0.09] bg-[#fafaf9] px-2.5 transition-colors focus-within:border-squid-blue focus-within:bg-white focus-within:ring-[3px] focus-within:ring-squid-blue/12">
                <SearchOutlined className="text-[12px] text-[#a1a1aa]" />
                <input
                  type="search"
                  value={logFilter}
                  onChange={(e) => setLogFilter(e.target.value)}
                  placeholder="Filter logs..."
                  className="w-full border-0 bg-transparent text-[12.5px] text-[#18181b] placeholder:text-[#a1a1aa] outline-none"
                />
              </label>

              <div className="inline-flex items-center rounded-lg border border-black/[0.08] bg-[#fafaf9] p-0.5">
                <button
                  type="button"
                  onClick={() => setIssuesOnly(false)}
                  className={`rounded-[6px] border-0 px-2 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer ${!issuesOnly ? 'bg-white text-[#18181b] shadow-[0_1px_2px_rgba(24,24,27,0.06)]' : 'bg-transparent text-[#71717a] hover:text-[#18181b]'}`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setIssuesOnly(true)}
                  className={`inline-flex items-center gap-1 rounded-[6px] border-0 px-2 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer ${issuesOnly ? 'bg-white text-rose-700 shadow-[0_1px_2px_rgba(24,24,27,0.06)]' : 'bg-transparent text-[#71717a] hover:text-[#18181b]'}`}
                >
                  <span>Issues</span>
                  {issueCount > 0 ? <span className="rounded-full bg-rose-100 px-1.5 text-[10px] font-semibold tabular-nums text-rose-700">{issueCount}</span> : null}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {activeTask ? (
                <button
                  type="button"
                  onClick={() => setAutoFollow((prev) => !prev)}
                  className={`sq-btn sq-btn-sm ${autoFollow ? 'sq-btn-secondary !border-squid-blue/35 !bg-squid-blue/[0.06] !text-squid-blue' : 'sq-btn-quiet'}`}
                  title="Automatically scroll to newest log output"
                >
                  <VerticalAlignBottomOutlined />
                  <span>{autoFollow ? 'Following' : 'Follow'}</span>
                </button>
              ) : null}
              <label className="mx-1 inline-flex cursor-pointer select-none items-center gap-1.5 text-[12.5px] text-[#52525b]">
                <Switch size="small" checked={verbose} onChange={setVerbose} />
                <span>Verbose</span>
              </label>
              <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={allNodeIds.length === 0} onClick={toggleAllNodes}>{allExpanded ? 'Collapse all' : 'Expand all'}</button>
              <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={rootNodes.length === 0} onClick={handleCopyAllLogs}>
                {copiedLog ? <CheckOutlined className="text-emerald-600" /> : <CopyOutlined />}
                <span>{copiedLog ? 'Copied' : 'Copy'}</span>
              </button>
              <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={taskId == null || rootNodes.length === 0} onClick={() => taskId != null && exportTaskLogs(taskId, rootNodes)}>
                <DownloadOutlined />
                <span>Download</span>
              </button>
              <Select size="small" variant="borderless" value={tail} onChange={setTail} options={DETAIL_TAIL_OPTIONS.map((item) => ({ label: `Last ${item} lines`, value: item }))} popupMatchSelectWidth={false} />
            </div>
          </div>

          <div className="sq-task-log-surface rounded-[12px] border border-black/[0.06] bg-[#fafaf9]/65 p-2">
            {rootNodes.length === 0
              ? <div className="px-3 py-10 text-center text-[13px] text-[#a1a1aa]">{activeTask ? 'Waiting for live log stream…' : 'This task produced no log output.'}</div>
              : rootNodes.map((node) => <LogNode key={node.id} ctx={logTree} node={node} depth={0} parentSeconds={elapsedSeconds(startedAt, activeTask ? null : taskSummary?.completedTime, now)} />)}
            <div ref={logEndRef} />
          </div>
        </div>
      )}
    </div>
  )
}

// A short moment of acknowledgement when a deployment the user is watching finishes.
function useFinishFeedback(state: string | null): boolean {
  const previous = useRef(state)
  const [celebrate, setCelebrate] = useState(false)

  useEffect(() => {
    const wasActive = isTaskActive(previous.current)
    previous.current = state
    if (!wasActive) return

    if (state === 'Success') {
      setCelebrate(true)
      message.success('Deployment succeeded')
    }

    if (state === 'Failed' || state === 'TimedOut') message.error('Deployment failed — the log shows where it stopped')
  }, [state])

  return celebrate
}

export default DeploymentDetail
