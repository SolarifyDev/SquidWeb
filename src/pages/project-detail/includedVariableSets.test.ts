import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ProjectDto } from 'pages/apis/project'
import { GetVariableSet, GetVariableSets, type VariableSetDto } from 'pages/apis/variableSet'
import { loadProjectVariableSets } from './includedVariableSets'

vi.mock('pages/apis/variableSet', async (importOriginal) => ({ ...(await importOriginal<typeof import('pages/apis/variableSet')>()), GetVariableSet: vi.fn(), GetVariableSets: vi.fn() }))

const project = (variableSetId: number, includedLibraryVariableSetIds: number[] | null) => ({ id: 1, spaceId: 1, variableSetId, includedLibraryVariableSetIds }) as unknown as ProjectDto
const set = (id: number, ownerId: number) => ({ id, ownerId }) as VariableSetDto

beforeEach(() => {
  vi.mocked(GetVariableSet).mockImplementation(async (id) => set(id, 0))
  vi.mocked(GetVariableSets).mockResolvedValue({ count: 2, variableSets: [set(21, 1), set(22, 2)] })
})

afterEach(() => { vi.resetAllMocks() })

it.each([
  ['its own set only', project(10, []), [10]],
  ['its own set when it never included any', project(10, null), [10]],
  ['included sets, named by owner', project(10, [2, 1]), [10, 22, 21]],
  ['included sets, named by their own id', project(10, [22]), [10, 22]],
  ['a set the library list does not have', project(10, [99]), [10, 99]],
  ['each set once', project(21, [1, 1, 2]), [21, 22]],
  ['included sets only', project(0, [1]), [21]],
])('reads %s', async (_, source, ids) => {
  expect((await loadProjectVariableSets(source)).map((item) => item.id)).toEqual(ids)
})

it('does not ask for the library when nothing is included', async () => {
  await loadProjectVariableSets(project(10, []))

  expect(GetVariableSets).not.toHaveBeenCalled()
})

it('leaves out a set that cannot be read', async () => {
  vi.mocked(GetVariableSet).mockImplementation(async (id) => { if (id === 21) throw new Error('403'); return set(id, 0) })

  expect((await loadProjectVariableSets(project(10, [1, 2]))).map((item) => item.id)).toEqual([10, 22])
})

it('does not wait for the library before it reads the project’s own set', () => {
  vi.mocked(GetVariableSets).mockReturnValue(new Promise(() => {}))
  void loadProjectVariableSets(project(10, [1]))

  expect(vi.mocked(GetVariableSet).mock.calls).toEqual([[10]])
})
