import { useCallback, useEffect, useMemo, useState } from 'react'
import { message } from 'antd'
import { type ProjectDto } from 'pages/apis/project'
import { getRelease, getReleaseLifecycleProgression, getReleases, getReleaseVariableSnapshot, updateReleaseVariables, type ReleaseDto, type ReleaseLifecycleProgressionDto } from 'pages/apis/release'
import { peekViewCache, writeViewCache } from 'utils/readCache'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getLifecycles, type LifecycleDto } from 'pages/apis/lifecycle'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import { getDeploymentSteps, getPackageReferences, type DeploymentStepDto, type PackageReferenceItem } from 'pages/apis/deploymentProcess'
import { getMachines, type MachineDto } from 'pages/apis/machine'
import { getTargetTags, type TargetTagDto } from 'pages/apis/targetTag'
import { GetVariableSet, VariableScopeType, type VariableDto, type VariableScopeDto } from 'pages/apis/variableSet'
import { getExternalFeedPackageNotes, type ExternalFeedPackageNotesItem } from 'pages/apis/externalFeed'
import { buildPackageNoteRequests, buildReleasePackages, buildSelectedPackageVersions, formatActionScopeLabel, indexPackageNotes, positiveIds, resolveScopeLabel, sortSnapshotRows, toSnapshotRow, UNKNOWN_SNAPSHOT_SOURCE, variableSetSource, type PackageNoteRequest, type SnapshotRow, type SnapshotSource, type SnapshotSourceLinks } from './releaseDetailModel'

// ── Release page data ────────────────────────────────────────────────────────

export interface ReleasePageData {
  project: ProjectDto | null
  release: ReleaseDto | null
  progression: ReleaseLifecycleProgressionDto | null
  channels: ChannelDto[]
  channel: ChannelDto | null
  lifecycle: LifecycleDto | null
  environments: EnvironmentDto[]
  machines: MachineDto[]
  targetTags: TargetTagDto[]
  deploymentSteps: DeploymentStepDto[]
  packageReferences: PackageReferenceItem[]
}

const EMPTY_PAGE: ReleasePageData = { project: null, release: null, progression: null, channels: [], channel: null, lifecycle: null, environments: [], machines: [], targetTags: [], deploymentSteps: [], packageReferences: [] }

const RELEASE_PAGE_SIZE = 200
const RELEASE_MAX_PAGES = 50

async function findReleaseInScope(projectId: number, version: string, channelId?: number): Promise<ReleaseDto | null> {
  for (let pageIndex = 1; pageIndex <= RELEASE_MAX_PAGES; pageIndex += 1) {
    const response = await getReleases({ projectId, pageIndex, pageSize: RELEASE_PAGE_SIZE, ...(typeof channelId === 'number' ? { channelId } : {}) }).catch(() => null)

    if (!response) return null

    const releases = response.releases ?? []
    const found = releases.find((release) => release.version?.trim() === version)

    if (found) return found

    const totalCount = Number.isFinite(response.count) ? response.count : 0

    if (totalCount <= pageIndex * RELEASE_PAGE_SIZE || releases.length === 0) break
  }

  return null
}

async function findRelease(projectId: number, version: string, channels: ChannelDto[]): Promise<ReleaseDto | null> {
  const targetVersion = version.trim()

  if (!targetVersion) return null

  for (const channel of channels) {
    const found = await findReleaseInScope(projectId, targetVersion, channel.id)

    if (found) return found
  }

  return findReleaseInScope(projectId, targetVersion)
}

