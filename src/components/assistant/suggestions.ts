import type { PageContext } from './pageContext'
import { parseLeadingJson, type ThreadEntry, type ToolEntry } from './thread'
import type { EndNote } from './ThreadView'

export interface SuggestionChip {
  id: string
  label: string
  prompt: string
}

const NUMERIC_ID = /^\d+$/

/** Ensures every suggestion chip's visible label equals the exact prompt sent when clicked. */
function chip(id: string, text: string): SuggestionChip {
  return { id, label: text, prompt: text }
}

function parseTaskId(raw: unknown): string | undefined {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) return String(raw)
  if (typeof raw === 'string' && NUMERIC_ID.test(raw.trim())) return raw.trim()

  return undefined
}

function sanitizeServerName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const clean = raw.replace(/[\r\n\t]+/g, ' ').trim()

  if (!clean || clean.length > 80 || /[\[\]]/.test(clean)) return undefined

  return clean
}

/** Deterministic starter prompts for an empty conversation, tailored to the validated page context. */
export function getStarterSuggestions(context: PageContext): SuggestionChip[] {
  const project = context.projectName

  switch (context.kind) {
    case 'deployment': {
      const taskRef = context.taskId ? `task #${context.taskId}` : context.deploymentId ? `deployment #${context.deploymentId}` : 'this deployment'

      return [
        chip('starter-log', `Show the task log for ${taskRef}`),
        chip('starter-check', `Summarize status and warnings for ${taskRef}`),
        chip('starter-where', project ? `What's deployed where for ${project}?` : `What's deployed where?`),
        chip('starter-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
      ]
    }

    case 'release': {
      const target = project && context.releaseVersion ? `${project} ${context.releaseVersion}` : 'this release'

      return [
        chip('starter-where', `Where is ${target} currently deployed?`),
        chip('starter-lifecycle', `Show lifecycle progression for ${target}`),
        chip('starter-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
        chip('starter-envs', 'List environments and protection rules'),
      ]
    }

    case 'project-tasks':
      return [
        chip('starter-failures', project ? `Show recent failed or running tasks for ${project}` : 'Show recent failed or running tasks'),
        chip('starter-where', project ? `What's deployed where for ${project}?` : `What's deployed where?`),
        chip('starter-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
      ]

    case 'project':
    case 'project-releases':
      return [
        chip('starter-where', project ? `What's deployed where for ${project}?` : `What's deployed where?`),
        chip('starter-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
        chip('starter-releases', project ? `List releases for ${project}` : 'List releases'),
        chip('starter-targets', 'Check deployment target health'),
      ]

    case 'environments':
      return [
        chip('starter-envs', 'List environments and protection rules'),
        chip('starter-health', 'Check deployment target health by environment'),
        chip('starter-deployed', `What's deployed across all environments?`),
      ]

    case 'target':
    case 'targets':
      return [
        chip('starter-targets', 'List all deployment targets and their health status'),
        chip('starter-unhealthy', 'Which deployment targets are unavailable or disabled?'),
        chip('starter-envs', 'List environments and projects'),
      ]

    case 'tasks':
      return [
        chip('starter-recent-tasks', 'Show recent deployments'),
        chip('starter-deployed', `What's deployed where?`),
        chip('starter-targets', 'Check deployment target health'),
      ]

    default:
      return [
        chip('starter-overview', 'List environments and projects'),
        chip('starter-deployed', `What's deployed where?`),
        chip('starter-targets', 'Check deployment target health'),
        chip('starter-recent', 'Show recent deployments'),
      ]
  }
}

function extractLastTurnEntries(entries: ThreadEntry[]): ThreadEntry[] {
  let start = 0

  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i].kind === 'user') {
      start = i + 1
      break
    }
  }

  return entries.slice(start)
}

function extractLastTurnTools(entries: ThreadEntry[]): ToolEntry[] {
  return extractLastTurnEntries(entries).filter((entry): entry is ToolEntry => entry.kind === 'tool')
}

function dedupeChips(chips: SuggestionChip[], max = 3): SuggestionChip[] {
  const seen = new Set<string>()
  const result: SuggestionChip[] = []

  for (const item of chips) {
    const key = item.label.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(item)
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

/**
 * Deterministic follow-up chips built strictly from validated page context and server-produced tool results.
 * Never reads model-written tool arguments, and every chip's visible label equals the prompt it sends.
 */
export function getFollowUpSuggestions({ entries, pageContext, running, awaitingApproval, endNote }: FollowUpInput): SuggestionChip[] {
  if (running || awaitingApproval) return []
  if (entries.length === 0) return []
  if (endNote?.kind === 'stopped' || endNote?.kind === 'incomplete') return []

  const lastTurnEntries = extractLastTurnEntries(entries)
  const hasAssistantReply = lastTurnEntries.some((entry) => entry.kind === 'assistant')
  if (!hasAssistantReply && !endNote) return []

  const project = pageContext.projectName

  if (endNote?.kind === 'failed') {
    return dedupeChips([
      chip('err-overview', 'List environments and projects'),
      chip('err-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
    ], 2)
  }

  const tools = extractLastTurnTools(entries)
  const toolByName = (name: string) => [...tools].reverse().find((tool) => tool.name === name)

  const applyTool = toolByName('squid_apply_plan')
  const waitTool = toolByName('squid_wait_task')
  const planTool = toolByName('squid_plan_deploy')

  // 1. Rejected or expired apply plan
  if (applyTool && (applyTool.status === 'rejected' || applyTool.status === 'expired')) {
    return dedupeChips([
      chip('rej-where', project ? `What's deployed where for ${project}?` : `What's deployed where?`),
      chip('rej-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
      chip('rej-envs', 'List environments in this space'),
    ])
  }

  // 2. Waited task result (server-produced state & numeric taskId only)
  if (waitTool) {
    const parsedWait = parseLeadingJson(waitTool.preview)
    const state = typeof parsedWait?.state === 'string' ? parsedWait.state.toLowerCase() : ''
    const taskId = parseTaskId(parsedWait?.taskId)

    if (state === 'failed') {
      return dedupeChips([
        chip('wait-err-log', taskId ? `Show the error lines from task #${taskId}` : 'Show the error lines from that task log'),
        chip('wait-err-targets', 'Check deployment target health'),
        chip('wait-err-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
      ])
    }

    return dedupeChips([
      chip('wait-log', taskId ? `Show the task log for task #${taskId}` : 'Show the task log'),
      chip('wait-where', project ? `What's deployed where for ${project}?` : `What's deployed where?`),
      chip('wait-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
    ])
  }

  // 3. Applied plan result (server-produced taskId only)
  if (applyTool && applyTool.status === 'ok') {
    const applyParsed = parseLeadingJson(applyTool.preview)
    const firstOp = Array.isArray(applyParsed?.operations)
      ? (applyParsed.operations[0] as { data?: { taskId?: unknown; deployment?: { taskId?: unknown } } })
      : undefined
    const taskId = parseTaskId(applyParsed?.taskId ?? firstOp?.data?.taskId ?? firstOp?.data?.deployment?.taskId)

    return dedupeChips([
      chip('apply-log', taskId ? `Show the task log for task #${taskId}` : 'Show the task log for this deployment'),
      chip('apply-where', project ? `What's deployed where for ${project}?` : `What's deployed where?`),
      chip('apply-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
    ])
  }

  // 4. Blocked or refused deployment preview (server-produced codes & blockers only)
  if (planTool && planTool.status === 'blocked') {
    const parsedPlan = parseLeadingJson(planTool.preview)
    const refusals = Array.isArray(parsedPlan?.assistantRefusals) ? parsedPlan.assistantRefusals as Array<{ code?: string }> : []
    const operations = Array.isArray(parsedPlan?.operations) ? parsedPlan.operations as Array<{ blockers?: Array<{ code?: string; message?: string }> }> : []
    const blockers = operations.flatMap((op) => op.blockers ?? [])

    const isProtected = refusals.some((r) => r.code === 'AssistantProtectedEnvironment')
    const isLifecycle = blockers.some((b) => b.code === 'EnvironmentNotAllowedByLifecycle')
    const isUnavailableTargets = blockers.some((b) => /unavailable|target/i.test(b.message ?? ''))

    if (isUnavailableTargets) {
      return dedupeChips([
        chip('blk-targets', 'List deployment targets and health'),
        chip('blk-process', project ? `Inspect the deployment process for ${project}` : 'Show deployment process steps'),
        chip('blk-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
      ])
    }

    if (isProtected || isLifecycle) {
      return dedupeChips([
        chip('blk-lifecycle', project ? `Show lifecycle progression for ${project}` : 'Show lifecycle progression'),
        chip('blk-envs', 'List environments and protection rules'),
        chip('blk-where', project ? `What's deployed where for ${project}?` : `What's deployed where?`),
      ])
    }
  }

  // 5. Read tool follow-ups
  if (toolByName('squid_list_targets')) {
    return dedupeChips([
      chip('tgt-unhealthy', 'Which deployment targets are unavailable or disabled?'),
      chip('tgt-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
      chip('tgt-envs', 'List environments in this space'),
    ])
  }

  if (toolByName('squid_list_environments')) {
    return dedupeChips([
      chip('env-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
      chip('env-targets', 'Check deployment target health'),
      chip('env-where', project ? `What's deployed where for ${project}?` : `What's deployed where?`),
    ])
  }

  if (toolByName('squid_list_projects')) {
    const parsedProjects = parseLeadingJson(toolByName('squid_list_projects')?.preview)
    const firstProject = Array.isArray(parsedProjects?.items)
      ? sanitizeServerName((parsedProjects.items[0] as { name?: unknown } | undefined)?.name)
      : undefined
    const focus = project ?? firstProject

    return dedupeChips([
      chip('proj-where', focus ? `What's deployed where for ${focus}?` : `What's deployed where?`),
      chip('proj-recent', 'Show recent deployments'),
      chip('proj-targets', 'Check deployment target health'),
    ])
  }

  // 6. General calm fallback
  return dedupeChips([
    chip('fb-recent', project ? `Show recent deployments for ${project}` : 'Show recent deployments'),
    chip('fb-where', project ? `What's deployed where for ${project}?` : `What's deployed where?`),
    chip('fb-targets', 'Check deployment target health'),
  ], 2)
}
