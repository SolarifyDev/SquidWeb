import { apiV2, getPage, type PageWindow } from 'utils/request'

// The legacy list answered every space, so the canonical pages are read to the end.
const ALL_SPACES: PageWindow = { skip: 0, take: Number.POSITIVE_INFINITY }

export type AppRunRetentionMode = 'Default' | 'Forever' | 'Runs' | 'Days'

export interface AppRunRetentionPolicy {
  mode: AppRunRetentionMode
  /** How many records of each app, or how many days; null for the other modes. */
  quantity: number | null
}

export interface SpaceDto {
  id: number
  name: string
  slug: string
  description?: string
  isDefault: boolean
  taskQueueStopped?: boolean
  isPrivate?: boolean
}

export interface SpaceManagerTeamDto {
  teamId: number
  teamName: string
}

export interface SpaceManagerUserDto {
  userId: number
  userName: string
  displayName: string
}

export interface SpaceManagersDto {
  teams: SpaceManagerTeamDto[]
  users: SpaceManagerUserDto[]
}

export interface CreateSpaceCommand {
  name: string
  slug?: string
  description?: string
  isPrivate?: boolean
  ownerTeamIds?: number[]
  ownerUserIds?: number[]
}

export interface UpdateSpaceCommand {
  id: number
  name: string
  slug?: string
  description?: string
  taskQueueStopped?: boolean
  isPrivate?: boolean
  ownerTeamIds?: number[]
  ownerUserIds?: number[]
}

export interface DeleteSpaceCommand {
  id: number
}

function mapSpace(raw: any): SpaceDto | null {
  const id = Number(raw?.id)
  if (!Number.isFinite(id) || id <= 0) return null
  return {
    id,
    name: String(raw?.name ?? '').trim(),
    slug: String(raw?.slug ?? `Spaces-${id}`).trim() || `Spaces-${id}`,
    description: typeof raw?.description === 'string' ? raw.description : undefined,
    isDefault: Boolean(raw?.isDefault),
    taskQueueStopped: typeof raw?.taskQueueStopped === 'boolean' ? raw.taskQueueStopped : undefined,
    isPrivate: typeof raw?.isPrivate === 'boolean' ? raw.isPrivate : undefined,
  }
}

function normalizeSpaces(payload: any): SpaceDto[] {
  const source = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.spaces)
      ? payload.spaces
      : []
  return source
    .map((raw: any) => mapSpace(raw))
    .filter((space: SpaceDto | null): space is SpaceDto => space != null)
}

function mapManagers(payload: any): SpaceManagersDto {
  const managerPayload = payload?.managers ?? payload
  const rawTeams = Array.isArray(managerPayload?.teams)
    ? managerPayload.teams
    : Array.isArray(managerPayload)
      ? managerPayload
      : []
  const rawUsers = Array.isArray(managerPayload?.users) ? managerPayload.users : []

  const teams = rawTeams
    .map((item: any) => ({
      teamId: Number(item?.teamId),
      teamName: String(item?.teamName ?? '').trim(),
    }))
    .filter((item: SpaceManagerTeamDto) => Number.isFinite(item.teamId) && item.teamId > 0)

  const users = rawUsers
    .map((item: any) => ({
      userId: Number(item?.userId),
      userName: String(item?.userName ?? '').trim(),
      displayName: String(item?.displayName ?? '').trim(),
    }))
    .filter((item: SpaceManagerUserDto) => Number.isFinite(item.userId) && item.userId > 0)

  return { teams, users }
}

/** The space a create or update answered with; `fallback` fills a space the answer does not carry. */
function mapSavedSpace(payload: any, fallback?: () => SpaceDto): SpaceDto {
  const spaces = normalizeSpaces(payload)
  if (spaces.length > 0) return spaces[0]
  if (payload?.space) {
    const mapped = normalizeSpaces([payload.space])
    if (mapped[0]) return mapped[0]
  }
  const mapped = mapSpace(payload)
  if (mapped) return mapped
  if (fallback) return fallback()
  throw new Error('Invalid create space response')
}

export async function getSpaces() {
  const page = await getPage<any>('/v2/spaces', ALL_SPACES)

  return normalizeSpaces(page.items)
}

export async function getSpace(id: number): Promise<SpaceDto> {
  const payload = await apiV2.get<any>(`/v2/spaces/${id}`)
  const mapped = mapSpace(payload?.space ?? payload)

  if (mapped) return mapped

  throw new Error('Invalid get space response')
}

export async function getSpaceManagers(id: number): Promise<SpaceManagersDto> {
  return mapManagers(await apiV2.get<any>(`/v2/spaces/${id}/managers`))
}

export async function createSpace(command: CreateSpaceCommand): Promise<SpaceDto> {
  return mapSavedSpace(await apiV2.post<any, CreateSpaceCommand>('/v2/spaces', command))
}

export async function updateSpace(command: UpdateSpaceCommand): Promise<SpaceDto> {
  const payload = await apiV2.put<any, UpdateSpaceCommand>(`/v2/spaces/${command.id}`, command)

  return mapSavedSpace(payload, () => ({
    id: command.id,
    name: String(payload?.name ?? command.name),
    slug: String(payload?.slug ?? command.slug ?? `Spaces-${command.id}`),
    description: typeof payload?.description === 'string' ? payload.description : command.description,
    isDefault: Boolean(payload?.isDefault),
    taskQueueStopped: typeof payload?.taskQueueStopped === 'boolean' ? payload.taskQueueStopped : command.taskQueueStopped,
    isPrivate: typeof payload?.isPrivate === 'boolean' ? payload.isPrivate : command.isPrivate,
  }))
}

export async function deleteSpace(command: DeleteSpaceCommand): Promise<void> {
  await apiV2.delete<void>(`/v2/spaces/${command.id}`)
}

/** How long the records of finished app publishes are kept. A server without the setting answers 404. */
export function getAppRunRetention(spaceId: number) {
  return apiV2.get<AppRunRetentionPolicy>(`/v2/spaces/${spaceId}/app-run-retention-policy`)
}

export function setAppRunRetention(spaceId: number, policy: AppRunRetentionPolicy) {
  return apiV2.put<AppRunRetentionPolicy, AppRunRetentionPolicy>(`/v2/spaces/${spaceId}/app-run-retention-policy`, policy)
}
