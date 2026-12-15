import type { PageContext } from './pageContext'
import { parseLeadingJson, toolSubtitle, type ThreadEntry, type ToolEntry } from './thread'
import type { EndNote } from './ThreadView'

export interface SuggestionChip {
  id: string
  label: string
  prompt: string
}

/** Deterministic starter prompts for an empty conversation, tailored to the page the operator is viewing. */
export function getStarterSuggestions(context: PageContext): SuggestionChip[] {
  const project = context.projectName

  switch (context.kind) {
    case 'deployment': {
      const target = project && context.releaseVersion ? `${project} ${context.releaseVersion}` : project || 'this release'
      const taskRef = context.taskId ? `task #${context.taskId}` : `deployment #${context.deploymentId}`

      return [
        { id: 'starter-log', label: 'Show the task log', prompt: `Show the task log for ${taskRef}` },
        { id: 'starter-check', label: 'Summarize deployment status', prompt: `Summarize the status and any warnings for ${taskRef}` },
        { id: 'starter-where', label: `What's deployed for ${project ?? 'this project'}?`, prompt: `What's deployed where for ${project ?? 'this project'}?` },
        { id: 'starter-stage', label: `Deploy ${target} to Staging`, prompt: `Deploy ${target} to Staging` },
      ]
    }

    case 'release': {
      const target = project && context.releaseVersion ? `${project} ${context.releaseVersion}` : 'this release'

      return [
        { id: 'starter-where', label: `Where is ${context.releaseVersion ?? 'this release'} deployed?`, prompt: `Where is ${target} currently deployed?` },
        { id: 'starter-deploy-dev', label: 'Deploy to Development', prompt: `Deploy ${target} to Development` },
        { id: 'starter-deploy-stage', label: 'Deploy to Staging', prompt: `Deploy ${target} to Staging` },
        { id: 'starter-lifecycle', label: 'Check lifecycle progression', prompt: `Show lifecycle progression for ${target}` },
      ]
    }

    case 'project-tasks':
      return [
        { id: 'starter-failures', label: 'Check recent task failures', prompt: `Show recent failed or running tasks for ${project}` },
        { id: 'starter-where', label: `What's deployed where?`, prompt: `What's deployed where for ${project}?` },
        { id: 'starter-deploy-dev', label: 'Deploy latest release to Development', prompt: `Deploy the latest release of ${project} to Development` },
      ]

    case 'project':
    case 'project-releases':
      return [
        { id: 'starter-where', label: `What's deployed where for ${project}?`, prompt: `What's deployed where for ${project}?` },
        { id: 'starter-deploy-dev', label: 'Deploy latest release to Development', prompt: `Deploy the latest release of ${project} to Development` },
        { id: 'starter-recent', label: 'Show recent deployments', prompt: `Show recent deployments for ${project}` },
        { id: 'starter-releases', label: 'List releases', prompt: `List releases for ${project}` },
      ]

    case 'environments':
      return [
        { id: 'starter-envs', label: 'List environments & protection', prompt: 'List all environments in this space and which ones are protected' },
        { id: 'starter-health', label: 'Check target health by environment', prompt: 'List deployment targets and their health grouped by environment' },
        { id: 'starter-deployed', label: `What's deployed everywhere?`, prompt: `What's currently deployed across all environments?` },
      ]

    case 'target':
    case 'targets':
      return [
        { id: 'starter-targets', label: 'List all targets & health', prompt: 'List all deployment targets and their health status' },
        { id: 'starter-unhealthy', label: 'Find unavailable targets', prompt: 'Which deployment targets are unavailable or disabled?' },
        { id: 'starter-envs', label: 'Show environments', prompt: 'List environments and projects in this space' },
      ]

    case 'tasks':
      return [
        { id: 'starter-recent-tasks', label: 'Show recent deployments', prompt: 'Show recent deployments across all projects' },
        { id: 'starter-deployed', label: `What's deployed where?`, prompt: `What's currently deployed across all projects and environments?` },
        { id: 'starter-targets', label: 'Check deployment target health', prompt: 'List all deployment targets and their health status' },
      ]

    default:
      return [
        { id: 'starter-overview', label: 'List environments & projects', prompt: 'What environments and projects are in this space?' },
        { id: 'starter-deployed', label: `What's deployed where?`, prompt: `What's currently deployed across all projects and environments?` },
        { id: 'starter-targets', label: 'Check target health', prompt: 'List all deployment targets and their health status' },
        { id: 'starter-recent', label: 'Show recent deployments', prompt: 'Show recent deployments in this space' },
      ]
  }
}

