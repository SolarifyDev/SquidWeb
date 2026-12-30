import { apiV2, getPage, type PageWindow } from 'utils/request'

// The legacy list answered every user (it ignored paging), so the canonical pages are read to the end.
const ALL_USERS: PageWindow = { skip: 0, take: Number.POSITIVE_INFINITY }

export interface UserDto {
  id: number
  userName: string
  displayName: string
  isSystem?: boolean
  isActive?: boolean
  isDisabled?: boolean
  isService?: boolean
  twoFactorEnabled?: boolean
  emailAddress?: string | null
}

export interface GetUsersRequest {
  pageIndex?: number
  pageSize?: number
}

export interface GetUsersResponseData {
  users: UserDto[]
}

export interface CreateUserCommand {
  userName: string
  displayName: string
  /** Ignored by the server for a service account, which cannot sign in. */
  password: string
  isService: boolean
}

function toUserDto(raw: any): UserDto | null {
  const id = Number(raw?.id ?? raw?.userId)
  if (!Number.isFinite(id) || id <= 0) return null
  const userName = String(raw?.userName ?? raw?.username ?? '').trim()
  const displayNameSource = raw?.displayName ?? raw?.name ?? userName ?? ''
  const displayName = String(displayNameSource).trim()

  return {
    id,
    userName: userName || `Users-${id}`,
    displayName: displayName || userName || `Users-${id}`,
    isSystem: typeof raw?.isSystem === 'boolean' ? raw.isSystem : undefined,
    isActive:
      typeof raw?.isActive === 'boolean'
        ? raw.isActive
        : typeof raw?.isDisabled === 'boolean'
          ? !raw.isDisabled
          : undefined,
    isDisabled:
      typeof raw?.isDisabled === 'boolean'
        ? raw.isDisabled
        : typeof raw?.isActive === 'boolean'
          ? !raw.isActive
          : undefined,
    isService: typeof raw?.isService === 'boolean' ? raw.isService : undefined,
    twoFactorEnabled:
      typeof raw?.twoFactorEnabled === 'boolean'
        ? raw.twoFactorEnabled
        : typeof raw?.TwoFactorEnabled === 'boolean'
          ? raw.TwoFactorEnabled
          : undefined,
    emailAddress: raw?.emailAddress ?? raw?.email ?? null,
  }
}

function extractUsers(payload: any): UserDto[] {
  const directArray = Array.isArray(payload) ? payload : null
  const candidates = [
    directArray,
    payload?.users,
    payload?.userAccounts,
    payload?.items,
    payload?.list,
    payload?.data,
  ]
  const array = candidates.find((entry) => Array.isArray(entry))
  if (!Array.isArray(array)) return []

  const mapped = array.map(toUserDto).filter((item): item is UserDto => item != null)
  const dedup = new Map<number, UserDto>()
  for (const user of mapped) dedup.set(user.id, user)
  return Array.from(dedup.values())
}

/** Every user, as the legacy list answered whatever page it was asked for; the page argument stays for the callers that pass it. */
export async function getUsers(_params?: GetUsersRequest): Promise<GetUsersResponseData> {
  const page = await getPage<any>('/v2/users', ALL_USERS)

  return { users: extractUsers(page.items) }
}

export async function createUser(command: CreateUserCommand): Promise<UserDto> {
  const data = await apiV2.post<any, CreateUserCommand>('/v2/users', command)

  if (data?.isSucceeded === false) throw new Error('The server did not create the user.')

  const candidates = [data?.userAccount, data?.user, data]

  for (const candidate of candidates) {
    const mapped = toUserDto(candidate)
    if (mapped) return mapped
  }

  throw new Error('Invalid create user response')
}
