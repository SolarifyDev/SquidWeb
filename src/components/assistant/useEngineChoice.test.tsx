import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssistantAvailability } from 'pages/apis/assistantConversation'
import * as api from 'pages/apis/assistantRunner'
import type { AssistantRunner } from 'pages/apis/assistantRunner'
import { setAuthSession } from 'utils/auth'
import type { AssistantEngine } from './assistantEngine'
import { readRememberedEngine } from './assistantEngine'
import { installMemoryStorage } from './testStorage'
import { BUILTIN_ONLY, useEngineChoice } from './useEngineChoice'

vi.mock('pages/apis/assistantRunner', () => ({ listAssistantRunners: vi.fn() }))
const list = vi.mocked(api.listAssistantRunners)

const MAC: AssistantEngine = { kind: 'local', runnerId: 'r1', harness: 'antigravity' }
const BOTH: AssistantAvailability = { available: true, builtin: true, localEngines: true, supportsLocal: true }
const NO_BUILTIN: AssistantAvailability = { available: true, builtin: false, localEngines: true, supportsLocal: true }
const runner = (over: Partial<AssistantRunner> = {}): AssistantRunner => ({
  id: 'r1', name: "Mars's MacBook", platform: 'darwin-arm64', online: true, lastSeenDate: null, createdDate: '2026-12-10T00:00:00Z',
  harnesses: [{ id: 'antigravity', displayName: 'Antigravity', ready: true, problem: null }], ...over,
})

let restore: () => void

describe('useEngineChoice', () => {
  beforeEach(() => {
    restore = installMemoryStorage()
    setAuthSession('t', { id: 7, userName: 'mars', displayName: 'Mars' })
    list.mockResolvedValue([runner()])
  })
  afterEach(() => { restore(); vi.resetAllMocks() })

  it('startsOnTheBuiltInAssistantWhenNothingWasChosen_AndNeverReadsComputersOnAnOlderServer', async () => {
    const { result } = renderHook(() => useEngineChoice(BUILTIN_ONLY, true))

    await act(async () => { await Promise.resolve() })
    expect(result.current.engine).toEqual({ kind: 'builtin' })
    expect(list).not.toHaveBeenCalled()
  })

  it('remembersTheChoiceForThisPersonInThisBrowser', async () => {
    const { result } = renderHook(() => useEngineChoice(BOTH, true))
    await waitFor(() => expect(result.current.computers.loaded).toBe(true))

    act(() => result.current.choose(MAC))

    expect(result.current.engine).toEqual(MAC)
    expect(readRememberedEngine(7)).toEqual(MAC)
    expect(readRememberedEngine(8)).toBeNull()
  })

  it('usesTheRememberedChoiceOnTheNextVisit', async () => {
    const first = renderHook(() => useEngineChoice(BOTH, true))
    await waitFor(() => expect(first.result.current.computers.loaded).toBe(true))
    act(() => first.result.current.choose(MAC))
    first.unmount()

    const second = renderHook(() => useEngineChoice(BOTH, true))
    await waitFor(() => expect(second.result.current.engine).toEqual(MAC))
  })

  it('waitsForTheComputersBeforeSendingWhenTheChoiceIsOneOfThem', async () => {
    window.localStorage.setItem('squid:assistant:engine:v1:7', JSON.stringify(MAC))
    const { result } = renderHook(() => useEngineChoice(BOTH, true))

    expect(result.current.pending).toBe(true)
    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(result.current.engine).toEqual(MAC)
  })

  it('fallsBackToBuiltInSilentlyWhenTheChosenComputerIsOff_AndKeepsTheChoiceForLater', async () => {
    window.localStorage.setItem('squid:assistant:engine:v1:7', JSON.stringify(MAC))
    list.mockResolvedValue([runner({ online: false })])
    const { result } = renderHook(() => useEngineChoice(BOTH, true))

    await waitFor(() => expect(result.current.pending).toBe(false))
    expect(result.current.engine).toEqual({ kind: 'builtin' })
    expect(readRememberedEngine(7)).toEqual(MAC)
  })

  it('defaultsToAComputerWhenBuiltInIsNotSetUp', async () => {
    const { result } = renderHook(() => useEngineChoice(NO_BUILTIN, true))

    await waitFor(() => expect(result.current.engine).toEqual(MAC))
  })

  it('hasNoEngineWhenBuiltInIsNotSetUpAndThereIsNoComputer', async () => {
    list.mockResolvedValue([])
    const { result } = renderHook(() => useEngineChoice(NO_BUILTIN, true))

    await waitFor(() => expect(result.current.computers.loaded).toBe(true))
    expect(result.current.engine).toBeNull()
  })

  it('usesAOneOffChoiceWithoutRememberingIt_UntilForgotten', async () => {
    window.localStorage.setItem('squid:assistant:engine:v1:7', JSON.stringify(MAC))
    const { result } = renderHook(() => useEngineChoice(BOTH, true))
    await waitFor(() => expect(result.current.engine).toEqual(MAC))

    act(() => result.current.useOnce({ kind: 'builtin' }))
    expect(result.current.engine).toEqual({ kind: 'builtin' })
    expect(readRememberedEngine(7)).toEqual(MAC)

    act(() => result.current.forgetOnce())
    expect(result.current.engine).toEqual(MAC)
  })

  it('readsNothingWhileThePanelIsClosed', async () => {
    renderHook(() => useEngineChoice(BOTH, false))

    await act(async () => { await Promise.resolve() })
    expect(list).not.toHaveBeenCalled()
  })

  it('readsNothingWhenAdministratorsSwitchedComputersOff_AndUsesBuiltIn', async () => {
    window.localStorage.setItem('squid:assistant:engine:v1:7', JSON.stringify(MAC))
    const { result } = renderHook(() => useEngineChoice({ ...BOTH, localEngines: false }, true))

    await act(async () => { await Promise.resolve() })
    expect(list).not.toHaveBeenCalled()
    expect(result.current.engine).toEqual({ kind: 'builtin' })
    expect(result.current.pending).toBe(false)
  })
})
