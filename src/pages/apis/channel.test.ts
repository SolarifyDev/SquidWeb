import type { AxiosAdapter } from 'axios'
import { afterEach, expect, it, vi } from 'vitest'
import { axiosInstance } from 'utils/request'
import { getChannels } from './channel'

vi.mock('utils/apiBase', () => ({ resolveApiBaseUrl: () => 'https://squid.example.test/api' }))
const originalAdapter = axiosInstance.defaults.adapter
afterEach(() => { axiosInstance.defaults.adapter = originalAdapter })

it('passes explicit project, space and paging while retaining the channel response shape', async () => {
  const data = { count: 1, channels: [{ id: 12, name: 'Default', projectId: 17, spaceId: 1, isDefault: true }] }
  const adapter = vi.fn<Parameters<AxiosAdapter>, ReturnType<AxiosAdapter>>(async (config) => ({
    config, data: { code: 200, data }, headers: {}, status: 200, statusText: 'OK',
  }))
  axiosInstance.defaults.adapter = adapter
  const signal = new AbortController().signal
  await expect(getChannels({ projectId: 17, spaceId: 1, pageIndex: 2, pageSize: 100 }, { signal })).resolves.toEqual(data)
  const [[request]] = adapter.mock.calls
  expect(axiosInstance.getUri(request)).toBe('https://squid.example.test/api/channels/list?projectId=17&spaceId=1&pageIndex=2&pageSize=100')
  expect(request.signal).toBe(signal)
})

it('preserves the existing project-only request', async () => {
  const adapter = vi.fn<Parameters<AxiosAdapter>, ReturnType<AxiosAdapter>>(async (config) => ({
    config, data: { code: 200, data: { count: 0, channels: [] } }, headers: {}, status: 200, statusText: 'OK',
  }))
  axiosInstance.defaults.adapter = adapter
  await getChannels({ projectId: 17 })
  expect(axiosInstance.getUri(adapter.mock.calls[0][0])).toBe('https://squid.example.test/api/channels/list?projectId=17')
})
