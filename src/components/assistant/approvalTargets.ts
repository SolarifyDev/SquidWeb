import { useEffect, useMemo, useState } from 'react'
import { getEnvironments } from 'pages/apis/environment'
import { getProjects } from 'pages/apis/project'
import { getRelease } from 'pages/apis/release'
import type { PlanConfirmation, PlanOperationSummary, PlanTargetSummary } from 'pages/apis/planApproval'

export interface ResolvedReleaseInfo {
  version: string
  projectId?: number
}

export interface ResolvedTargetLookups {
  projects: Map<number, string>
  environments: Map<number, string>
  releases: Map<number, ResolvedReleaseInfo>
}

export interface OperationTargetBadge {
  kind: string
  value: string
}

export interface FormattedOperationDisplay {
  headline: string
  detailLines: string[]
  secondarySummary: string | null
  targetBadges: OperationTargetBadge[]
}

const GENERIC_DEPLOY_SUMMARY = /^deploy a release to an environment\.?$/i

/** Server `ResourceKind` enum values (REST sends integers; SSE sends names). */
const RESOURCE_KIND_BY_ID: Record<number, string> = {
  1: 'Project',
  2: 'ProjectGroup',
  3: 'Environment',
  4: 'Release',
  5: 'Deployment',
  6: 'DeploymentProcess',
  7: 'DeploymentStep',
  8: 'Channel',
  9: 'ServerTask',
  10: 'VariableSet',
  11: 'Machine',
  12: 'Interruption',
  13: 'Lifecycle',
  14: 'DeploymentAccount',
  15: 'Certificate',
  16: 'ExternalFeed',
  17: 'MachinePolicy',
  18: 'TargetTag',
  19: 'Team',
  20: 'ScopedUserRole',
  21: 'LibraryVariableSet',
  22: 'DeploymentAction',
}

/** Normalizes a `PlanTargetSummary.kind` from either a numeric REST `ResourceKind` enum or a string name. */
export function normalizeResourceKind(kind: number | string | null | undefined): string {
  if (typeof kind === 'number' && Number.isFinite(kind)) {
    return RESOURCE_KIND_BY_ID[kind] ?? 'Target'
  }

  if (typeof kind === 'string') {
    const trimmed = kind.trim()

    if (!trimmed) return 'Target'
    if (/^\d+$/.test(trimmed)) return RESOURCE_KIND_BY_ID[Number(trimmed)] ?? 'Target'

    return trimmed
  }

  return 'Target'
}

export function isGenericDeploySummary(summary: string | null | undefined): boolean {
  return GENERIC_DEPLOY_SUMMARY.test((summary ?? '').trim())
}

function cleanDetails(details: string[] | null | undefined): string[] {
  return (details ?? []).map((line) => line.trim()).filter(Boolean)
}

function numericId(value: number | string | null | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim())

  return null
}

function resolveTargetDisplay(target: PlanTargetSummary, lookups: ResolvedTargetLookups): { kind: string; value: string; projectId?: number } {
  const kind = normalizeResourceKind(target.kind)
  const kindLower = kind.toLowerCase()
  const id = numericId(target.id)
  const serverName = target.name?.trim()

  if (serverName) return { kind, value: serverName }

  if (kindLower === 'environment' && id != null) {
    const name = lookups.environments.get(id)
    return { kind: 'Environment', value: name ?? `#${id}` }
  }

  if (kindLower === 'project' && id != null) {
    const name = lookups.projects.get(id)
    return { kind: 'Project', value: name ?? `#${id}` }
  }

  if (kindLower === 'release' && id != null) {
    const release = lookups.releases.get(id)
    const placementProjectId = target.placements?.find((p) => p.projectId != null)?.projectId ?? undefined

    return { kind: 'Release', value: release?.version ?? `#${id}`, projectId: release?.projectId ?? placementProjectId ?? undefined }
  }

  return { kind, value: target.id != null ? `#${target.id}` : 'Unknown' }
}

const EMPTY_LOOKUPS: ResolvedTargetLookups = {
  projects: new Map(),
  environments: new Map(),
  releases: new Map(),
}

/**
 * Formats a server-built plan operation. Prefers server-supplied `details` verbatim when present
 * (showing the first details line as the heading for generic deploy summaries and the rest as the list).
 * Falls back to Squid's authenticated entity lookups for numeric target IDs only on older servers with no details.
 */
