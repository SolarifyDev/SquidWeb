import { apiV2, get, getPage, pageWindow, type RequestConfig } from 'utils/request'

export interface ChannelActionPackageDto {
  actionName?: string | null
  packageReferenceName?: string | null
  deploymentAction?: string | null
  packageReference?: string | null
}

export interface ChannelVersionRuleDto {
  id?: number
  channelId?: number
  actionNames?: string | null
  actionName?: string | null
  packageReferenceName?: string | null
  packageId?: string | null
  versionRange?: string | null
  preReleaseTag?: string | null
  sortOrder?: number
  actionPackage?: ChannelActionPackageDto | null
}

export interface ChannelDto {
  id: number
  name: string
  description: string
  projectId: number
  lifecycleId: number | null
  spaceId: number
  slug: string
  isDefault: boolean
  versionRules?: ChannelVersionRuleDto[]
}

export interface GetChannelsRequest {
  pageIndex?: number
  projectId: number
  pageSize?: number
  keyword?: string
  /** Accepted for callers that pass a trigger/project scope; v2 selects the space through the request context. */
  spaceId?: number
}

export interface GetChannelsResponseData {
  count: number
  channels: ChannelDto[]
}

export interface UpdateChannelCommand {
  id: number
  channel: ChannelDto
}

// The legacy list answered 20 channels when no page size was sent.
const DEFAULT_CHANNEL_PAGE_SIZE = 20

export async function getChannels(params: GetChannelsRequest, config?: RequestConfig): Promise<GetChannelsResponseData> {
  const filters = {
    projectId: params.projectId,
    ...(params.keyword ? { keyword: params.keyword } : {}),
  }

  const page = await getPage<ChannelDto>('/v2/channels', pageWindow(params.pageIndex ?? 1, params.pageSize ?? DEFAULT_CHANNEL_PAGE_SIZE), filters, config)

  return { count: page.totalCount, channels: page.items }
}

/** A channel that does not exist (or is in another space) rejects, and callers fall back to the channel they listed. */
export function getChannel(id: number) {
  return apiV2.get<ChannelDto>(`/v2/channels/${id}`)
}

export async function getChannelVersionRules(channelId: number) {
  try {
    return await get<ChannelVersionRuleDto[]>(`/channels/${channelId}/rules`)
  } catch {
    try {
      return await get<ChannelVersionRuleDto[]>(`/channel/${channelId}/rules`)
    } catch {
      return []
    }
  }
}

/** Replaces the channel the route names (the legacy update named none and added the posted channel as a new one). */
export async function updateChannel(command: UpdateChannelCommand) {
  const res = await apiV2.put<ChannelDto | { channel: ChannelDto }>(`/v2/channels/${command.id}`, command)
  if (res && typeof res === 'object' && 'channel' in res) {
    return (res as { channel: ChannelDto }).channel
  }
  return res as ChannelDto
}
