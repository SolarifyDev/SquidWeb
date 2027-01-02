import type { DeploymentStepDto } from 'pages/apis/deploymentProcess'
import type { ProjectTriggerGitSource } from 'pages/apis/projectTrigger'

export interface GitRepositorySource {
  /**
   * Stable repository key (`url#branch`). Triggers saved before this field existed are matched on url+branch instead,
   * so an older configuration still resolves to a live source.
   */
  sourceId?: string
  url: string
  branch: string
  accountId?: number
  includePaths: string[]
  excludePaths: string[]
}

/**
 * One repository referenced by the project's deployment process. The same repository can be used by several steps,
 * so the option aggregates every reference instead of repeating the repository once per step.
 */
export interface GitRepositorySourceOption {
  /** Stable identity used for selection and submission: `url#branch`. */
  id: string
  url: string
  branch: string
  stepIds: number[]
  stepNames: string[]
  actionNames: string[]
  /** Engine only accepts absolute HTTPS URLs, so an SSH or plain-HTTP step cannot be watched yet. */
  isSupported: boolean
  unsupportedReason: string | null
}

/** The identity of a repository, independent of which steps reference it. */
export function triggerSourceKey(url: string, branch: string) {
  // Trailing slashes are accepted by Git hosts but would otherwise make the same repository appear twice.
  const normalizedUrl = String(url ?? '').trim().replace(/\/+$/, '')
  return `${normalizedUrl}#${String(branch ?? '').trim()}`
}

const GIT_URL_PROPERTY = 'Squid.Action.Git.RepositoryUrl'
const GIT_REFERENCE_PROPERTY = 'Squid.Action.Git.Reference'

/**
 * The step editors write `Squid.Action.Git.RepositoryUrl`, but older/imported processes can carry the same value
 * under another namespace. Any property whose name ends with `Git.RepositoryUrl` (or the bare short names) counts.
 */
function isGitUrlPropertyName(name: string) {
  const normalized = String(name ?? '').trim()
  return normalized === GIT_URL_PROPERTY
    || normalized.endsWith('.Git.RepositoryUrl')
    || normalized === 'Git.RepositoryUrl'
    || normalized === 'GitRepositoryUrl'
    || normalized === 'RepositoryUrl'
}

function isGitReferencePropertyName(name: string) {
  const normalized = String(name ?? '').trim()
  return normalized === GIT_REFERENCE_PROPERTY
    || normalized.endsWith('.Git.Reference')
    || normalized === 'GitReference'
}

/** Both step and action properties carry the same name/value pair; only their owner id differs. */
type Properties = readonly { propertyName: string; propertyValue: string }[] | null | undefined

function propertyValue(properties: Properties | undefined, matches: (name: string) => boolean) {
  for (const property of properties ?? []) {
    const value = String(property?.propertyValue ?? '').trim()
    if (value && matches(String(property?.propertyName ?? ''))) return value
  }
  return undefined
}

/** A Git expression such as `#{Project.GitUrl}` still identifies a repository the process clones. */
export function isVariableExpression(value: string) {
  return /^#\{[^}]+\}$/.test(String(value ?? '').trim())
}

function isTriggerableRepositoryUrl(value: string) {
  return isGitRepositoryUrl(value) || isVariableExpression(value)
}

/** What the deployment process actually contributed, so an empty list can explain itself instead of guessing. */
export interface GitRepositorySourceDiagnostics {
  stepCount: number
  actionCount: number
  /** Git-looking property names found on steps/actions, whether or not they resolved to a repository. */
  gitPropertyNames: string[]
  /** Repositories the process references but the trigger cannot watch, because the address is not absolute. */
  rejectedUrls: { stepName: string; actionName: string; url: string }[]
}

export interface GitRepositorySourceInspection {
  sources: GitRepositorySourceOption[]
  diagnostics: GitRepositorySourceDiagnostics
}

