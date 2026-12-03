import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiV2 } from 'utils/request'
import { getServerConfiguration } from './serverConfiguration'

vi.mock('utils/request', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/request')>()
  return { ...actual, apiV2: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }
})

describe('serverConfiguration api', () => {
  afterEach(() => {
    vi.mocked(apiV2.get).mockReset()
  })

  it('reads the canonical server settings route', async () => {
    vi.mocked(apiV2.get).mockResolvedValue({ serverUrl: 'https://squid.example', commsUrl: 'https://squid.example:10943', serverThumbprint: 'ABC', pollingEnabled: true, pollingPort: 10943 })

    const configuration = await getServerConfiguration()

    expect(apiV2.get).toHaveBeenCalledWith('/v2/server-settings')
    expect(configuration).toEqual({ serverUrl: 'https://squid.example', commsUrl: 'https://squid.example:10943', serverThumbprint: 'ABC', pollingEnabled: true, pollingPort: 10943 })
  })

  it('answers empty settings when the server returns no data', async () => {
    vi.mocked(apiV2.get).mockResolvedValue(null)

    const configuration = await getServerConfiguration()

    expect(configuration).toEqual({ serverUrl: '', commsUrl: '', serverThumbprint: '', pollingEnabled: false, pollingPort: 0 })
  })

  it('passes a refusal on to the caller', async () => {
    vi.mocked(apiV2.get).mockRejectedValue(new Error('Forbidden'))

    await expect(getServerConfiguration()).rejects.toThrow('Forbidden')
  })
})