interface DeployMention {
  releaseLabel?: string
  environment?: string
}

function parseDeployName(raw: string | null | undefined): DeployMention {
  if (!raw) return {}
  const match = raw.match(/^Deploy\s+(.+?)\s+to\s+(.+)$/i)

  if (!match) return {}

  return { releaseLabel: match[1].trim(), environment: match[2].trim() }
}

function extractLastTurnTools(entries: ThreadEntry[]): ToolEntry[] {
  let start = 0

  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].kind === 'user') {
      start = i + 1
      break
    }
  }

  return entries.slice(start).filter((entry): entry is ToolEntry => entry.kind === 'tool')
}

function dedupeChips(chips: SuggestionChip[], max = 3): SuggestionChip[] {
  const seen = new Set<string>()
  const result: SuggestionChip[] = []

  for (const chip of chips) {
    const key = chip.label.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(chip)
    if (result.length >= max) break
  }

  return result
}

export interface FollowUpInput {
  entries: ThreadEntry[]
  pageContext: PageContext
  running: boolean
  awaitingApproval: boolean
  endNote: EndNote | null
}

/** Deterministic follow-up chips generated from the last turn's tools, outcomes, and current page context. */
export function getFollowUpSuggestions({ entries, pageContext, running, awaitingApproval, endNote }: FollowUpInput): SuggestionChip[] {
  if (running || awaitingApproval) return []
  if (entries.length === 0) return []

  const hasAssistantReply = entries.some((entry) => entry.kind === 'assistant')
  if (!hasAssistantReply && !endNote) return []

  if (endNote?.kind === 'failed') {
    return dedupeChips([
      { id: 'err-overview', label: 'List environments & projects', prompt: 'What environments and projects are in this space?' },
      { id: 'err-recent', label: 'Show recent deployments', prompt: pageContext.projectName ? `Show recent deployments for ${pageContext.projectName}` : 'Show recent deployments' },
    ], 2)
  }

  const tools = extractLastTurnTools(entries)
  const project = pageContext.projectName
  const toolByName = (name: string) => [...tools].reverse().find((tool) => tool.name === name)

  // 1. Apply plan / Wait task outcomes (successful deploy, failed task, rejected, expired)
  const applyTool = toolByName('squid_apply_plan')
  const waitTool = toolByName('squid_wait_task')
  const planTool = toolByName('squid_plan_deploy')

  if (applyTool && (applyTool.status === 'rejected' || applyTool.status === 'expired')) {
    const deploy = parseDeployName(toolSubtitle(applyTool.name, applyTool.argumentsJson))

    return dedupeChips([
      { id: 'rej-where', label: `What's deployed where?`, prompt: project ? `What's deployed where for ${project}?` : `What's deployed where right now?` },
      deploy.releaseLabel
        ? { id: 'rej-recent', label: `Show recent deployments`, prompt: `Show recent deployments for ${deploy.releaseLabel.replace(/\s+\d[\w.-]*$/, '')}` }
        : { id: 'rej-recent', label: 'Show recent deployments', prompt: project ? `Show recent deployments for ${project}` : 'Show recent deployments' },
      { id: 'rej-envs', label: 'List environments', prompt: 'List environments in this space' },
    ])
  }

  if (waitTool) {
    const parsedWait = parseLeadingJson(waitTool.preview)
    const state = typeof parsedWait?.state === 'string' ? parsedWait.state : ''
    const taskId = typeof parsedWait?.taskId === 'number' || typeof parsedWait?.taskId === 'string' ? String(parsedWait.taskId) : undefined
    const applyParsed = parseLeadingJson(applyTool?.preview)
    const firstOpData = Array.isArray(applyParsed?.operations) ? (applyParsed.operations[0] as { data?: { deployment?: { name?: string } } })?.data : undefined
    const deploy = parseDeployName(firstOpData?.deployment?.name ?? toolSubtitle(applyTool?.name ?? '', applyTool?.argumentsJson))
    const releaseLabel = deploy.releaseLabel ?? (project && pageContext.releaseVersion ? `${project} ${pageContext.releaseVersion}` : 'this release')

    if (state.toLowerCase() === 'failed') {
      return dedupeChips([
        { id: 'wait-err-log', label: 'Explain task errors', prompt: taskId ? `Show the error lines from task #${taskId}` : 'Show the error lines from that task log' },
        { id: 'wait-err-targets', label: 'Check target health', prompt: 'List all deployment targets and their health status' },
        { id: 'wait-err-recent', label: 'Show recent deployments', prompt: project ? `Show recent deployments for ${project}` : 'Show recent deployments' },
      ])
    }

    const chips: SuggestionChip[] = [
      { id: 'wait-log', label: 'Show the task log', prompt: taskId ? `Show the full task log for task #${taskId}` : 'Show the full task log' },
    ]
    if (deploy.environment?.toLowerCase() === 'development') {
      chips.push({ id: 'wait-promote', label: `Deploy ${releaseLabel} to Staging`, prompt: `Deploy ${releaseLabel} to Staging` })
    } else if (deploy.environment?.toLowerCase() === 'staging') {
      chips.push({ id: 'wait-prod', label: 'Check Production status', prompt: `What is currently deployed in Production${project ? ` for ${project}` : ''}?` })
    }
    chips.push({ id: 'wait-recent', label: 'Show recent deployments', prompt: project ? `Show recent deployments for ${project}` : 'Show recent deployments' })

    return dedupeChips(chips)
  }

  if (applyTool && applyTool.status === 'ok') {
    const applyParsed = parseLeadingJson(applyTool.preview)
    const firstOp = Array.isArray(applyParsed?.operations) ? (applyParsed.operations[0] as { data?: { taskId?: number | string; deployment?: { name?: string; taskId?: number | string } } }) : undefined
    const taskIdRaw = applyParsed?.taskId ?? firstOp?.data?.taskId ?? firstOp?.data?.deployment?.taskId
    const taskId = taskIdRaw != null ? String(taskIdRaw) : undefined
    const deploy = parseDeployName(firstOp?.data?.deployment?.name ?? toolSubtitle(applyTool.name, applyTool.argumentsJson))
    const releaseLabel = deploy.releaseLabel ?? (project && pageContext.releaseVersion ? `${project} ${pageContext.releaseVersion}` : 'this release')

    const chips: SuggestionChip[] = [
      { id: 'apply-log', label: 'Show the task log', prompt: taskId ? `Show the task log for task #${taskId}` : 'Show the task log for this deployment' },
    ]
    if (!deploy.environment || deploy.environment.toLowerCase() === 'development') {
      chips.push({ id: 'apply-stage', label: `Deploy ${releaseLabel} to Staging`, prompt: `Deploy ${releaseLabel} to Staging` })
    }
    chips.push({ id: 'apply-recent', label: 'Show recent deployments', prompt: project ? `Show recent deployments for ${project}` : 'Show recent deployments' })

    return dedupeChips(chips)
  }

  // 2. Blocked or refused deployment plan preview
  if (planTool && planTool.status === 'blocked') {
    const parsedPlan = parseLeadingJson(planTool.preview)
    const refusals = Array.isArray(parsedPlan?.assistantRefusals) ? parsedPlan.assistantRefusals as Array<{ code?: string }> : []
    const operations = Array.isArray(parsedPlan?.operations) ? parsedPlan.operations as Array<{ blockers?: Array<{ code?: string; message?: string }> }> : []
    const blockers = operations.flatMap((op) => op.blockers ?? [])
    const deploy = parseDeployName(toolSubtitle(planTool.name, planTool.argumentsJson))
    const releaseLabel = deploy.releaseLabel ?? (project && pageContext.releaseVersion ? `${project} ${pageContext.releaseVersion}` : 'this release')

    const isProtected = refusals.some((r) => r.code === 'AssistantProtectedEnvironment')
    const isLifecycle = blockers.some((b) => b.code === 'EnvironmentNotAllowedByLifecycle')
    const isUnavailableTargets = blockers.some((b) => /unavailable|target/i.test(b.message ?? ''))

    if (isProtected) {
      return dedupeChips([
        { id: 'blk-stage', label: `Deploy ${releaseLabel} to Staging`, prompt: `Deploy ${releaseLabel} to Staging` },
        { id: 'blk-lifecycle', label: 'Check lifecycle progression', prompt: `Show lifecycle progression for ${releaseLabel}` },
        { id: 'blk-prod-status', label: 'Check Production status', prompt: `What is currently deployed in Production?` },
      ])
    }

    if (isUnavailableTargets) {
      return dedupeChips([
        { id: 'blk-targets', label: 'List deployment targets & health', prompt: 'List all deployment targets and their health status' },
        { id: 'blk-process', label: 'Check deployment process', prompt: project ? `Inspect the deployment process for ${project}` : 'Show the deployment process steps' },
        { id: 'blk-retry', label: 'Retry deployment preview', prompt: deploy.releaseLabel && deploy.environment ? `Preview deploying ${deploy.releaseLabel} to ${deploy.environment}` : 'Preview that deployment again' },
      ])
    }

    if (isLifecycle) {
      return dedupeChips([
        { id: 'blk-allowed', label: 'Show lifecycle progression', prompt: `Show lifecycle progression for ${releaseLabel}` },
        { id: 'blk-dev', label: `Deploy ${releaseLabel} to Development`, prompt: `Deploy ${releaseLabel} to Development` },
        { id: 'blk-stage', label: `Deploy ${releaseLabel} to Staging`, prompt: `Deploy ${releaseLabel} to Staging` },
      ])
    }
  }

  // 3. Read tool follow-ups
  if (toolByName('squid_list_targets')) {
    return dedupeChips([
      { id: 'tgt-unhealthy', label: 'Which targets need attention?', prompt: 'Summarize which deployment targets are unavailable or disabled and why' },
      { id: 'tgt-recent', label: 'Show recent deployments', prompt: project ? `Show recent deployments for ${project}` : 'Show recent deployments' },
      { id: 'tgt-envs', label: 'List environments', prompt: 'List environments in this space' },
    ])
  }

  if (toolByName('squid_list_environments')) {
    return dedupeChips([
      { id: 'env-recent', label: 'Show recent deployments', prompt: project ? `Show recent deployments for ${project}` : 'Show recent deployments' },
      { id: 'env-targets', label: 'List deployment targets', prompt: 'List all deployment targets and their health status' },
      { id: 'env-where', label: `What's deployed where?`, prompt: project ? `What's deployed where for ${project}?` : `What's currently deployed across all projects?` },
    ])
  }

  if (toolByName('squid_list_projects')) {
    const parsedProjects = parseLeadingJson(toolByName('squid_list_projects')?.preview)
    const firstProject = Array.isArray(parsedProjects?.items)
      ? (parsedProjects.items[0] as { name?: string } | undefined)?.name
      : undefined
    const focus = project ?? firstProject

    return dedupeChips([
      focus
        ? { id: 'proj-where', label: `What's deployed for ${focus}?`, prompt: `What's deployed where for ${focus}?` }
        : { id: 'proj-where', label: `What's deployed where?`, prompt: `What's currently deployed across all projects?` },
      { id: 'proj-recent', label: 'Show recent deployments', prompt: 'Show recent deployments' },
      { id: 'proj-targets', label: 'Check target health', prompt: 'List all deployment targets and their health status' },
    ])
  }

  const readTool = toolByName('squid_call_read')
  if (readTool) {
    const args = parseLeadingJson(readTool.argumentsJson)
    const opId = typeof args?.operationId === 'string' ? args.operationId : ''

    if (opId === 'Release_ListReleases') {
      const parsed = parseLeadingJson(readTool.preview)
      const latestVersion = Array.isArray(parsed?.items) ? (parsed.items[0] as { version?: string } | undefined)?.version : undefined
      const label = latestVersion ? `${project ? `${project} ` : ''}${latestVersion}` : 'the latest release'

      return dedupeChips([
        { id: 'rel-deploy', label: `Deploy ${label} to Development`, prompt: `Deploy ${label} to Development` },
        { id: 'rel-where', label: 'Where is each release deployed?', prompt: project ? `What's deployed where for ${project}?` : 'Where is each release currently deployed?' },
        { id: 'rel-recent', label: 'Show recent deployments', prompt: project ? `Show recent deployments for ${project}` : 'Show recent deployments' },
      ])
    }
  }

  // 4. General calm fallback
  return dedupeChips([
    { id: 'fb-recent', label: 'Show recent deployments', prompt: project ? `Show recent deployments for ${project}` : 'Show recent deployments' },
    { id: 'fb-where', label: `What's deployed where?`, prompt: project ? `What's deployed where for ${project}?` : `What's currently deployed across all projects?` },
    { id: 'fb-targets', label: 'Check target health', prompt: 'List all deployment targets and their health status' },
  ], 2)
}
