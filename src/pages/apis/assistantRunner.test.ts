import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runFailureActions, runFailureText } from 'components/assistant/assistantErrors'
import { apiV2, getPage } from 'utils/request'
import { createAssistantConversation, getAssistantAvailability } from './assistantConversation'
import { getAssistantEngineSettings, saveAssistantEngineSettings } from './assistantEngineSettings'
import { createAssistantRunnerPairing, deleteAssistantRunner, listAssistantRunners } from './assistantRunner'
import * as examples from './assistantRunnerExamples'

vi.mock('utils/request', () => ({ apiV2: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }, getPage: vi.fn() }))

describe('assistant computers api', () => {
  beforeEach(() => { vi.resetAllMocks() })

  it('makesAPairingCodeWithoutASpaceAndReturnsTheCodeAndItsEnd', async () => {
    vi.mocked(apiV2.post).mockResolvedValue(examples.PAIRING_CREATE)

    const pairing = await createAssistantRunnerPairing()

    expect(apiV2.post).toHaveBeenCalledWith('/v2/assistant-runners/pairings', {}, { skipSpaceIdInjection: true })
    expect(pairing).toEqual({ code: 'ABCD-1234', expiresAt: examples.PAIRING_CREATE.expiresAt })
  })

  it('listsOwnComputersFreshWithTheirToolsAndToleratesAComputerWithoutAToolList', async () => {
    vi.mocked(getPage).mockResolvedValue({ items: [...examples.RUNNERS_LIST_TWO.items, { ...examples.RUNNERS_LIST_TWO.items[0], id: 'x', harnesses: undefined as never }], totalCount: 3 })

    const runners = await listAssistantRunners()

    expect(getPage).toHaveBeenCalledWith('/v2/assistant-runners', { skip: 0, take: 100 }, {}, { noCache: true })
    expect(runners.map((runner) => runner.name)).toEqual(["Mars's MacBook", 'Office desktop', "Mars's MacBook"])
    expect(runners[0].harnesses[0]).toMatchObject({ id: 'antigravity', displayName: 'Antigravity', ready: true, problem: null })
    expect(runners[1].harnesses[0].problem).toBe('Not signed in for Squid yet')
    expect(runners[2].harnesses).toEqual([])
  })

  it('passesAToolsActionThroughAndToleratesItsAbsence', async () => {
    const tools = [{ id: 'a', displayName: 'A', ready: false, problem: null, action: 'check' }, { id: 'b', displayName: 'B', ready: true, problem: null }]
    vi.mocked(getPage).mockResolvedValue({ items: [{ ...examples.RUNNERS_LIST.items[0], harnesses: tools }], totalCount: 1 })

    const [runner] = await listAssistantRunners()

    expect(runner.harnesses[0].action).toBe('check')
    expect(runner.harnesses[1].action).toBeUndefined()
  })

  it('removesAComputerByItsId', async () => {
    vi.mocked(apiV2.delete).mockResolvedValue(undefined)

    await deleteAssistantRunner('r-1')

    expect(apiV2.delete).toHaveBeenCalledWith('/v2/assistant-runners/r-1')
  })

  it('readsAvailabilityOfAServerThatKnowsComputers', async () => {
    vi.mocked(apiV2.get).mockResolvedValueOnce(examples.AVAILABILITY).mockResolvedValueOnce(examples.AVAILABILITY_ONLY_LOCAL)

    expect(await getAssistantAvailability()).toEqual({ available: true, builtin: true, localEngines: true, supportsLocal: true })
    // The server's `available` means the built-in assistant; a computer alone still makes the assistant available here.
    expect(examples.AVAILABILITY_ONLY_LOCAL.available).toBe(false)
    expect(await getAssistantAvailability()).toEqual({ available: true, builtin: false, localEngines: true, supportsLocal: true })
    expect(apiV2.get).toHaveBeenCalledWith('/v2/assistant-conversations/availability', { noCache: true })
  })

  it('readsAnOlderServersAvailabilityAsTheBuiltInAssistantAndNothingMore', async () => {
    vi.mocked(apiV2.get).mockResolvedValue(examples.AVAILABILITY_OLD_SERVER)

    expect(await getAssistantAvailability()).toEqual({ available: true, builtin: true, localEngines: false, supportsLocal: false })
  })

  it('readsAnOlderServersNotAvailableAsNothing', async () => {
    vi.mocked(apiV2.get).mockResolvedValue({ available: false })

    expect(await getAssistantAvailability()).toEqual({ available: false, builtin: false, localEngines: false, supportsLocal: false })
  })

  it('startsAConversationOnAComputerByNamingItAndLeavesTheEngineOutForTheBuiltInOne', async () => {
    vi.mocked(apiV2.post).mockResolvedValue(examples.CONVERSATION_CREATE_LOCAL)
    const engine = { kind: 'local' as const, runnerId: examples.CONVERSATION_CREATE_LOCAL.engine.runnerId, harness: 'antigravity' }

    const created = await createAssistantConversation(1, engine)
    await createAssistantConversation(1)

    expect(apiV2.post).toHaveBeenNthCalledWith(1, '/v2/assistant-conversations', { spaceId: 1, engine })
    expect(apiV2.post).toHaveBeenNthCalledWith(2, '/v2/assistant-conversations', { spaceId: 1 })
    expect(created.engine).toMatchObject({ kind: 'local', runnerName: "Mars's MacBook", harnessName: 'Antigravity', online: true })
  })

  it('readsAndSavesTheAdministratorsSwitchOnItsOwn', async () => {
    vi.mocked(apiV2.get).mockResolvedValue(examples.ENGINE_SETTINGS)
    vi.mocked(apiV2.put).mockResolvedValue({ allowLocalEngines: false })

    expect(await getAssistantEngineSettings()).toEqual({ allowLocalEngines: true })
    expect(await saveAssistantEngineSettings(false)).toEqual({ allowLocalEngines: false })

    expect(apiV2.get).toHaveBeenCalledWith('/v2/assistant-engine-settings', { noCache: true })
    expect(apiV2.put).toHaveBeenCalledWith('/v2/assistant-engine-settings', { allowLocalEngines: false })
  })

  it('tellsTheRunnerOfflineFailureFromTheExampleRunInWordsWithNextSteps', () => {
    const run = examples.RUN_FAILED_RUNNER_OFFLINE

    expect(runFailureText(run.errorKind)).toMatch(/did not pick this up in time/)
    expect(runFailureActions(run.errorKind)).toEqual(['retry', 'myComputer', 'builtin'])
  })
})
