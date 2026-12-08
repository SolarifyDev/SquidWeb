import type { AxiosAdapter } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { axiosInstance } from 'utils/request'
import { envelope, fakeApiServer } from 'utils/fakeApiServer'
import { getChannel, getChannels, updateChannel, type ChannelDto } from './channel'

const CHANNEL = { id: 3, name: 'Default', projectId: 7, lifecycleId: null, spaceId: 1, slug: 'default', isDefault: true, description: '' } as ChannelDto

describe('channel api (canonical routes)', () => {
  let server: ReturnType<typeof fakeApiServer>

  afterEach(() => server?.restore())

  it("lists a project's channels by skip/take and answers the legacy { count, channels } shape", async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [CHANNEL], totalCount: 1 }) })

    await expect(getChannels({ projectId: 7, pageSize: 1000, keyword: 'def' })).resolves.toEqual({ count: 1, channels: [CHANNEL] })
    expect(server.sent).toEqual([{ method: 'GET', url: '/v2/channels', params: { projectId: 7, keyword: 'def', skip: 0, take: 500 }, data: undefined }])
  })

  it('asks for 20 channels when no page size is given, as the legacy list defaulted', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [], totalCount: 0 }) })

    await getChannels({ projectId: 7 })

    expect(server.sent[0].params).toEqual({ projectId: 7, skip: 0, take: 20 })
  })

  it('requests the next channel page at the supplied page size', async () => {
    server = fakeApiServer({ status: 200, body: envelope({ items: [CHANNEL], totalCount: 51 }) })

    await getChannels({ projectId: 7, pageIndex: 2, pageSize: 50 })

    expect(server.sent[0].params).toEqual({ projectId: 7, skip: 50, take: 50 })
  })

  it('forwards the request config while tolerating a scope spaceId on the canonical route', async () => {
    const originalAdapter = axiosInstance.defaults.adapter
    const adapter = vi.fn<Parameters<AxiosAdapter>, ReturnType<AxiosAdapter>>(async (config) => ({
      config, data: envelope({ items: [], totalCount: 0 }), headers: {}, status: 200, statusText: 'OK',
    }))
    axiosInstance.defaults.adapter = adapter
    const signal = new AbortController().signal

    try {
      await getChannels({ projectId: 7, spaceId: 2, pageIndex: 3, pageSize: 10 }, { signal })
      expect(adapter.mock.calls[0][0].params).toEqual({ projectId: 7, skip: 20, take: 10 })
      expect(adapter.mock.calls[0][0].signal).toBe(signal)
    } finally {
      axiosInstance.defaults.adapter = originalAdapter
    }
  })

  it('rejects a refused list with the envelope error', async () => {
    server = fakeApiServer({ status: 403, body: envelope(null, 403, 'Permission denied') })

    await expect(getChannels({ projectId: 7 })).rejects.toMatchObject({ code: 403, message: 'Permission denied' })
  })

  it('reads one channel by id', async () => {
    server = fakeApiServer({ status: 200, body: envelope(CHANNEL) })

    await expect(getChannel(3)).resolves.toEqual(CHANNEL)
    expect(server.sent[0]).toMatchObject({ method: 'GET', url: '/v2/channels/3' })
  })

  it('rejects a missing channel so the caller falls back to the listed one', async () => {
    server = fakeApiServer({ status: 404, body: envelope(null, 404, 'Channel 3 not found') })

    await expect(getChannel(3)).rejects.toMatchObject({ code: 404, message: 'Channel 3 not found' })
  })

  it('updates with PUT on the channel route', async () => {
    server = fakeApiServer({ status: 200, body: envelope(CHANNEL) })

    await expect(updateChannel({ id: 3, channel: CHANNEL })).resolves.toEqual(CHANNEL)
    expect(server.sent[0]).toEqual({ method: 'PUT', url: '/v2/channels/3', params: undefined, data: { id: 3, channel: CHANNEL } })
  })

  it('rejects a failed update with the envelope error', async () => {
    server = fakeApiServer({ status: 400, body: envelope(null, 400, 'Name is required') })

    await expect(updateChannel({ id: 3, channel: CHANNEL })).rejects.toMatchObject({ code: 400, message: 'Name is required' })
  })
})