async function loadProjectContext(project: ProjectDto, releaseIdFromQuery: number | null, signal?: AbortSignal) {
  const [channelRes, lifecycleRes, environmentRes, machineRes, tagRes, stepRes, releaseFromId] = await Promise.all([
    getChannels({ projectId: project.id, pageSize: 1000 }).catch(() => null),
    getLifecycles({ pageSize: 100 }).catch(() => null),
    getEnvironments({ pageSize: 1000 }).catch(() => null),
    getMachines({ pageIndex: 1, pageSize: 1000, spaceId: project.spaceId }).catch(() => null),
    getTargetTags().catch(() => null),
    getDeploymentSteps({ processId: project.deploymentProcessId, pageIndex: 1, pageSize: 1000 }).catch(() => null),
    releaseIdFromQuery ? getRelease(releaseIdFromQuery, { signal }).catch(() => null) : Promise.resolve(null),
  ])

  return {
    channels: channelRes?.channels.filter((channel) => channel.projectId === project.id) ?? [],
    lifecycles: lifecycleRes?.lifecycles ?? [],
    environments: (environmentRes?.environments ?? []).filter((environment) => environment.spaceId === project.spaceId),
    machines: (machineRes?.machines ?? []).filter((machine) => machine.spaceId === project.spaceId),
    targetTags: (tagRes?.targetTags ?? []).filter((tag) => tag.spaceId === project.spaceId),
    deploymentSteps: stepRes?.steps ?? [],
    releaseFromId: releaseFromId?.projectId === project.id ? releaseFromId : null,
  }
}

async function loadReleaseLifecycle(release: ReleaseDto | null, project: ProjectDto, channels: ChannelDto[], lifecycles: LifecycleDto[]) {
  if (!release) return { progression: null, channel: null, lifecycle: null }

  const progression = await getReleaseLifecycleProgression(release.id).catch(() => null)
  const channel = channels.find((item) => item.id === release.channelId) ?? null
  // A default channel has no lifecycle of its own, so it follows the project's.
  const lifecycleId = progression?.lifecycleId ?? channel?.lifecycleId ?? project.lifecycleId

  return { progression, channel, lifecycle: lifecycles.find((item) => item.id === lifecycleId) ?? null }
}

async function loadReleasePage(
  projectName: string,
  version: string,
  releaseIdFromQuery: number | null,
  contextProject: ProjectDto | null,
  silent = false,
  signal?: AbortSignal,
): Promise<ReleasePageData> {
  const project = await resolveActiveProject(projectName, contextProject, { silentLoading: silent })

  if (!project) return EMPTY_PAGE

  const context = await loadProjectContext(project, releaseIdFromQuery, signal)
  const release = context.releaseFromId ?? await findRelease(project.id, decodeURIComponent(version), context.channels)
  const [references, lifecycle] = await Promise.all([getPackageReferences(project.id, release ? { channelId: release.channelId } : undefined).catch(() => null), loadReleaseLifecycle(release, project, context.channels, context.lifecycles)])

  return { ...context, ...lifecycle, project, release, packageReferences: references?.packageReferences ?? [] }
}

export function useReleasePage(projectName: string | undefined, version: string | undefined, releaseIdFromQuery: number | null) {
  const { project: contextProject } = useProjectContext()
  const cacheKey = projectName && version ? `release-detail:${projectName}:${version}:${releaseIdFromQuery ?? 0}` : ''
  const cached = cacheKey ? peekViewCache<ReleasePageData>(cacheKey) : undefined
  const [loading, setLoading] = useState(() => !cached)
  const [data, setData] = useState<ReleasePageData>(() => cached ?? EMPTY_PAGE)

  useEffect(() => {
    if (!projectName || !version) return setLoading(false)

    const warm = cacheKey ? peekViewCache<ReleasePageData>(cacheKey) : undefined
    if (warm) {
      setData(warm)
      setLoading(false)
    } else {
      setLoading(true)
    }

    let cancelled = false
    const controller = new AbortController()

    loadReleasePage(projectName, version, releaseIdFromQuery, contextProject, Boolean(warm), controller.signal)
      .then((page) => {
        if (cancelled) return
        if (cacheKey && page.release) writeViewCache(cacheKey, page)
        setData(page)
      })
      .catch(() => { if (!warm && !cancelled) message.error('Failed to load release details.') })
      .finally(() => { if (!cancelled) setLoading(false) })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [projectName, releaseIdFromQuery, version, cacheKey, contextProject?.id])

  return { loading, data }
}

// ── Packages ─────────────────────────────────────────────────────────────────

export function useReleasePackages(release: ReleaseDto | null, references: PackageReferenceItem[]) {
  const versions = useMemo(() => buildSelectedPackageVersions(release?.selectedPackages), [release?.selectedPackages])
  const packages = useMemo(() => buildReleasePackages(references, versions), [references, versions])
  const noteRequests = useMemo(() => buildPackageNoteRequests(versions.directRequests, packages), [versions, packages])

  return { packages, noteRequests }
}

export function usePackageNotes(requests: PackageNoteRequest[], spaceId: number | undefined) {
  const [notesByKey, setNotesByKey] = useState<Map<string, ExternalFeedPackageNotesItem>>(new Map())
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false

    setNotesByKey(new Map())
    setLoading(requests.length > 0)

    if (requests.length === 0) return

    getExternalFeedPackageNotes({ spaceId, packages: requests })
      .then((response) => { if (!cancelled) setNotesByKey(indexPackageNotes(response.packages)) })
      .catch((error) => {
        if (cancelled) return
        console.error('Failed to load package notes', error)
        message.warning('Failed to load package notes.')
      })
      .finally(() => { if (!cancelled) setLoading(false) })

    return () => { cancelled = true }
  }, [requests, spaceId])

  return { notesByKey, loading }
}

