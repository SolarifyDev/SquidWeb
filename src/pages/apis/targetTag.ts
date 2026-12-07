import { apiV2, getPage, type PageWindow } from 'utils/request'

export interface TargetTagDto {
  id: number
  name: string
  spaceId: number
}

export interface GetTargetTagsResponseData {
  targetTags: TargetTagDto[]
}

// The legacy list answered every tag at once; the canonical list pages, so read pages until one comes back short.
const EVERY_TAG: PageWindow = { skip: 0, take: Number.MAX_SAFE_INTEGER }

export async function getTargetTags(): Promise<GetTargetTagsResponseData> {
  const page = await getPage<TargetTagDto>('/v2/target-tags', EVERY_TAG)

  return { targetTags: page.items }
}

export interface CreateTargetTagCommand {
  name: string
  spaceId: number
}

export function createTargetTag(command: CreateTargetTagCommand) {
  return apiV2.post<{ targetTag: TargetTagDto }>('/v2/target-tags', command)
    .then((res) => res.targetTag)
}

