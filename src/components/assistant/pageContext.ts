import { matchPath } from 'react-router-dom'
import type { SpaceInfo } from 'contexts/SpaceContext'

export type PageContextKind =
  | 'deployment'
  | 'release'
  | 'project-tasks'
  | 'project-releases'
  | 'project'
  | 'environments'
  | 'target'
  | 'targets'
  | 'tasks'
  | 'projects'
  | 'space'

export interface PageContext {
  kind: PageContextKind
  /** Stable identity for the current route context: navigating to a new key re-enables a dismissed context chip. */
  key: string
  spaceId: number
  spaceSlug: string
  spaceName: string
  /** Label shown on the removable chip in the composer; null on generic space pages. */
  chipLabel: string | null
  chipKindLabel: string | null
  projectSlug?: string
  projectName?: string
  releaseVersion?: string
  deploymentId?: string
  taskId?: string
  targetId?: string
  environmentName?: string
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Converts a URL slug such as `web-shop` into a readable fallback label (`Web Shop`). */
export function humanizeSlug(slug: string): string {
  const decoded = safeDecode(slug).trim()

  if (!decoded) return ''
  if (!/[-_]/.test(decoded) && /[A-Z]/.test(decoded)) return decoded

  return decoded
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

const NUMERIC_ID = /^\d+$/
const SAFE_SLUG = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/
const SAFE_VERSION = /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$/

function parseNumericId(raw: string | number | null | undefined): string | undefined {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw >= 0 ? String(raw) : undefined
  if (typeof raw !== 'string') return undefined

  const decoded = safeDecode(raw).trim()
  return NUMERIC_ID.test(decoded) ? decoded : undefined
}

function parseDeploymentNumber(raw: string): string | undefined {
  const decoded = safeDecode(raw).trim()
  const match = decoded.match(/^(?:Deployments-)?(\d+)$/i)

  return match ? match[1] : undefined
}

function parseSafeSlug(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const decoded = safeDecode(raw).trim()

  return SAFE_SLUG.test(decoded) ? decoded : undefined
}

function parseSafeVersion(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const decoded = safeDecode(raw).trim()

  return SAFE_VERSION.test(decoded) ? decoded : undefined
}

/** Derives frontend-only page context purely from the current route, search params, and space. */
export function parsePageContext(pathname: string, search: string, space: SpaceInfo, locationState?: { taskId?: number | string } | null): PageContext {
  const base = { spaceId: space.id, spaceSlug: space.slug, spaceName: space.name }
  const params = new URLSearchParams(search)
  const taskFromQuery = parseNumericId(params.get('taskId')) ?? parseNumericId(locationState?.taskId)

  const deploymentMatch = matchPath('/:spaceId/projects/:projectName/releases/:version/deployments/:deploymentId', pathname)
  if (deploymentMatch?.params.projectName && deploymentMatch.params.version && deploymentMatch.params.deploymentId && deploymentMatch.params.deploymentId !== 'create') {
    const projectSlug = parseSafeSlug(deploymentMatch.params.projectName)
    const releaseVersion = parseSafeVersion(deploymentMatch.params.version)
    const deploymentId = parseDeploymentNumber(deploymentMatch.params.deploymentId)

    if (projectSlug && releaseVersion && deploymentId) {
      const projectName = humanizeSlug(projectSlug)

      return {
        ...base,
        kind: 'deployment',
        key: `deployment:${space.id}:${projectSlug}:${releaseVersion}:${deploymentId}`,
        projectSlug,
        projectName,
        releaseVersion,
        deploymentId,
        taskId: taskFromQuery,
        chipKindLabel: 'Deployment',
        chipLabel: `${projectName} · ${releaseVersion} · #${deploymentId}`,
      }
    }
  }

  const releaseMatch =
    matchPath('/:spaceId/projects/:projectName/releases/:version/deployments/create', pathname) ??
    matchPath('/:spaceId/projects/:projectName/releases/:version/deploy', pathname) ??
    matchPath('/:spaceId/projects/:projectName/releases/:version', pathname)
  if (releaseMatch?.params.projectName && releaseMatch.params.version && releaseMatch.params.version !== 'create') {
    const projectSlug = parseSafeSlug(releaseMatch.params.projectName)
    const releaseVersion = parseSafeVersion(releaseMatch.params.version)

    if (projectSlug && releaseVersion) {
      const projectName = humanizeSlug(projectSlug)

      return {
        ...base,
        kind: 'release',
        key: `release:${space.id}:${projectSlug}:${releaseVersion}`,
        projectSlug,
        projectName,
        releaseVersion,
        chipKindLabel: 'Release',
        chipLabel: `${projectName} · ${releaseVersion}`,
      }
    }
  }

  const isImport = Boolean(matchPath('/:spaceId/projects/import', pathname))
  const isGroup = Boolean(matchPath('/:spaceId/projects/project-groups/:projectGroupId', pathname))

  if (!isImport && !isGroup) {
    const projectTasksMatch = matchPath('/:spaceId/projects/:projectName/tasks', pathname)
    const tasksSlug = parseSafeSlug(projectTasksMatch?.params.projectName)
    if (tasksSlug) {
      const projectName = humanizeSlug(tasksSlug)

      return {
        ...base,
        kind: 'project-tasks',
        key: `project-tasks:${space.id}:${tasksSlug}`,
        projectSlug: tasksSlug,
        projectName,
        chipKindLabel: 'Project',
        chipLabel: `${projectName} · Tasks`,
      }
    }

    const projectReleasesMatch = matchPath('/:spaceId/projects/:projectName/releases/*', pathname)
    const releasesSlug = parseSafeSlug(projectReleasesMatch?.params.projectName)
    if (releasesSlug) {
      const projectName = humanizeSlug(releasesSlug)

      return {
        ...base,
        kind: 'project-releases',
        key: `project-releases:${space.id}:${releasesSlug}`,
        projectSlug: releasesSlug,
        projectName,
        chipKindLabel: 'Project',
        chipLabel: projectName,
      }
    }

    const projectMatch = matchPath('/:spaceId/projects/:projectName/*', pathname) ?? matchPath('/:spaceId/projects/:projectName', pathname)
    const projectSlug = parseSafeSlug(projectMatch?.params.projectName)
    if (projectSlug) {
      const projectName = humanizeSlug(projectSlug)

      return {
        ...base,
        kind: 'project',
        key: `project:${space.id}:${projectSlug}`,
        projectSlug,
        projectName,
        chipKindLabel: 'Project',
        chipLabel: projectName,
      }
    }
  }

  if (matchPath('/:spaceId/environments', pathname)) {
    return {
      ...base,
      kind: 'environments',
      key: `environments:${space.id}`,
      chipKindLabel: 'Page',
      chipLabel: 'Environments',
    }
  }

  const targetMatch = matchPath('/:spaceId/deployment/targets/:targetId/*', pathname) ?? matchPath('/:spaceId/deployment/targets/:targetId', pathname)
  if (targetMatch?.params.targetId && targetMatch.params.targetId !== 'add') {
    const targetId = parseNumericId(targetMatch.params.targetId)

    if (targetId) {
      return {
        ...base,
        kind: 'target',
        key: `target:${space.id}:${targetId}`,
        targetId,
        chipKindLabel: 'Target',
        chipLabel: `Target #${targetId}`,
      }
    }
  }

  if (matchPath('/:spaceId/deployment/targets/*', pathname) || matchPath('/:spaceId/deployment/targets', pathname)) {
    return {
      ...base,
      kind: 'targets',
      key: `targets:${space.id}`,
      chipKindLabel: 'Page',
      chipLabel: 'Deployment targets',
    }
  }

  if (matchPath('/tasks', pathname)) {
    return {
      ...base,
      kind: 'tasks',
      key: `tasks:${space.id}`,
      chipKindLabel: 'Page',
      chipLabel: 'Tasks',
    }
  }

  if (matchPath('/:spaceId/projects', pathname)) {
    return {
      ...base,
      kind: 'projects',
      key: `projects:${space.id}`,
      chipKindLabel: null,
      chipLabel: null,
    }
  }

  return {
    ...base,
    kind: 'space',
    key: `space:${space.id}`,
    chipKindLabel: null,
    chipLabel: null,
  }
}

/** Updates a parsed PageContext with an exact project display name once resolved from cache or API. */
export function withResolvedProjectName(context: PageContext, resolvedName: string | null | undefined): PageContext {
  const name = resolvedName?.replace(/[\r\n\t]+/g, ' ').trim()

  if (!name || !context.projectSlug || name === context.projectName) return context

  if (context.kind === 'deployment' && context.releaseVersion && context.deploymentId) {
    return { ...context, projectName: name, chipLabel: `${name} · ${context.releaseVersion} · #${context.deploymentId}` }
  }
  if (context.kind === 'release' && context.releaseVersion) {
    return { ...context, projectName: name, chipLabel: `${name} · ${context.releaseVersion}` }
  }
  if (context.kind === 'project-tasks') {
    return { ...context, projectName: name, chipLabel: `${name} · Tasks` }
  }

  return { ...context, projectName: name, chipLabel: name }
}

/** Builds the honest, visible prefix included in the user's message when the context chip is attached. */
export function buildContextPrefix(context: PageContext | null): string | null {
  if (!context || !context.chipLabel) return null

  switch (context.kind) {
    case 'deployment': {
      const parts = [
        context.projectName ? `Project "${context.projectName}"` : null,
        context.releaseVersion ? `Release "${context.releaseVersion}"` : null,
        context.deploymentId ? `Deployment #${context.deploymentId}` : null,
        context.taskId ? `Task #${context.taskId}` : null,
      ].filter(Boolean)

      return parts.length > 0 ? `[Context: ${parts.join(', ')}]` : null
    }
    case 'release': {
      const parts = [
        context.projectName ? `Project "${context.projectName}"` : null,
        context.releaseVersion ? `Release "${context.releaseVersion}"` : null,
      ].filter(Boolean)

      return parts.length > 0 ? `[Context: ${parts.join(', ')}]` : null
    }
    case 'project-tasks':
      return context.projectName ? `[Context: Project "${context.projectName}", Tasks]` : null
    case 'project':
    case 'project-releases':
      return context.projectName ? `[Context: Project "${context.projectName}"]` : null
    case 'environments':
      return '[Context: Environments]'
    case 'targets':
      return '[Context: Deployment targets]'
    case 'target':
      return `[Context: ${context.chipLabel}]`
    case 'tasks':
      return '[Context: Tasks]'
    default:
      return null
  }
}

function messageAlreadyCoversContext(text: string, context: PageContext): boolean {
  const lower = text.toLowerCase()

  switch (context.kind) {
    case 'project':
    case 'project-releases':
    case 'project-tasks':
      return Boolean(context.projectName && lower.includes(context.projectName.toLowerCase()))
    case 'release':
      return Boolean(
        context.projectName &&
        context.releaseVersion &&
        lower.includes(context.projectName.toLowerCase()) &&
        lower.includes(context.releaseVersion.toLowerCase()),
      )
    case 'deployment':
      return Boolean(
        context.projectName &&
        context.deploymentId &&
        lower.includes(context.projectName.toLowerCase()) &&
        lower.includes(context.deploymentId.toLowerCase()),
      )
    case 'environments':
      return /\benvironment/i.test(text)
    case 'targets':
      return /\btarget/i.test(text)
    case 'target':
      return Boolean(context.targetId && lower.includes(context.targetId.toLowerCase()))
    case 'tasks':
      return /\btask/i.test(text)
    default:
      return true
  }
}

/**
 * Prepends the visible context tag to the user's message so the text shown in the thread
 * is identical to what is sent to the server (no hidden prompt injection).
 */
export function applyContextToMessage(text: string, context: PageContext | null): string {
  const trimmed = text.trim()

  if (!trimmed || !context) return trimmed
  if (messageAlreadyCoversContext(trimmed, context)) return trimmed

  const prefix = buildContextPrefix(context)

  return prefix ? `${prefix} ${trimmed}` : trimmed
}
