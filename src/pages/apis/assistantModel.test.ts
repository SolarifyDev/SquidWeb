import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiV2, getPage } from 'utils/request'
import { getAssistantModelFormats, testAssistantModelConnection, TEST_TIMEOUT_MS } from './assistantModel'

vi.mock('utils/request', () => ({ apiV2: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, getPage: vi.fn() }))

describe('assistantModel api', () => {
  beforeEach(() => { vi.resetAllMocks() })

  it('waitsLongerThanTheFiveMinutesTheServerAllowsAConnectionTest', () => {
    expect(TEST_TIMEOUT_MS).toBeGreaterThan(5 * 60 * 1000)
  })

  it('sendsTheTestWithThatTimeoutAndTheAbortSignal', async () => {
    const signal = new AbortController().signal
    vi.mocked(apiV2.post).mockResolvedValue({ passed: true, checks: [] })

    await testAssistantModelConnection({ format: 'f', endpoint: 'e', model: 'm', options: { maxSteps: null } }, signal)

    expect(apiV2.post).toHaveBeenCalledWith('/v2/assistant-model-settings/connection-tests', { format: 'f', endpoint: 'e', model: 'm', options: { maxSteps: null } }, { timeout: TEST_TIMEOUT_MS, signal })
  })

  it('givesEveryFormatAnOptionsListEvenWhenTheServerSendsNone', async () => {
    vi.mocked(getPage).mockResolvedValue({ items: [{ kind: 'a', displayName: 'A' }, { kind: 'b', displayName: 'B', fields: [], options: [{ key: 'k' }] }], totalCount: 2 } as never)

    const formats = await getAssistantModelFormats()

    expect(formats.map((format) => [format.fields, format.options])).toEqual([[[], []], [[], [{ key: 'k' }]]])
  })
})
