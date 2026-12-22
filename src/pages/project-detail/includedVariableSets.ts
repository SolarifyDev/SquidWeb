import type { ProjectDto } from 'pages/apis/project'
import { GetVariableSet, GetVariableSets, VariableSetOwnerType, type VariableSetDto } from 'pages/apis/variableSet'

const isId = (id: number) => Number.isInteger(id) && id > 0

/** The ids of the library sets a project includes. It names a set by its owner, or by its own id in older data. */
async function includedSetIds(project: ProjectDto): Promise<number[]> {
  const includedIds = (project.includedLibraryVariableSetIds ?? []).filter(isId)

  if (includedIds.length === 0) return []

  const library = await GetVariableSets({ pageIndex: 1, pageSize: 1000, ownerType: VariableSetOwnerType.LibraryVariableSet, spaceId: project.spaceId }).catch(() => null)
  const sets = library?.variableSets ?? []

  return includedIds.map((id) => (sets.find((set) => set.ownerId === id) ?? sets.find((set) => set.id === id))?.id ?? id)
}

async function readSets(ids: number[]): Promise<VariableSetDto[]> {
  const sets = await Promise.all(ids.map((id) => GetVariableSet(id).catch(() => null)))

  return sets.filter((set): set is VariableSetDto => set != null)
}

/** Every variable set a project uses: its own, then the library sets it includes. One that cannot be read is left out. */
export async function loadProjectVariableSets(project: ProjectDto): Promise<VariableSetDto[]> {
  const ownId = project.variableSetId
  const own = isId(ownId) ? readSets([ownId]) : []
  const included = includedSetIds(project).then((ids) => readSets([...new Set(ids)].filter((id) => id !== ownId)))

  return (await Promise.all([own, included])).flat()
}
