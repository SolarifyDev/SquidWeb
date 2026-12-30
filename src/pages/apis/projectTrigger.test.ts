import type { AxiosAdapter } from 'axios'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { axiosInstance } from 'utils/request'
import {
  changeProjectTrigger,
  createProjectTrigger,
  getProjectGitTriggerSources,
  getProjectTrigger,
  getProjectTriggerHistory,
  getProjectTriggers,
  getProjectTriggerTypes,
  updateProjectTrigger,
} from './projectTrigger'

vi.mock('utils/apiBase', () => ({ resolveApiBaseUrl: () => 'https://squid.example.test/api' }))

const adapter = vi.fn<Parameters<AxiosAdapter>, ReturnType<AxiosAdapter>>()
const originalAdapter = axiosInstance.defaults.adapter
const base = 'https://squid.example.test/api/v2/project-triggers'
const scope = { projectId: 17, spaceId: 1 }
const key = { ...scope, triggerId: 31 }
const revision = { ...key, expectedRevision: 2 }

function respondWith(data: unknown) {
  adapter.mockImplementation(async (config) => ({
    config, data: { code: 200, msg: null, data }, headers: {}, status: 200, statusText: 'OK',
  }))
}

beforeEach(() => {
  adapter.mockReset()
  respondWith(null)
  axiosInstance.defaults.adapter = adapter
})

afterEach(() => {
  axiosInstance.defaults.adapter = originalAdapter
})

it('reads the v2 trigger routes and returns the server pagination total', async () => {
  const page = { items: [], totalCount: 42 }
  respondWith(page)
  const paging = { pageIndex: 2, pageSize: 20 }
  const signal = new AbortController().signal

  await expect(getProjectTriggers({ ...scope, ...paging }, { signal })).resolves.toEqual(page)
  await getProjectTrigger(key)
  await expect(getProjectTriggerHistory({ ...key, ...paging })).resolves.toEqual(page)

  const requests = adapter.mock.calls.map(([config]) => config)
  expect(requests[0].signal).toBe(signal)
  expect(requests.map((config) => [config.method, axiosInstance.getUri(config)])).toEqual([
    ['get', `${base}?projectId=17&spaceId=1&skip=20&take=20`],
    ['get', `${base}/31?projectId=17&spaceId=1`],
    ['get', `${base}/31/history?projectId=17&spaceId=1&skip=20&take=20`],
  ])
})

it('unwraps the trigger capabilities from the v2 items collection', async () => {
  const items = [{ triggerType: 'Scheduled', actionType: 'DeployNewRelease' }]
  respondWith({ items, totalCount: 1 })

  await expect(getProjectTriggerTypes(scope)).resolves.toEqual(items)
  const [[request]] = adapter.mock.calls
  expect(axiosInstance.getUri(request)).toBe(`${base}/types?projectId=17&spaceId=1`)
  expect(request.method).toBe('get')
})

it('reads the Git source aggregate with a trimmed keyword and a request signal', async () => {
  const page = { items: [], totalCount: 0 }
  respondWith(page)
  const signal = new AbortController().signal

  await expect(getProjectGitTriggerSources({ projectId: 17, keyword: '  api  ' }, { signal })).resolves.toEqual(page)
  const [[request]] = adapter.mock.calls
  expect(request.params).toEqual({ projectId: 17, keyword: 'api', take: 500 })
  expect(request.signal).toBe(signal)
})

it('creates, updates and toggles triggers with the v2 methods and JSON bodies', async () => {
  const write = {
    ...scope,
    name: 'Scheduled deployment',
    description: null,
    triggerType: 'Scheduled',
    actionType: 'DeployNewRelease',
    configuration: { schemaVersion: 1 },
  }
  const create = { ...write, isDisabled: true }
  const expectedRevision = { ...scope, expectedRevision: 2 }

  await createProjectTrigger(create)
  await updateProjectTrigger({ ...write, ...revision })
  await changeProjectTrigger('enable', revision)
  await changeProjectTrigger('disable', revision)

  expect(adapter.mock.calls.map(([config]) => [config.method, axiosInstance.getUri(config), JSON.parse(config.data)])).toEqual([
    ['post', base, create],
    ['put', `${base}/31`, { ...write, expectedRevision: 2 }],
    ['post', `${base}/31/enable`, expectedRevision],
    ['post', `${base}/31/disable`, expectedRevision],
  ])
})