// ── Variable snapshot ────────────────────────────────────────────────────────

type ScopeLabeler = (scope: VariableScopeDto) => string

function nameMap<T>(items: T[], id: (item: T) => number | string, name: (item: T) => string): Map<string, string> {
  return new Map(items.map((item) => [String(id(item)), name(item)]))
}

export function useScopeLabeler(data: ReleasePageData): ScopeLabeler {
  const { environments, machines, targetTags, channels, deploymentSteps, project } = data

  return useMemo(() => {
    const labelsByType = new Map<VariableScopeType, Map<string, string>>([
      [VariableScopeType.Environment, nameMap(environments, (item) => item.id, (item) => item.name)],
      [VariableScopeType.Machine, nameMap(machines, (item) => item.id, (item) => item.name)],
      [VariableScopeType.Role, new Map([...nameMap(targetTags, (item) => item.id, (item) => item.name), ...nameMap(targetTags, (item) => item.name.trim(), (item) => item.name)])],
      [VariableScopeType.Channel, nameMap(channels, (item) => item.id, (item) => item.name)],
      [VariableScopeType.Action, new Map(deploymentSteps.flatMap((step) => (step.actions ?? []).map((action) => [String(action.id), formatActionScopeLabel(step.stepOrder, step.name, action.name, action.id)] as const)))],
      [VariableScopeType.Process, new Map(project ? [[String(project.deploymentProcessId), `${project.name} deployment process`]] : [])],
    ])

    return (scope) => {
      const raw = (scope.scopeValue ?? '').trim()
      const labels = labelsByType.get(scope.scopeType)

      return raw && labels ? resolveScopeLabel(raw, labels) : raw
    }
  }, [environments, machines, targetTags, channels, deploymentSteps, project])
}

function scopeLabels(variable: VariableDto, labelScope: ScopeLabeler): string[] {
  return (variable.scopes ?? []).map(labelScope)
}

async function resolveSnapshotSources(variables: VariableDto[], links: SnapshotSourceLinks): Promise<Map<number, SnapshotSource>> {
  const setIds = positiveIds(variables.map((variable) => variable.variableSetId)).filter((id) => id !== links.projectVariableSetId)
  const sets = await Promise.all(setIds.map((id) => GetVariableSet(id).catch(() => null)))
  const sources = new Map(setIds.map((id, index) => [id, variableSetSource(id, sets[index]?.name, links)]))

  if (links.projectVariableSetId > 0) sources.set(links.projectVariableSetId, variableSetSource(links.projectVariableSetId, null, links))

  return sources
}

