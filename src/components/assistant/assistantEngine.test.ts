import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installMemoryStorage } from './testStorage'
import type { AssistantRunner } from 'pages/apis/assistantRunner'
import {
  conversationEngine,
  conversationEngineLabel,
  engineRequest,
  formatEngineLabel,
  isEngineUsable,
  localEngineOptions,
  readRememberedEngine,
  resolveEngine,
  sameEngine,
  writeRememberedEngine,
  type AssistantEngine,
} from './assistantEngine'

const NOW = Date.parse('2026-12-16T12:00:00Z')
const runner = (over: Partial<AssistantRunner> = {}): AssistantRunner => ({
  id: 'r1',
  name: "Mars's MacBook",
  platform: 'darwin-arm64',
  online: true,
  lastSeenDate: '2026-12-16T11:59:30Z',
  createdDate: '2026-12-10T00:00:00Z',
  harnesses: [{ id: 'antigravity', displayName: 'Antigravity', ready: true, problem: null }],
  ...over,
})
const MAC: AssistantEngine = { kind: 'local', runnerId: 'r1', harness: 'antigravity' }
const BUILTIN: AssistantEngine = { kind: 'builtin' }

describe('localEngineOptions', () => {
  it('listsEachToolOfEachComputerAsToolDotComputer', () => {
    const [option] = localEngineOptions([runner()], NOW)

    expect(option).toMatchObject({ label: "Antigravity · Mars's MacBook", usable: true, reason: null, engine: MAC })
  })

  it('explainsAnOfflineComputerBeforeAnythingElse', () => {
    const [option] = localEngineOptions([runner({ online: false, lastSeenDate: '2026-12-16T10:00:00Z', harnesses: [{ id: 'antigravity', displayName: 'Antigravity', ready: false, problem: 'not signed in' }] })], NOW)

    expect(option.usable).toBe(false)
    expect(option.reason).toBe('Offline · last seen 2 hours ago')
  })

  it('explainsAToolThatIsNotSignedIn', () => {
    const [option] = localEngineOptions([runner({ harnesses: [{ id: 'antigravity', displayName: 'Antigravity', ready: false, problem: 'Not signed in for Squid yet' }] })], NOW)

    expect(option).toMatchObject({ usable: false, reason: 'Not signed in for Squid yet' })
  })

  it('keepsAComputerWithNoToolVisibleButUnusable', () => {
    const [option] = localEngineOptions([runner({ harnesses: [] })], NOW)

    expect(option).toMatchObject({ engine: null, usable: false, reason: 'No AI tool found on this computer' })
  })
})

describe('resolveEngine', () => {
  const online = localEngineOptions([runner()], NOW)
  const offline = localEngineOptions([runner({ online: false })], NOW)
  const both = { builtin: true, localEngines: true }

  it.each([
    ['theChoiceWhenItCanBeUsed', MAC, both, online, MAC],
    ['theBuiltInOneWhenTheChoiceCannot_Silently', MAC, both, offline, BUILTIN],
    ['theBuiltInOneWhenNothingWasChosen', null, both, online, BUILTIN],
    ['aComputerWhenBuiltInIsNotSetUpAndOneWorks', null, { builtin: false, localEngines: true }, online, MAC],
    ['aComputerWhenTheChoiceWasBuiltInButItIsNotSetUp', BUILTIN, { builtin: false, localEngines: true }, online, MAC],
    ['nothingWhenBuiltInIsNotSetUpAndNoComputerWorks', MAC, { builtin: false, localEngines: true }, offline, null],
    ['nothingWhenBuiltInIsNotSetUpAndNoComputerExists', null, { builtin: false, localEngines: true }, [], null],
    ['theBuiltInOneWhenAdministratorsSwitchedComputersOff', MAC, { builtin: true, localEngines: false }, online, BUILTIN],
    ['nothingWhenBothAreOff', MAC, { builtin: false, localEngines: false }, online, null],
  ])('picks_%s', (_name, preferred, availability, options, expected) => {
    expect(resolveEngine(preferred as AssistantEngine | null, availability, options)).toEqual(expected)
  })

  it('doesNotCallAnUnknownToolUsable', () => {
    expect(isEngineUsable({ kind: 'local', runnerId: 'r1', harness: 'other' }, both, online)).toBe(false)
  })
})

describe('engines as words and wire', () => {
  it('sendsOnlyAComputerToTheServer', () => {
    expect(engineRequest(MAC)).toEqual({ kind: 'local', runnerId: 'r1', harness: 'antigravity' })
    expect(engineRequest(BUILTIN)).toBeUndefined()
    expect(engineRequest(null)).toBeUndefined()
  })

  it('readsAConversationsEngine_AndTakesAMissingOneForBuiltIn', () => {
    expect(conversationEngine({ kind: 'local', runnerId: 'r1', harness: 'antigravity' })).toEqual(MAC)
    expect(conversationEngine({ kind: 'builtin' })).toEqual(BUILTIN)
    expect(conversationEngine(undefined)).toEqual(BUILTIN)
  })

  it('labelsEngines', () => {
    expect(conversationEngineLabel({ kind: 'local', runnerName: "Mars's MacBook", harnessName: 'Antigravity' })).toBe("Antigravity · Mars's MacBook")
    expect(conversationEngineLabel({ kind: 'builtin' }, 'metis')).toBe('Built-in · metis')
    expect(conversationEngineLabel(undefined)).toBe('Built-in')
    expect(formatEngineLabel(null)).toBe('Connect your computer')
    expect(formatEngineLabel(BUILTIN, 'metis')).toBe('Built-in · metis')
    expect(formatEngineLabel(MAC, null, localEngineOptions([runner()], NOW))).toBe("Antigravity · Mars's MacBook")
  })

  it('comparesEngines', () => {
    expect(sameEngine(MAC, { ...MAC })).toBe(true)
    expect(sameEngine(MAC, BUILTIN)).toBe(false)
    expect(sameEngine(BUILTIN, BUILTIN)).toBe(true)
    expect(sameEngine(null, null)).toBe(true)
    expect(sameEngine(MAC, null)).toBe(false)
  })
})

describe('remembered engine', () => {
  let restore: () => void

  beforeEach(() => { restore = installMemoryStorage() })
  afterEach(() => restore())

  it('isRememberedPerPerson', () => {
    writeRememberedEngine(1, MAC)
    writeRememberedEngine(2, BUILTIN)

    expect(readRememberedEngine(1)).toEqual(MAC)
    expect(readRememberedEngine(2)).toEqual(BUILTIN)
    expect(readRememberedEngine(3)).toBeNull()
    expect(readRememberedEngine(null)).toBeNull()
  })

  it.each(['not json', '{"kind":"local"}', '{"kind":"alien"}', '42', 'null'])('ignoresWhatIsNotAnEngine_%s', (stored) => {
    window.localStorage.setItem('squid:assistant:engine:v1:1', stored)

    expect(readRememberedEngine(1)).toBeNull()
  })
})