it('accepts the 201 Created envelope returned by the canonical create', async () => {
  const change = { id: 8, revision: 1, executionUserId: 1, isDisabled: false, isDeleted: false }
  adapter.mockImplementation(async (config) => ({
    config,
    data: { code: 201, msg: 'Success', data: change },
    headers: {},
    status: 201,
    statusText: 'Created',
  }))

  await expect(createProjectTrigger({
    ...scope,
    triggerType: 'GitRepository',
    actionType: 'CreateRelease',
    name: 'Private repo main changes',
    description: null,
    isDisabled: false,
    configuration: { schemaVersion: 1, channelId: 5, repositories: [] },
  })).resolves.toEqual(change)
})

it('round-trips Git configuration and history without inventing repository endpoints', async () => {
  const configuration = {
    schemaVersion: 1,
    channelId: 12,
    repositories: [
      { url: 'https://git.example.com/team/service.git', branch: 'main', accountId: 23, includePaths: ['src/**'], excludePaths: ['src/generated/**'] },
      { url: 'https://git.example.com/team/shared.git', branch: 'release/2026.12', includePaths: [], excludePaths: [] },
    ],
  }
  const write = { ...scope, name: 'Git changes', description: null, triggerType: 'GitRepository', actionType: 'CreateRelease', configuration }
  await createProjectTrigger({ ...write, isDisabled: false })
  await updateProjectTrigger({ ...write, ...revision })
  expect(adapter.mock.calls.map(([config]) => JSON.parse(config.data).configuration)).toEqual([configuration, configuration])
  const history = { items: [{ gitBranch: 'main', gitCommit: 'abc123', gitRepositoryKey: 'repository-key', releaseId: 42 }], totalCount: 1 }
  respondWith(history)
  await expect(getProjectTriggerHistory({ ...key, pageIndex: 1, pageSize: 20 })).resolves.toEqual(history)
})

it('rejects business errors returned with HTTP 200', async () => {
  adapter.mockImplementation(async (config) => ({
    config, data: { code: 409, msg: 'The trigger has changed.', fieldErrors: [] }, headers: {}, status: 200, statusText: 'OK',
  }))
  await expect(changeProjectTrigger('enable', revision)).rejects.toMatchObject({ code: 409, message: 'The trigger has changed.' })
})

it('accepts a 200 create envelope and a 200 update answer', async () => {
  const change = { id: 31, revision: 1, executionUserId: 8, isDisabled: false, isDeleted: false }
  adapter
    .mockImplementationOnce(async (config) => ({
      config, data: { code: 200, msg: null, data: change }, headers: {}, status: 200, statusText: 'OK',
    }))
    .mockImplementationOnce(async (config) => ({
      config, data: { code: 200, msg: null, data: change }, headers: {}, status: 200, statusText: 'OK',
    }))
  const write = {
    ...scope,
    name: 'Feed trigger',
    description: null,
    triggerType: 'ExternalFeed',
    actionType: 'CreateRelease',
    configuration: { schemaVersion: 1 },
  }

  await expect(createProjectTrigger({ ...write, isDisabled: false })).resolves.toEqual(change)
  await expect(updateProjectTrigger({ ...write, ...revision })).resolves.toEqual(change)
})

it('deletes a trigger by sending its expected revision in the query', async () => {
  await changeProjectTrigger('delete', revision)

  const [[request]] = adapter.mock.calls
  expect(request.method).toBe('delete')
  expect(axiosInstance.getUri(request)).toBe(`${base}/31?projectId=17&spaceId=1&expectedRevision=2`)
  expect(request.data).toBeUndefined()
})