export function inspectGitRepositoryTriggers(steps: DeploymentStepDto[] | null | undefined): GitRepositorySourceInspection {
  const sources = new Map<string, GitRepositorySourceOption>()
  const gitPropertyNames = new Set<string>()
  const rejectedUrls: GitRepositorySourceDiagnostics['rejectedUrls'] = []
  let stepCount = 0
  let actionCount = 0

  const collect = (properties: Properties | undefined) => {
    for (const property of properties ?? []) {
      const name = String(property?.propertyName ?? '')
      if (/git/i.test(name)) gitPropertyNames.add(name)
    }
  }

  for (const [stepIndex, step] of (steps ?? []).entries()) {
    if (!step) continue
    stepCount += 1
    const stepProperties = step.properties ?? []
    collect(stepProperties)
    if (step.isDisabled) continue
    const actions = step.actions ?? []
    for (const [actionIndex, action] of actions.entries()) {
      if (!action) continue
      actionCount += 1
      const properties = action.properties ?? []
      collect(properties)
      if (action.isDisabled) continue
      const scriptSource = propertyValue(properties, (name) => name.toLowerCase() === 'squid.action.script.scriptsource')?.toLowerCase()
      if (scriptSource === 'inline' || scriptSource === 'package') continue
      const url = propertyValue(properties, isGitUrlPropertyName) ?? propertyValue(stepProperties, isGitUrlPropertyName)
      if (!url) continue
      if (!isTriggerableRepositoryUrl(url)) {
        rejectedUrls.push({
          stepName: step.name?.trim() || `Step ${stepIndex + 1}`,
          actionName: action.name?.trim() || `Action ${actionIndex + 1}`,
          url,
        })
        continue
      }
      const reference = (propertyValue(properties, isGitReferencePropertyName)
        ?? propertyValue(stepProperties, isGitReferencePropertyName)
        ?? '').replace(/^refs\/heads\//, '')
      const branch = isGitBranch(reference) && !reference.includes('#{') ? reference : ''
      const id = triggerSourceKey(url, branch)
      const stepName = step.name?.trim() || `Step ${stepIndex + 1}`
      const actionName = action.name?.trim() || `Action ${actionIndex + 1}`
      const isSupported = isEngineSupportedGitUrl(url) && !!branch
      const unsupportedReason = isEngineSupportedGitUrl(url)
        ? branch ? null : 'Specify a short branch name in the deployment step.'
        : isVariableExpression(url) ? UNRESOLVED_EXPRESSION_REASON : UNSUPPORTED_PROTOCOL_REASON
      const existing = sources.get(id)
      if (existing) {
        if (!existing.stepIds.includes(step.id)) {
          existing.stepIds.push(step.id)
          existing.stepNames.push(stepName)
        }
        if (!existing.actionNames.includes(actionName)) existing.actionNames.push(actionName)
        continue
      }
      sources.set(id, {
        id,
        url,
        branch,
        stepIds: [step.id],
        stepNames: [stepName],
        actionNames: [actionName],
        isSupported,
        unsupportedReason,
      })
    }
  }

  return {
    sources: [...sources.values()],
    diagnostics: { stepCount, actionCount, gitPropertyNames: [...gitPropertyNames].sort(), rejectedUrls },
  }
}

/** Octopus only offers repositories that the project's deployment process already references. */
export function readGitRepositorySources(steps: DeploymentStepDto[]): GitRepositorySourceOption[] {
  return inspectGitRepositoryTriggers(steps).sources
}

/** The human name Octopus shows in the picker: the last path segment of the repository URL. */
export function gitRepositoryName(url: string) {
  const cleaned = String(url ?? '').trim().replace(/[/]+$/, '').replace(/\.git$/i, '')
  const segments = cleaned.split(/[/:]/).filter(Boolean)
  return segments[segments.length - 1] || cleaned || 'Repository'
}

export function gitRepositorySourceLabel(source: GitRepositorySourceOption) {
  return gitRepositoryName(source.url)
}

export function matchesGitRepositorySource(source: GitRepositorySourceOption, query: string) {
  const text = query.trim().toLowerCase()
  if (!text) return true
  return [gitRepositoryName(source.url), source.url, source.branch, ...source.stepNames, ...source.actionNames]
    .some((value) => value.toLowerCase().includes(text))
}

/**
 * Maps the canonical 3.4.2 aggregate response. The API already merges references per url + branch; the map keeps
 * that guarantee defensively and normalises the single-value/first-reference fields.
 */
export function gitRepositorySourcesFromApi(items: ProjectTriggerGitSource[] | null | undefined): GitRepositorySourceOption[] {
  const sources = new Map<string, GitRepositorySourceOption>()
  for (const item of items ?? []) {
    const url = String(item.repositoryUrl ?? '').trim()
    const branch = String(item.defaultBranch ?? '').trim()
    const supported = item.isAvailable && isEngineSupportedGitUrl(url) && isGitBranch(branch) && !branch.includes('#{')
    const id = supported ? triggerSourceKey(url, branch)
      : 'unavailable:' + (item.deploymentActionId ?? item.deploymentActionSlug ?? sources.size)
    const stepIds = item.stepIds?.length ? item.stepIds : item.stepId != null ? [item.stepId] : []
    const stepNames = item.stepNames?.length ? item.stepNames : item.stepName ? [item.stepName] : []
    const actionNames = item.actionNames?.length ? item.actionNames : item.actionName ? [item.actionName] : []
    const existing = sources.get(id)
    if (existing) {
      for (const value of stepIds) if (!existing.stepIds.includes(value)) existing.stepIds.push(value)
      for (const value of stepNames) if (!existing.stepNames.includes(value)) existing.stepNames.push(value)
      for (const value of actionNames) if (!existing.actionNames.includes(value)) existing.actionNames.push(value)
      if (supported) {
        existing.isSupported = true
        existing.unsupportedReason = null
      }
      continue
    }
    sources.set(id, {
      id,
      url,
      branch,
      stepIds,
      stepNames,
      actionNames,
      isSupported: supported,
      unsupportedReason: supported ? null : item.unavailableReason ?? (isEngineSupportedGitUrl(url) ? 'Specify a short branch name in the deployment step.' : UNSUPPORTED_PROTOCOL_REASON),
    })
  }
  return [...sources.values()]
}

export function findGitRepositorySource(
  sources: GitRepositorySourceOption[],
  repository: Pick<GitRepositorySource, 'url' | 'branch'> & { sourceId?: string },
) {
  const key = repository.sourceId || triggerSourceKey(repository.url, repository.branch)
  return sources.find((source) => source.id === key)
    ?? sources.find((source) => source.url === repository.url && source.branch === repository.branch)
}

export interface GitRepositoryConfiguration {
  schemaVersion: 1
  channelId: number
  repositories: GitRepositorySource[]
  useDefaultReleaseVersioning?: boolean
}

const GIT_URL_SCHEMES = ['https:', 'http:', 'ssh:', 'git:']
const SCP_STYLE_URL = /^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:(?!\/\/)[^?#\s\\]+$/

/**
 * Octopus treats every repository the deployment process can clone as a trigger source: hosted HTTPS URLs,
 * on-premise HTTP URLs, `ssh://` remotes and SCP-style `git@host:org/repo.git` shorthands. Credentials embedded in
 * the URL stay invalid because the trigger only needs a read-only reference.
 */
export function isGitRepositoryUrl(value: string) {
  const url = String(value ?? '').trim()
  if (!url || /[\s\\?#]/.test(url)) return false
  if (SCP_STYLE_URL.test(url)) return true
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return false
  try {
    const parsed = new URL(url)
    if (!GIT_URL_SCHEMES.includes(parsed.protocol) || !parsed.hostname) return false
    if (parsed.password) return false
    const authority = url.slice(url.indexOf('//') + 2).split(/[/?#]/)[0]
    return parsed.protocol === 'ssh:' || parsed.protocol === 'git:' || (!!authority && !authority.includes('@'))
  } catch {
    return false
  }
}

/**
 * The Engine contract only accepts a plain absolute HTTPS URL: no credentials, query, fragment, SSH or SCP shorthand.
 * Octopus can clone more protocols, but a trigger saved with one of them would be rejected on save.
 */
export function isEngineSupportedGitUrl(value: string) {
  const url = String(value ?? '').trim()
  if (url.length > 2048 || !/^https:\/\//i.test(url) || /[\s\\?#@]/.test(url)) return false
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || !parsed.hostname) return false
    const authority = url.slice(url.indexOf('//') + 2).split(/[/?#]/)[0]
    return !!authority
  } catch {
    return false
  }
}

const UNSUPPORTED_PROTOCOL_REASON = 'Engine can only watch absolute HTTPS repository URLs. Change this step to use an HTTPS remote before selecting it.'
const UNRESOLVED_EXPRESSION_REASON = 'This step uses a variable expression. Replace it with an absolute HTTPS URL before selecting it.'

export function isGitBranch(value: string) {
  return !!value && value.length <= 255 && value !== '@' && !value.startsWith('-') && !value.startsWith('refs/')
    && !/[\p{White_Space}\p{Cc}~^:?*\[\\]/u.test(value) && !value.includes('..') && !value.includes('@{')
    && !value.endsWith('.') && value.split('/').every((part) => !!part && !part.startsWith('.') && !part.endsWith('.lock'))
}

/**
 * Engine validates the stored JSON strictly and rejects unknown fields, so the UI-only `sourceId` never leaves the browser.
 * Repository identity on the wire stays `url` + `branch`, which is also what the Engine re-validates and deduplicates.
 */
export function gitRepositoryPayloadRepositories(repositories: GitRepositorySource[]) {
  return repositories.map((repository) => ({
    url: repository.url.trim().replace(/\/+$/, ''),
    branch: repository.branch.trim(),
    ...(repository.accountId != null ? { accountId: repository.accountId } : {}),
    includePaths: [...repository.includePaths],
    excludePaths: [...repository.excludePaths],
  }))
}

export function readGitRepositoryConfiguration(configuration?: Record<string, unknown> | null): GitRepositoryConfiguration {
  const config = configuration as Partial<GitRepositoryConfiguration> | null | undefined
  return {
    schemaVersion: 1,
    channelId: config?.channelId as number,
    repositories: config?.repositories?.map((repository) => ({
      ...repository,
      // Always derive the key: an incoming sourceId must never make the same url + branch look like two rows.
      sourceId: triggerSourceKey(repository.url, repository.branch),
      includePaths: [...(repository.includePaths ?? [])],
      excludePaths: [...(repository.excludePaths ?? [])],
    })) ?? [],
    useDefaultReleaseVersioning: config?.useDefaultReleaseVersioning === true,
  }
}