async function loadReleaseSnapshotRows(releaseId: number, links: SnapshotSourceLinks, labelScope: ScopeLabeler): Promise<SnapshotRow[] | null> {
  const response = await getReleaseVariableSnapshot(releaseId).catch(() => null)
  const variables = response?.variableSnapshot?.data?.variables ?? []

  if (variables.length === 0) return null

  const sources = await resolveSnapshotSources(variables, links)

  return variables.map((variable, index) => toSnapshotRow(variable.variableSetId, variable, index, sources.get(variable.variableSetId) ?? UNKNOWN_SNAPSHOT_SOURCE, scopeLabels(variable, labelScope)))
}

async function loadProjectVariableRows(project: ProjectDto, links: SnapshotSourceLinks, labelScope: ScopeLabeler): Promise<SnapshotRow[]> {
  const setIds = positiveIds([project.variableSetId, ...(project.includedLibraryVariableSetIds ?? [])])
  const sets = await Promise.all(setIds.map((id) => GetVariableSet(id).catch(() => null)))
  const found = sets.filter((set): set is NonNullable<typeof set> => set != null)

  return found.flatMap((set) => (set.variables ?? []).map((variable, index) => toSnapshotRow(set.id, variable, index, variableSetSource(set.id, set.name, links), scopeLabels(variable, labelScope))))
}

async function loadSnapshot(releaseId: number, project: ProjectDto, links: SnapshotSourceLinks, labelScope: ScopeLabeler): Promise<{ rows: SnapshotRow[]; notice: string }> {
  const releaseRows = await loadReleaseSnapshotRows(releaseId, links, labelScope)

  if (releaseRows) return { rows: sortSnapshotRows(releaseRows), notice: '' }

  const projectRows = sortSnapshotRows(await loadProjectVariableRows(project, links, labelScope))
  const notice = projectRows.length > 0 ? 'No stored snapshot was found for this release, so these are the project’s current variables.' : 'Neither this release nor the project has any variables yet.'

  return { rows: projectRows, notice }
}

function snapshotLinks(project: ProjectDto, basePath: string, spaceId: string | undefined): SnapshotSourceLinks {
  return { projectVariableSetId: project.variableSetId, projectName: project.name, projectVariablesHref: `${basePath}/variables`, libraryHref: (setId) => (spaceId ? `/${spaceId}/library/variables/${setId}` : undefined) }
}

export function useVariableSnapshot(data: ReleasePageData, basePath: string, spaceId: string | undefined) {
  const { project, release } = data
  const labelScope = useScopeLabeler(data)
  const [rows, setRows] = useState<SnapshotRow[]>([])
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)
  const [ready, setReady] = useState(false)
  const [stale, setStale] = useState(false)
  const [visible, setVisible] = useState(false)
  const [updating, setUpdating] = useState(false)

  const reload = useCallback(async () => {
    if (!project || !release) return

    setLoading(true)
    setNotice('')

    try {
      const snapshot = await loadSnapshot(release.id, project, snapshotLinks(project, basePath, spaceId), labelScope)
      setRows(snapshot.rows)
      setNotice(snapshot.notice)
    } catch {
      message.error('Failed to load variable snapshot.')
    } finally {
      setStale(false)
      setLoading(false)
    }
  }, [project, release, basePath, spaceId, labelScope])

  useEffect(() => {
    if (!project?.id || !release?.id) return

    setReady(false)
    reload().then(() => setReady(true))
  }, [project?.id, release?.id])

  useEffect(() => {
    if (visible && stale) reload()
  }, [visible, stale])

  async function updateVariables() {
    if (!release?.id || !project?.id) return

    setUpdating(true)

    try {
      await updateReleaseVariables({ releaseId: release.id })
      message.success('Variable snapshot updated.')
      setStale(true)
    } catch {
      message.error('Failed to update variable snapshot.')
    } finally {
      setUpdating(false)
    }
  }

  return { rows, notice, loading, ready, visible, toggleVisible: () => setVisible((value) => !value), updating, updateVariables }
}

export type VariableSnapshotState = ReturnType<typeof useVariableSnapshot>
