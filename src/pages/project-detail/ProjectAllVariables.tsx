import React, { useEffect, useMemo, useState } from 'react'
import { Input } from 'antd'
import { SearchOutlined } from '@ant-design/icons'
import { Link as RouterLink, useParams } from 'react-router-dom'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { getChannels, type ChannelDto } from 'pages/apis/channel'
import { getDeploymentSteps, type DeploymentStepDto } from 'pages/apis/deploymentProcess'
import { getEnvironments, type EnvironmentDto } from 'pages/apis/environment'
import { getMachines, type MachineDto } from 'pages/apis/machine'
import { type ProjectDto } from 'pages/apis/project'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import { ProjectPageHeader } from './ProjectPageHeader'
import {
  GetVariableSet,
  GetVariableSets,
  VariableScopeType,
  VariableSetOwnerType,
  type VariableDto,
  type VariableScopeDto,
  type VariableSetDto,
} from 'pages/apis/variableSet'

interface AllVariableRow {
  key: string
  name: string
  value: string
  isSensitive: boolean
  scopes: VariableScopeDto[]
  sourceLabel: string
  sourceHref?: string
  sortOrder: number
}

const parseIncludedIds = (includedRaw: number[] | undefined | null) =>
  Array.from(new Set((includedRaw ?? []).filter((id) => Number.isInteger(id) && id > 0)))

const getDisplayName = (set: VariableSetDto) => {
  const name = (set.name ?? set.Name ?? '').trim()
  return name || `Variable Set #${set.id}`
}

const normalizeText = (value: string | number | null | undefined) => String(value ?? '').trim().toLowerCase()

const toIdFromScope = (scopeValue: string): number | null => {
  const parsed = Number(scopeValue)
  return Number.isFinite(parsed) ? parsed : null
}

function formatActionScopeLabel(stepOrder: number, stepName: string, actionName: string, actionId: number): string {
  const normalizedStepName = (stepName ?? '').trim()
  const normalizedActionName = (actionName ?? '').trim()
  const safeStepOrder = Number.isFinite(stepOrder) && stepOrder > 0 ? stepOrder : 0
  const orderPrefix = safeStepOrder > 0 ? `${safeStepOrder}. ` : ''

  if (!normalizedActionName || normalizedActionName.toLowerCase() === normalizedStepName.toLowerCase()) {
    return `${orderPrefix}${normalizedStepName || `Action #${actionId}`}`.trim()
  }

  if (!normalizedStepName) return `${orderPrefix}${normalizedActionName}`.trim()
  return `${orderPrefix}${normalizedStepName} / ${normalizedActionName}`.trim()
}

const getScopes = (variable: VariableDto) => {
  const deduped = new Map<string, VariableScopeDto>()

  for (const scope of (variable.scopes ?? [])) {
    const scopeValue = (scope.scopeValue ?? '').trim()
    const dedupeKey = `${scope.scopeType}:${scopeValue}`
    if (deduped.has(dedupeKey)) continue
    deduped.set(dedupeKey, { ...scope, scopeValue })
  }

  return Array.from(deduped.values())
}

const sanitizeVariables = (
  variables: VariableDto[],
  variableSetName?: string,
  variableSetDescription?: string,
) => {
  const normalizedName = (variableSetName ?? '').trim()
  const normalizedDescription = (variableSetDescription ?? '').trim()

  return (variables ?? []).filter((item) => {
    const key = (item.name ?? '').trim().toLowerCase()
    const value = (item.value ?? '').trim()
    const hasScopes = (item.scopes ?? []).length > 0

    if (key === 'name' && normalizedName && value === normalizedName && !hasScopes) return false
    if (key === 'description' && normalizedDescription && value === normalizedDescription && !hasScopes) return false

    return true
  })
}

const ScopeChip: React.FC<{ label: string }> = ({ label }) => (
  <span className="inline-flex items-center gap-1 rounded-full border border-[var(--sq-border-subtle)] bg-[var(--sq-accent-soft)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--sq-accent-text)] max-w-full">
    <span className="break-all">{label}</span>
  </span>
)

