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
  secondarySummary: string | null
  targetBadges: OperationTargetBadge[]
}

const GENERIC_DEPLOY_SUMMARY = /^deploy a release to an environment\.?$/i

export function isGenericDeploySummary(summary: string | null | undefined): boolean {
  return GENERIC_DEPLOY_SUMMARY.test((summary ?? '').trim())
}

function numericId(value: number | string | null | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) return Number(value.trim())

  return null
}

function resolveTargetDisplay(target: PlanTargetSummary, lookups: ResolvedTargetLookups): { kind: string; value: string; projectId?: number } {
  const kind = target.kind || 'Target'
  const id = numericId(target.id)
  const serverName = target.name?.trim()

  if (serverName) return { kind, value: serverName }

  if (kind.toLowerCase() === 'environment' && id != null) {
    const name = lookups.environments.get(id)
    return { kind: 'Environment', value: name ?? `#${id}` }
  }

  if (kind.toLowerCase() === 'project' && id != null) {
    const name = lookups.projects.get(id)
    return { kind: 'Project', value: name ?? `#${id}` }
  }

  if (kind.toLowerCase() === 'release' && id != null) {
    const release = lookups.releases.get(id)
    const placementProjectId = target.placements?.find((p) => p.projectId != null)?.projectId ?? undefined

    return { kind: 'Release', value: release?.version ?? `#${id}`, projectId: release?.projectId ?? placementProjectId ?? undefined }
  }

  return { kind, value: target.id != null ? `#${target.id}` : 'Unknown' }
}

/**
 * Formats a server-built plan operation using only server-provided confirmation fields
 * and Squid's own authenticated entity lookups for numeric target IDs (never LLM text).
 */
export function formatOperationDisplay(operation: PlanOperationSummary, lookups: ResolvedTargetLookups): FormattedOperationDisplay {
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

  const rawSummary = operation.summary?.trim() || operation.operationId

  if (isGenericDeploySummary(rawSummary) && (releaseLabel || environmentLabel)) {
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
      secondarySummary: null,
      targetBadges: badges,
    }
  }

  return {
    headline: rawSummary,
    secondarySummary: null,
    targetBadges: badges,
  }
}

const EMPTY_LOOKUPS: ResolvedTargetLookups = {
  projects: new Map(),
  environments: new Map(),
  releases: new Map(),
}

const releaseCache = new Map<number, ResolvedReleaseInfo>()

/** Resolves unnamed numeric targets in a server-built PlanConfirmation via Squid's read APIs. Makes zero requests if targets are absent or already named. */
export function useResolvedApprovalTargets(spaceId: number | undefined, confirmation: PlanConfirmation): ResolvedTargetLookups {
  const needed = useMemo(() => {
    let needEnvs = false
    let needProjects = false
    const releaseIds = new Set<number>()

    for (const op of confirmation.operations ?? []) {
      for (const target of op.targets ?? []) {
        if (target.name?.trim()) continue
        const kind = (target.kind ?? '').toLowerCase()
        const id = numericId(target.id)

        if (kind === 'environment' && id != null) needEnvs = true
        else if (kind === 'project' && id != null) needProjects = true
        else if (kind === 'release' && id != null) {
          releaseIds.add(id)
          if (target.placements?.some((p) => p.projectId != null)) needProjects = true
        }
      }
    }

    return { needEnvs, needProjects, releaseIds: [...releaseIds] }
  }, [confirmation])

  const [lookups, setLookups] = useState<ResolvedTargetLookups>(EMPTY_LOOKUPS)

  useEffect(() => {
    if (!needed.needEnvs && !needed.needProjects && needed.releaseIds.length === 0) return

    let active = true

    const load = async () => {
      const projects = new Map<number, string>()
      const environments = new Map<number, string>()
      const releases = new Map<number, ResolvedReleaseInfo>()

      const tasks: Promise<void>[] = []

      if (needed.needEnvs) {
        tasks.push(
          getEnvironments({ spaceId, pageSize: 500 }, { silentLoading: true })
            .then((res) => { for (const env of res.environments) environments.set(env.id, env.name) })
            .catch(() => {}),
        )
      }

      if (needed.needProjects || needed.releaseIds.length > 0) {
        tasks.push(
          getProjects({ spaceId, pageSize: 500 }, { silentLoading: true })
            .then((res) => { for (const proj of res.projects) projects.set(proj.id, proj.name) })
            .catch(() => {}),
        )
      }

      for (const releaseId of needed.releaseIds) {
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
  }, [needed, spaceId])

  return lookups
}
