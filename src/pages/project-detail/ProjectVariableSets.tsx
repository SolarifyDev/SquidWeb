import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Checkbox, Dropdown, Input, Modal, Spin, message } from 'antd'
import { DownOutlined, MoreOutlined, SearchOutlined } from '@ant-design/icons'
import { Link as RouterLink, useParams } from 'react-router-dom'
import { updateProject, type ProjectDto } from 'pages/apis/project'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import { ProjectPageHeader } from './ProjectPageHeader'
import {
  formatVariableSetRouteId,
  GetVariableSet,
  GetVariableSets,
  VariableSetDto,
  VariableSetOwnerType,
  VariableDto,
} from 'pages/apis/variableSet'

interface VariableSetSection {
  includeId: number
  id: number
  name: string
  variables: VariableDto[]
}

const getDisplayName = (set: VariableSetDto) => {
  const name = (set.name ?? set.Name ?? '').trim()
  return name || `Variable Set #${set.id}`
}

const getDescription = (set: VariableSetDto) => (set.description ?? set.Description ?? '').trim()

const parseIncludedIds = (includedRaw: number[] | undefined | null) =>
  Array.from(new Set((includedRaw ?? []).filter((id) => Number.isInteger(id) && id > 0)))

const getIncludeId = (set: VariableSetDto) =>
  Number.isInteger(set.ownerId) && set.ownerId > 0 ? set.ownerId : set.id

const getScopeValues = (variable: VariableDto) =>
  Array.from(
    new Set(
      variable.scopes
        .map((s) => s.scopeValue?.trim())
        .filter((value): value is string => !!value),
    ),
  )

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

    // Only hide metadata rows that mirror VariableSet top-level Name/Description.
    if (key === 'name' && normalizedName && value === normalizedName && !hasScopes) {
      return false
    }

    if (key === 'description' && normalizedDescription && value === normalizedDescription && !hasScopes) {
      return false
    }

    return true
  })
}