export function formatOperationDisplay(
  operation: PlanOperationSummary,
  lookups: ResolvedTargetLookups = EMPTY_LOOKUPS,
): FormattedOperationDisplay {
  const rawSummary = operation.summary?.trim() || ''
  const details = cleanDetails(operation.details)

  // Prefer server-built details whenever provided: never replace them with client-built text or extra badges.
  if (details.length > 0) {
    if (!rawSummary || isGenericDeploySummary(rawSummary)) {
      return {
        headline: details[0],
        detailLines: details.slice(1),
        secondarySummary: null,
        targetBadges: [],
      }
    }

    return {
      headline: rawSummary,
      detailLines: details,
      secondarySummary: null,
      targetBadges: [],
    }
  }

  const targets = operation.targets ?? []
  const badges: OperationTargetBadge[] = []
  let projectLabel: string | null = null
  let releaseLabel: string | null = null
  let environmentLabel: string | null = null
  let inferredProjectId: number | undefined

  for (const target of targets) {
    const resolved = resolveTargetDisplay(target, lookups)
    const kindLower = resolved.kind.toLowerCase()

    if (kindLower === 'project') {
      projectLabel = resolved.value
      badges.push({ kind: 'Project', value: resolved.value })
    } else if (kindLower === 'release') {
      releaseLabel = resolved.value
      if (resolved.projectId != null) inferredProjectId = resolved.projectId
      badges.push({ kind: 'Release', value: resolved.value })
    } else if (kindLower === 'environment') {
      environmentLabel = resolved.value
      badges.push({ kind: 'Environment', value: resolved.value })
    } else {
      badges.push({ kind: resolved.kind, value: resolved.value })
    }
  }

  if (!projectLabel && inferredProjectId != null) {
    const lookedUpProject = lookups.projects.get(inferredProjectId)
    if (lookedUpProject) {
      projectLabel = lookedUpProject
      badges.unshift({ kind: 'Project', value: lookedUpProject })
    }
  }

  const fallbackHeadline = rawSummary || operation.operationId

  if (isGenericDeploySummary(fallbackHeadline) && (releaseLabel || environmentLabel)) {
    const releasePart = projectLabel && releaseLabel
      ? `${projectLabel} ${releaseLabel.startsWith('#') ? `Release ${releaseLabel}` : releaseLabel}`
      : releaseLabel
        ? (releaseLabel.startsWith('#') ? `Release ${releaseLabel}` : releaseLabel)
        : 'release'
    const envPart = environmentLabel
      ? (environmentLabel.startsWith('#') ? `Environment ${environmentLabel}` : environmentLabel)
      : 'environment'

    return {
      headline: `Deploy ${releasePart} to ${envPart}`,
      detailLines: [],
      secondarySummary: null,
      targetBadges: badges,
    }
  }

  return {
    headline: fallbackHeadline,
    detailLines: [],
    secondarySummary: null,
    targetBadges: badges,
  }
}

/** Returns the human-readable heading for an operation (server's first details line when summary is generic). */
export function operationHeading(
  operation: PlanOperationSummary | null | undefined,
  lookups: ResolvedTargetLookups = EMPTY_LOOKUPS,
): string | undefined {
  if (!operation) return undefined

  const headline = formatOperationDisplay(operation, lookups).headline.trim()

  if (!headline || isGenericDeploySummary(headline)) return undefined

  return headline
}

const releaseCache = new Map<number, ResolvedReleaseInfo>()

/**
 * Fallback lookup for unnamed numeric targets in older servers that omit `details`.
 * Makes zero requests when all operations have non-empty `details` or named targets,
 * and keys the effect stably so periodic approval polling does not refetch.
 */
export function useResolvedApprovalTargets(spaceId: number | undefined, confirmation: PlanConfirmation): ResolvedTargetLookups {
  const { lookupKey, needEnvs, needProjects, releaseIds } = useMemo(() => {
    let envs = false
    let projects = false
    const releases = new Set<number>()

    for (const op of confirmation.operations ?? []) {
      if (cleanDetails(op.details).length > 0) continue

      for (const target of op.targets ?? []) {
        if (target.name?.trim()) continue
        const kind = normalizeResourceKind(target.kind).toLowerCase()
        const id = numericId(target.id)

        if (kind === 'environment' && id != null) envs = true
        else if (kind === 'project' && id != null) projects = true
        else if (kind === 'release' && id != null) {
          releases.add(id)
          if (target.placements?.some((p) => p.projectId != null)) projects = true
        }
      }
    }

    const sortedReleaseIds = [...releases].sort((a, b) => a - b)
    const key = !envs && !projects && sortedReleaseIds.length === 0
      ? ''
      : `${spaceId ?? ''}|${envs ? 1 : 0}|${projects ? 1 : 0}|${sortedReleaseIds.join(',')}`

    return { lookupKey: key, needEnvs: envs, needProjects: projects, releaseIds: sortedReleaseIds }
  }, [confirmation, spaceId])

  const [lookups, setLookups] = useState<ResolvedTargetLookups>(EMPTY_LOOKUPS)

  useEffect(() => {
    if (!lookupKey) return

    let active = true

    const load = async () => {
      const projects = new Map<number, string>()
      const environments = new Map<number, string>()
      const releases = new Map<number, ResolvedReleaseInfo>()

      const tasks: Promise<void>[] = []

      if (needEnvs) {
        tasks.push(
          getEnvironments({ spaceId, pageSize: 500 }, { silentLoading: true })
            .then((res) => { for (const env of res.environments) environments.set(env.id, env.name) })
            .catch(() => {}),
        )
      }

      if (needProjects || releaseIds.length > 0) {
        tasks.push(
          getProjects({ spaceId, pageSize: 500 }, { silentLoading: true })
            .then((res) => { for (const proj of res.projects) projects.set(proj.id, proj.name) })
            .catch(() => {}),
        )
      }

      for (const releaseId of releaseIds) {
        const cached = releaseCache.get(releaseId)
        if (cached) {
          releases.set(releaseId, cached)
          continue
        }
        tasks.push(
          getRelease(releaseId)
            .then((rel) => {
              const info = { version: rel.version, projectId: rel.projectId }
              releaseCache.set(releaseId, info)
              releases.set(releaseId, info)
            })
            .catch(() => {}),
        )
      }

      await Promise.all(tasks)
      if (active) setLookups({ projects, environments, releases })
    }

    void load()

    return () => { active = false }
    // Keyed strictly on the stable primitive lookupKey so fresh polling objects do not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupKey])

  return lookups
}