const ProjectAllVariables: React.FC = () => {
  const { projectName, spaceId } = useParams<{ projectName: string; spaceId: string }>()
  const { project: contextProject } = useProjectContext()

  const [loading, setLoading] = useState(false)
  const [project, setProject] = useState<ProjectDto | null>(() => contextProject ?? null)
  const [channels, setChannels] = useState<ChannelDto[]>([])
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([])
  const [steps, setSteps] = useState<DeploymentStepDto[]>([])
  const [machines, setMachines] = useState<MachineDto[]>([])
  const [rows, setRows] = useState<AllVariableRow[]>([])
  const [searchText, setSearchText] = useState('')

  useEffect(() => {
    if (!projectName) return
    setLoading(true)

    ;(async () => {
      try {
        const foundProject = await resolveActiveProject(projectName, contextProject)
        setProject(foundProject)

        if (!foundProject) {
          setChannels([])
          setEnvironments([])
          setSteps([])
          setMachines([])
          setRows([])
          return
        }

        const [channelsRes, environmentsRes, stepsRes, machinesRes] = await Promise.all([
          getChannels({ projectId: foundProject.id, pageSize: 1000 }).catch(() => ({ channels: [] as ChannelDto[], count: 0 })),
          getEnvironments({ pageSize: 1000, spaceId: foundProject.spaceId }).catch(() => ({ environments: [] as EnvironmentDto[], count: 0 })),
          getDeploymentSteps({ processId: foundProject.deploymentProcessId, pageIndex: 1, pageSize: 2000 }).catch(() => ({ steps: [] as DeploymentStepDto[], count: 0 })),
          getMachines({ pageSize: 2000, spaceId: foundProject.spaceId }).catch(() => ({ machines: [] as MachineDto[], count: 0 })),
        ])

        const nextChannels = [...(channelsRes.channels ?? [])]
          .filter((channel) => channel.projectId === foundProject.id)
          .sort((a, b) => a.name.localeCompare(b.name))
        const nextEnvironments = [...(environmentsRes.environments ?? [])].sort((a, b) => a.sortOrder - b.sortOrder)
        const nextSteps = [...(stepsRes.steps ?? [])].sort((a, b) => a.stepOrder - b.stepOrder)
        const nextMachines = [...(machinesRes.machines ?? [])]
          .filter((machine) => !machine.isDisabled)
          .sort((a, b) => a.name.localeCompare(b.name))

        setChannels(nextChannels)
        setEnvironments(nextEnvironments)
        setSteps(nextSteps)
        setMachines(nextMachines)

        const includedIds = parseIncludedIds(foundProject.includedLibraryVariableSetIds)
        let resolvedIncludedSetIds: number[] = []

        if (includedIds.length > 0) {
          const librarySetsRes = await GetVariableSets({
            pageIndex: 1,
            pageSize: 1000,
            ownerType: VariableSetOwnerType.LibraryVariableSet,
            spaceId: foundProject.spaceId,
          }).catch(() => ({ variableSets: [] as VariableSetDto[], count: 0 }))

          const librarySets = librarySetsRes.variableSets ?? []
          const librarySetByOwnerId = new Map<number, VariableSetDto>(
            librarySets
              .filter((set) => Number.isInteger(set.ownerId) && set.ownerId > 0)
              .map((set) => [set.ownerId, set]),
          )
          const librarySetById = new Map<number, VariableSetDto>(librarySets.map((set) => [set.id, set]))

          resolvedIncludedSetIds = includedIds.map((includeId) => {
            const byOwnerId = librarySetByOwnerId.get(includeId)
            if (byOwnerId) return byOwnerId.id
            const byId = librarySetById.get(includeId)
            if (byId) return byId.id
            return includeId
          })
        }

        const variableSetIds = Array.from(
          new Set([foundProject.variableSetId, ...resolvedIncludedSetIds].filter((id): id is number => Number.isInteger(id) && id > 0)),
        )

        if (variableSetIds.length === 0) {
          setRows([])
          return
        }

        const details = await Promise.all(
          variableSetIds.map((id) => GetVariableSet(id).catch(() => null)),
        )

        const nextRows: AllVariableRow[] = []

        details.forEach((set) => {
          if (!set) return
          const isProjectVariables = set.id === foundProject.variableSetId
          const sourceLabel = isProjectVariables ? (foundProject.name || 'Project Variables') : getDisplayName(set)
          const sourceHref = isProjectVariables
            ? (spaceId ? `/${spaceId}/projects/${projectName}/variables` : undefined)
            : (spaceId ? `/${spaceId}/library/variables/${set.id}` : undefined)
          const visibleVariables = sanitizeVariables(
            set.variables ?? [],
            set.name ?? set.Name,
            set.description ?? set.Description,
          )

          visibleVariables.forEach((variable, index) => {
            nextRows.push({
              key: `${set.id}-${variable.id || index}-${variable.name}`,
              name: variable.name || '-',
              value: variable.value || '',
              isSensitive: Boolean(variable.isSensitive),
              scopes: getScopes(variable),
              sourceLabel,
              sourceHref,
              sortOrder: Number.isFinite(variable.sortOrder) ? variable.sortOrder : index,
            })
          })
        })

        nextRows.sort((a, b) => {
          const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
          if (byName !== 0) return byName

          const bySource = a.sourceLabel.localeCompare(b.sourceLabel, undefined, { sensitivity: 'base' })
          if (bySource !== 0) return bySource

          return a.sortOrder - b.sortOrder
        })

        setRows(nextRows)
      } finally {
        setLoading(false)
      }
    })()
  }, [projectName, spaceId])

  const environmentMap = useMemo(() => new Map(environments.map((item) => [item.id, item])), [environments])
  const channelMap = useMemo(() => new Map(channels.map((item) => [item.id, item])), [channels])
  const stepMap = useMemo(() => new Map(steps.map((item) => [item.id, item])), [steps])
  const machineMap = useMemo(() => new Map(machines.map((item) => [item.id, item])), [machines])
  const actionNameById = useMemo(
    () =>
      new Map(
        steps.flatMap((step) =>
          (step.actions ?? []).map((action) => [
            String(action.id),
            formatActionScopeLabel(step.stepOrder, step.name, action.name, action.id),
          ] as const),
        ),
      ),
    [steps],
  )
  const processNameById = useMemo(
    () => new Map(project ? [[String(project.deploymentProcessId), `${project.name} deployment process`]] : []),
    [project],
  )

  const resolveScopeLabel = (scope: VariableScopeDto) => {
    const rawValue = scope.scopeValue?.trim() || ''
    const parsedId = toIdFromScope(rawValue)

    if (scope.scopeType === VariableScopeType.Environment) {
      if (parsedId != null && environmentMap.has(parsedId)) return environmentMap.get(parsedId)?.name || rawValue
      const matched = environments.find(
        (env) => normalizeText(env.name) === normalizeText(rawValue) || normalizeText(env.slug) === normalizeText(rawValue),
      )
      return matched?.name || rawValue
    }

    if (scope.scopeType === VariableScopeType.Channel) {
      if (parsedId != null && channelMap.has(parsedId)) return channelMap.get(parsedId)?.name || rawValue
      const matched = channels.find(
        (channel) => normalizeText(channel.name) === normalizeText(rawValue) || normalizeText(channel.slug) === normalizeText(rawValue),
      )
      return matched?.name || rawValue
    }

    if (scope.scopeType === VariableScopeType.Action) {
      if (actionNameById.has(rawValue)) return actionNameById.get(rawValue) || rawValue
      if (parsedId != null && stepMap.has(parsedId)) {
        const step = stepMap.get(parsedId)
        return step ? `${step.stepOrder + 1}. ${step.name}` : rawValue
      }
      const matched = steps.find((step) => normalizeText(step.name) === normalizeText(rawValue))
      return matched ? `${matched.stepOrder + 1}. ${matched.name}` : rawValue
    }

    if (scope.scopeType === VariableScopeType.Machine) {
      if (parsedId != null && machineMap.has(parsedId)) return machineMap.get(parsedId)?.name || rawValue
      const matched = machines.find((machine) => normalizeText(machine.name) === normalizeText(rawValue))
      return matched?.name || rawValue
    }

    if (scope.scopeType === VariableScopeType.Role) return rawValue || '-'
    if (scope.scopeType === VariableScopeType.Process) return processNameById.get(rawValue) ?? (rawValue || '-')
    return rawValue || '-'
  }

  const filteredRows = useMemo(() => {
    const keyword = searchText.trim().toLowerCase()
    if (!keyword) return rows

    return rows.filter((row) =>
      row.name.toLowerCase().includes(keyword)
      || row.value.toLowerCase().includes(keyword)
      || row.sourceLabel.toLowerCase().includes(keyword)
      || row.scopes.some((scope) => {
        const resolved = resolveScopeLabel(scope).toLowerCase()
        const raw = (scope.scopeValue ?? '').toLowerCase()
        return resolved.includes(keyword) || raw.includes(keyword)
      }),
    )
  }, [
    actionNameById,
    channelMap,
    channels,
    environmentMap,
    environments,
    machineMap,
    machines,
    processNameById,
    rows,
    searchText,
    stepMap,
    steps,
  ])

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <ProjectPageHeader
        title="All Variables"
        description="Combined view of project variables and all included library variable sets."
      />

      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 px-6 py-3">
        <Input
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Filter by variable name, value, scope or source…"
          prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
          allowClear
          className="!w-[320px]"
        />
        <span className="ml-auto text-xs font-medium tabular-nums text-[var(--sq-text-tertiary)]">
          {filteredRows.length === rows.length
            ? `${rows.length} ${rows.length === 1 ? 'variable' : 'variables'}`
            : `${filteredRows.length} of ${rows.length} variables`}
        </span>
      </div>

      <div className="flex-1">
        <div className="grid grid-cols-[24%_38%_23%_15%] border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sq-text-tertiary)]">
          <div className="px-6 py-2.5">Name</div>
          <div className="px-4 py-2.5">Value</div>
          <div className="px-4 py-2.5">Scope</div>
          <div className="px-6 py-2.5">Source</div>
        </div>

        {loading && rows.length === 0 ? (
          <div className="px-6 py-5">
            <CalmLoadingPlaceholder rows={3} minHeight={164} label="Loading variables" variant="grid" />
          </div>
        ) : !project ? (
          <div className="sq-data-enter py-16 text-center text-sm text-[var(--sq-text-tertiary)]">Project not found.</div>
        ) : filteredRows.length === 0 ? (
          <div className="sq-data-enter py-16 text-center text-sm text-[var(--sq-text-tertiary)]">
            {rows.length === 0 ? 'No variables found.' : 'No variables match the current filter.'}
          </div>
        ) : (
          <div className="sq-data-enter">
            {filteredRows.map((row, rowIndex) => {
              const showName = rowIndex === 0 || filteredRows[rowIndex - 1].name !== row.name
              return (
                <div
                  key={row.key}
                  className="grid grid-cols-[24%_38%_23%_15%] border-b border-[var(--sq-border-hairline)] last:border-b-0 text-[13px] min-h-[48px] transition-colors hover:bg-[var(--sq-bg-hover)]"
                >
                  <div className="px-6 py-2.5 font-mono text-[var(--sq-text-primary)] break-words flex items-center">
                    <div className="w-full">
                      {showName ? (row.name || '-') : <div className="h-5" />}
                    </div>
                  </div>
                  <div className="px-4 py-2.5 font-mono text-[var(--sq-text-secondary)] break-words flex items-center">
                    <div className="w-full">{row.isSensitive ? '••••••••' : (row.value || '—')}</div>
                  </div>
                  <div className="px-4 py-2.5 text-[var(--sq-text-secondary)] break-words flex items-center">
                    <div className="w-full">
                      {row.scopes.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {row.scopes.map((scope, scopeIndex) => (
                            <ScopeChip key={`${row.key}-scope-${scope.scopeType}-${scope.scopeValue}-${scopeIndex}`} label={resolveScopeLabel(scope)} />
                          ))}
                        </div>
                      ) : (
                        <span className="text-[var(--sq-text-quaternary)]">—</span>
                      )}
                    </div>
                  </div>
                  <div className="px-6 py-2.5 text-[var(--sq-text-tertiary)] break-words flex items-center">
                    <div className="w-full">
                      {row.sourceHref ? (
                        <RouterLink className="text-[var(--sq-accent-text)] font-medium no-underline hover:underline" to={row.sourceHref} target="_self">
                          {row.sourceLabel}
                        </RouterLink>
                      ) : (
                        row.sourceLabel
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export default ProjectAllVariables
