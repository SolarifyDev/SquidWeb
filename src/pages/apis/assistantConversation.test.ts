import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiV2 } from 'utils/request'
import { deleteAssistantConversation } from './assistantConversation'

vi.mock('utils/request', () => ({ apiV2: { delete: vi.fn() }, getPage: vi.fn() }))

describe('assistantConversation api', () => {
  beforeEach(() => { vi.resetAllMocks() })

  it('deletesAConversationByItsId', async () => {
    vi.mocked(apiV2.delete).mockResolvedValue(undefined)

    await deleteAssistantConversation('c-1')

    expect(apiV2.delete).toHaveBeenCalledWith('/v2/assistant-conversations/c-1')
  })
})