const ProjectVariableSets: React.FC = () => {
  const { projectName, spaceId } = useParams<{ projectName: string; spaceId: string }>()
  const { project: contextProject } = useProjectContext()

  const [loading, setLoading] = useState(false)
  const [project, setProject] = useState<ProjectDto | null>(() => contextProject ?? null)
  const [sections, setSections] = useState<VariableSetSection[]>([])
  const [expandedBySetId, setExpandedBySetId] = useState<Record<number, boolean>>({})
  const [searchText, setSearchText] = useState('')
  const [includeModalOpen, setIncludeModalOpen] = useState(false)
  const [includeFilterText, setIncludeFilterText] = useState('')
  const [libraryVariableSets, setLibraryVariableSets] = useState<VariableSetDto[]>([])
  const [selectedIncludeIds, setSelectedIncludeIds] = useState<number[]>([])
  const [loadingIncludeSets, setLoadingIncludeSets] = useState(false)
  const [savingIncludes, setSavingIncludes] = useState(false)
  const [savingRemoveSetId, setSavingRemoveSetId] = useState<number | null>(null)

  const loadProjectVariableSets = useCallback(async () => {
    if (!projectName) return
    setLoading(true)

    try {
      const foundProject = await resolveActiveProject(projectName, contextProject)
      setProject(foundProject)

      if (!foundProject) {
        setSections([])
        setExpandedBySetId({})
        return
      }

      const includedIds = parseIncludedIds(foundProject.includedLibraryVariableSetIds)
      if (includedIds.length === 0) {
        setSections([])
        setExpandedBySetId({})
        return
      }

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

      const resolvedSetLinks = includedIds.map((includeId) => {
        const byOwnerId = librarySetByOwnerId.get(includeId)
        if (byOwnerId) return { includeId, setId: byOwnerId.id }
        const byId = librarySetById.get(includeId)
        if (byId) return { includeId, setId: byId.id }
        return { includeId, setId: includeId }
      })

      const detailResults = await Promise.all(
        resolvedSetLinks.map(async ({ includeId, setId }) => {
          try {
            const detail = await GetVariableSet(setId)
            return { includeId, detail }
          } catch {
            return null
          }
        }),
      )

      const nextSections = detailResults
        .filter((result): result is { includeId: number; detail: VariableSetDto } => !!result?.detail)
        .map((result) => ({
          includeId: result.includeId,
          id: result.detail.id,
          name: getDisplayName(result.detail),
          variables: sanitizeVariables(
            result.detail.variables ?? [],
            result.detail.name ?? result.detail.Name,
            result.detail.description ?? result.detail.Description,
          ),
        }))

      setSections(nextSections)
      setExpandedBySetId(
        Object.fromEntries(nextSections.map((section) => [section.id, false])),
      )
    } finally {
      setLoading(false)
    }
  }, [projectName])

  useEffect(() => {
    void loadProjectVariableSets()
  }, [loadProjectVariableSets])

  const filteredSections = useMemo(() => {
    const keyword = searchText.trim().toLowerCase()
    if (!keyword) return sections
    return sections
      .map((section) => ({
        ...section,
        variables: section.variables.filter((v) =>
          (v.name ?? '').toLowerCase().includes(keyword),
        ),
      }))
      .filter((section) => section.variables.length > 0)
  }, [sections, searchText])

  const filteredLibrarySets = useMemo(() => {
    const keyword = includeFilterText.trim().toLowerCase()
    if (!keyword) return libraryVariableSets
    return libraryVariableSets.filter((set) => {
      const name = getDisplayName(set).toLowerCase()
      const description = getDescription(set).toLowerCase()
      return name.includes(keyword) || description.includes(keyword)
    })
  }, [includeFilterText, libraryVariableSets])

  const selectedIncludeSet = useMemo(() => new Set(selectedIncludeIds), [selectedIncludeIds])

  const handleOpenIncludeModal = async () => {
    if (!project) return
    setIncludeModalOpen(true)
    setIncludeFilterText('')
    setLoadingIncludeSets(true)

    try {
      const librarySetsRes = await GetVariableSets({
        pageIndex: 1,
        pageSize: 1000,
        ownerType: VariableSetOwnerType.LibraryVariableSet,
        spaceId: project.spaceId,
      })
      const allSets = librarySetsRes.variableSets ?? []
      setLibraryVariableSets(allSets)

      const includedIds = parseIncludedIds(project.includedLibraryVariableSetIds)
      setSelectedIncludeIds(includedIds)
    } catch (error) {
      console.error('Failed to load library variable sets', error)
      message.error('Failed to load variable sets')
    } finally {
      setLoadingIncludeSets(false)
    }
  }

  const handleToggleIncludeSet = (checked: boolean, includeId: number) => {
    setSelectedIncludeIds((prev) => {
      if (checked) {
        if (prev.includes(includeId)) return prev
        return [...prev, includeId]
      }
      return prev.filter((id) => id !== includeId)
    })
  }

  const handleSaveIncludedVariableSets = async () => {
    if (!project) return
    setSavingIncludes(true)
    try {
      const nextIncludedIds = Array.from(new Set(selectedIncludeIds)).filter((id) => id > 0)
      await updateProject({
        id: project.id,
        project: {
          ...project,
          includedLibraryVariableSetIds: nextIncludedIds,
          lastModified: new Date().toISOString(),
        },
      })
      setIncludeModalOpen(false)
      message.success('Included variable sets updated')
      await loadProjectVariableSets()
    } catch (error) {
      console.error('Failed to update project variable sets', error)
      message.error('Failed to update included variable sets')
    } finally {
      setSavingIncludes(false)
    }
  }

  const handleRemoveIncludedVariableSet = async (section: VariableSetSection) => {
    if (!project) return
    setSavingRemoveSetId(section.id)
    try {
      const includedIds = parseIncludedIds(project.includedLibraryVariableSetIds)
      const nextIncludedIds = includedIds.filter((id) => id !== section.includeId && id !== section.id)
      await updateProject({
        id: project.id,
        project: {
          ...project,
          includedLibraryVariableSetIds: nextIncludedIds,
          lastModified: new Date().toISOString(),
        },
      })
      message.success(`Removed "${section.name}"`)
      await loadProjectVariableSets()
    } catch (error) {
      console.error('Failed to remove included variable set', error)
      message.error('Failed to remove variable set from project include list')
    } finally {
      setSavingRemoveSetId(null)
    }
  }

  const allExpanded =
    filteredSections.length > 0 &&
    filteredSections.every((section) => expandedBySetId[section.id])

  const toggleAll = () => {
    const next = !allExpanded
    setExpandedBySetId((prev) => {
      const updated = { ...prev }
      for (const section of filteredSections) {
        updated[section.id] = next
      }
      return updated
    })
  }

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <ProjectPageHeader
        title="Variable Sets"
        description="Reusable library variable sets included in this project's deployments."
        badge={
          !loading && sections.length > 0 ? (
            <span className="rounded-full bg-[var(--sq-bg-subtle)] px-2.5 py-0.5 text-[12px] font-medium tabular-nums text-[var(--sq-text-secondary)]">
              {sections.length}
            </span>
          ) : null
        }
        actions={
          <>
            {filteredSections.length > 0 ? (
              <button
                type="button"
                className="sq-btn sq-btn-quiet sq-btn-sm"
                onClick={toggleAll}
              >
                {allExpanded ? 'Collapse all' : 'Expand all'}
              </button>
            ) : null}
            <button
              type="button"
              className="sq-btn sq-btn-primary"
              onClick={() => void handleOpenIncludeModal()}
              disabled={!project}
            >
              Include Variable Sets
            </button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 px-6 py-3">
        <Input
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Filter by variable name…"
          prefix={<SearchOutlined className="text-[var(--sq-text-quaternary)]" />}
          allowClear
          className="!w-72"
        />
      </div>

      <div className="flex-1">
        <div className="grid grid-cols-[24%_38%_23%_15%] border-b border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)]/40 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--sq-text-tertiary)]">
          <div className="px-6 py-2.5">Name</div>
          <div className="px-4 py-2.5">Value</div>
          <div className="px-4 py-2.5">Scope</div>
          <div className="px-6 py-2.5">Source</div>
        </div>

        {loading && sections.length === 0 ? (
          <div className="px-6 py-5">
            <CalmLoadingPlaceholder rows={3} minHeight={164} label="Loading variable sets" variant="grid" />
          </div>
        ) : !project ? (
          <div className="sq-data-enter py-16 text-center text-sm text-[var(--sq-text-tertiary)]">Project not found.</div>
        ) : filteredSections.length === 0 ? (
          <div className="sq-data-enter px-6 py-16 text-center">
            <div className="text-[14.5px] font-semibold text-[var(--sq-text-primary)]">
              {sections.length === 0 ? 'No included variable sets' : 'No matching variables'}
            </div>
            <div className="mt-1 text-[13px] text-[var(--sq-text-tertiary)]">
              {sections.length === 0
                ? 'Include shared library variable sets to reuse configuration across projects.'
                : 'Try clearing the filter to view all variables in included sets.'}
            </div>
            {sections.length === 0 ? (
              <button
                type="button"
                className="sq-btn sq-btn-secondary mt-4"
                onClick={() => void handleOpenIncludeModal()}
              >
                Include Variable Sets
              </button>
            ) : null}
          </div>
        ) : (
          <div className="sq-data-enter">
              {filteredSections.map((section) => {
                const expanded = !!expandedBySetId[section.id]
                const actionItems = [
                  {
                    key: 'edit',
                    label: (
                      <RouterLink to={spaceId ? `/${spaceId}/library/variables/${formatVariableSetRouteId(section.id)}` : '/'} target="_self">
                        Edit Variable Set
                      </RouterLink>
                    ),
                  },
                  { key: 'remove', label: 'Remove', danger: true },
                ]
                return (
                  <div key={section.id} className="border-b border-[var(--sq-border-hairline)] last:border-b-0">
                    <div
                      className="flex items-center justify-between bg-[var(--sq-bg-subtle)]/55 px-6 py-2.5 cursor-pointer hover:bg-[var(--sq-bg-hover)] transition-colors"
                      onClick={() =>
                        setExpandedBySetId((prev) => ({
                          ...prev,
                          [section.id]: !expanded,
                        }))
                      }
                    >
                      <h3 className="m-0 text-sm font-semibold text-[var(--sq-text-primary)]">{section.name}</h3>
                      <div className="flex items-center gap-1">
                        <Dropdown
                          trigger={['click']}
                          menu={{
                            items: actionItems,
                            onClick: ({ key, domEvent }) => {
                              domEvent.stopPropagation()
                              if (key === 'remove') {
                                void handleRemoveIncludedVariableSet(section)
                              }
                            },
                          }}
                        >
                          <Button
                            type="text"
                            size="small"
                            icon={<MoreOutlined />}
                            loading={savingRemoveSetId === section.id}
                            aria-label="Show Overflow Menu"
                            onClick={(e) => e.stopPropagation()}
                          />
                        </Dropdown>
                        <Button
                          type="text"
                          size="small"
                          icon={<DownOutlined className={expanded ? '' : '-rotate-90'} />}
                          onClick={(e) => {
                            e.stopPropagation()
                            setExpandedBySetId((prev) => ({
                              ...prev,
                              [section.id]: !expanded,
                            }))
                          }}
                          aria-label={expanded ? 'Collapse' : 'Expand'}
                        />
                      </div>
                    </div>

                    {expanded ? (
                      <div>
                        {section.variables.length === 0 ? (
                          <div className="px-6 py-6 text-sm text-[var(--sq-text-tertiary)]">No variables in this set.</div>
                        ) : (() => {
                          const orderedVariables = [...section.variables].sort((a, b) => {
                            const aName = (a.name ?? '').trim().toLowerCase()
                            const bName = (b.name ?? '').trim().toLowerCase()
                            const byName = aName.localeCompare(bName)
                            if (byName !== 0) return byName

                            const bySortOrder = (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
                            if (bySortOrder !== 0) return bySortOrder

                            return (a.id ?? 0) - (b.id ?? 0)
                          })

                          return orderedVariables.map((variable, variableIndex) => {
                            const currentName = variable.name || '-'
                            const previousName = variableIndex > 0
                              ? (orderedVariables[variableIndex - 1].name || '-')
                              : null
                            const showName = variableIndex === 0 || previousName !== currentName
                            const scopeValues = getScopeValues(variable)

                            return (
                              <div
                                key={variable.id}
                                className="grid grid-cols-[24%_38%_23%_15%] border-t border-[var(--sq-border-hairline)] text-[13px] min-h-[48px] hover:bg-[var(--sq-bg-hover)] transition-colors"
                              >
                                <div className="px-6 py-2.5 font-mono text-[var(--sq-text-primary)] break-words flex items-center">
                                  <div className="w-full">
                                    {showName ? currentName : <div className="h-5" />}
                                  </div>
                                </div>
                                <div className="px-4 py-2.5 font-mono text-[var(--sq-text-secondary)] break-words flex items-center">
                                  <div className="w-full">
                                    {variable.isSensitive ? '••••••••' : (variable.value || '—')}
                                  </div>
                                </div>
                                <div className="px-4 py-2.5 text-[var(--sq-text-secondary)] break-words flex items-center">
                                  <div className="w-full">
                                    {scopeValues.length > 0 ? (
                                      <div className="flex flex-wrap gap-1">
                                        {scopeValues.map((scope, scopeIndex) => (
                                          <span
                                            key={`${section.id}-${variable.id}-scope-${scopeIndex}`}
                                            className="sq-var-chip"
                                          >
                                            <span className="truncate">{scope}</span>
                                          </span>
                                        ))}
                                      </div>
                                    ) : (
                                      <span className="text-[var(--sq-text-quaternary)]">—</span>
                                    )}
                                  </div>
                                </div>
                                <div className="px-6 py-2.5 text-[var(--sq-text-tertiary)] break-words flex items-center">
                                  {spaceId ? (
                                    <RouterLink className="text-[var(--sq-accent-text)] font-medium no-underline hover:underline" to={`/${spaceId}/library/variables/${formatVariableSetRouteId(section.id)}`} target="_self">
                                      {section.name}
                                    </RouterLink>
                                  ) : (
                                    section.name
                                  )}
                                </div>
                              </div>
                            )
                          })
                        })()}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
      </div>

      <Modal
        title="Select Variable Sets"
        open={includeModalOpen}
        width={760}
        onCancel={() => {
          if (savingIncludes) return
          setIncludeModalOpen(false)
        }}
        okText="Save"
        cancelText="Cancel"
        confirmLoading={savingIncludes}
        onOk={() => void handleSaveIncludedVariableSets()}
      >
        <div className="mb-3 text-sm text-slate-500">
          Manage your{' '}
          <RouterLink className="text-squid-blue hover:underline" to={spaceId ? `/${spaceId}/library/variables` : '/'} target="_self">
            variable sets
          </RouterLink>
          .
        </div>

        <div className="mb-4">
          <Input
            value={includeFilterText}
            onChange={(e) => setIncludeFilterText(e.target.value)}
            placeholder="Filter by name or description"
            prefix={<SearchOutlined className="text-slate-400" />}
            allowClear
          />
        </div>

        <Spin spinning={loadingIncludeSets}>
          <div className="max-h-[420px] overflow-y-auto border border-slate-200 rounded-lg">
            {filteredLibrarySets.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-400">
                {libraryVariableSets.length === 0 ? 'No variable sets found.' : 'No variable sets match the current filter.'}
              </div>
            ) : (
              filteredLibrarySets.map((set) => {
                const includeId = getIncludeId(set)
                const description = getDescription(set)
                return (
                  <label
                    key={`include-set-${includeId}-${set.id}`}
                    className="flex items-start gap-3 px-4 py-3 border-b border-slate-100 last:border-b-0 cursor-pointer hover:bg-slate-50"
                  >
                    <Checkbox
                      checked={selectedIncludeSet.has(includeId)}
                      onChange={(e) => handleToggleIncludeSet(e.target.checked, includeId)}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-800 break-words">{getDisplayName(set)}</div>
                      {description && (
                        <div className="mt-1 text-xs text-slate-500 break-words">{description}</div>
                      )}
                    </div>
                  </label>
                )
              })
            )}
          </div>
        </Spin>
      </Modal>
    </div>
  )
}

export default ProjectVariableSets
