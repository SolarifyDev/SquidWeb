import { afterEach, describe, expect, it, vi } from 'vitest'
import * as request from 'utils/request'
import { listPendingPlanApprovals } from './planApproval'

vi.mock('utils/request', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/request')>()
  return { ...actual, getPage: vi.fn() }
})

describe('planApproval API', () => {
  afterEach(() => {
    vi.resetAllMocks()
  })

  it('forwardsOptionalRequestConfigSuchAsSilentLoadingWhileKeepingNoCache', async () => {
    vi.mocked(request.getPage).mockResolvedValue({ items: [], totalCount: 0 })

    await listPendingPlanApprovals(3, 50, { silentLoading: true })

    expect(request.getPage).toHaveBeenCalledWith(
      '/v2/plans/approvals/pending',
      { skip: 0, take: 50 },
      { spaceId: 3 },
      { noCache: true, silentLoading: true },
    )
  })
})
