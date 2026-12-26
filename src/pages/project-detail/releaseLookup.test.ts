import { afterEach, expect, it, vi } from 'vitest'
import { getReleases, type ReleaseDto } from 'pages/apis/release'
import { findReleasesOfVersion } from './releaseLookup'

vi.mock('pages/apis/release', () => ({ getReleases: vi.fn() }))

const release = (id: number, version: string) => ({ id, version }) as ReleaseDto
const page = (releases: ReleaseDto[]) => ({ count: releases.length, releases, currentDeployedReleaseIds: [] })
const fullPage = page(Array.from({ length: 200 }, (_, index) => release(1000 + index, `9.0.${index}`)))

afterEach(() => { vi.resetAllMocks() })

it('asks the server for the version only, in one request', async () => {
  vi.mocked(getReleases).mockResolvedValue(page([release(7, '1.2.0'), release(3, '1.2.0')]))

  expect((await findReleasesOfVersion(5, ' 1.2.0 ')).map((item) => item.id)).toEqual([7, 3])
  expect(vi.mocked(getReleases).mock.calls).toEqual([[{ projectId: 5, version: '1.2.0', pageIndex: 1, pageSize: 200 }]])
})

it('keeps reading when the server ignores the version', async () => {
  vi.mocked(getReleases).mockResolvedValueOnce(fullPage).mockResolvedValueOnce(page([release(4, '1.1.9'), release(3, '1.2.0')]))

  expect((await findReleasesOfVersion(5, '1.2.0')).map((item) => item.id)).toEqual([3])
  expect(getReleases).toHaveBeenCalledTimes(2)
})

it.each([
  ['the version does not exist', () => vi.mocked(getReleases).mockResolvedValue(page([]))],
  ['the server cannot answer', () => vi.mocked(getReleases).mockRejectedValue(new Error('offline'))],
])('finds nothing when %s', async (_, arrange) => {
  arrange()

  expect(await findReleasesOfVersion(5, '1.2.0')).toEqual([])
})

it('does not ask for an empty version', async () => {
  expect(await findReleasesOfVersion(5, '  ')).toEqual([])
  expect(getReleases).not.toHaveBeenCalled()
})
