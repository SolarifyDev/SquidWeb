import { ApiError, apiV2 } from 'utils/request'

/** The server's `SecretSlotState`: asked for, value entered, value used by a plan. */
export const SECRET_SLOT_PENDING = 1
export const SECRET_SLOT_FILLED = 2
export const SECRET_SLOT_CONSUMED = 3

/** The longest value a slot takes, in characters (`SaveSecretSlotValueCommand.MaxValueLength`). */
export const SECRET_SLOT_MAX_VALUE_LENGTH = 65536

/** The `errorKind` of a save refused because the slot expired or a plan already used it. */
export const SECRET_SLOT_CLOSED = 'SecretSlotClosed'

/** The `errorKind` of a request refused because only a person may send it (an AI agent's key cannot). */
export const HUMAN_ONLY_OPERATION = 'HumanOnlyOperation'

/** A secret slot as its owner sees it: who asked, what for and where the value goes. Never its value. */
export interface SecretSlot {
  id: string
  spaceId: number
  /** The agent's own words for what it asks for. */
  label: string
  purpose: string | null
  /** Where the value will go, in the server's own words (never the agent's). */
  target: string
  state: number
  createdDate: string
  expiresAt: string
  filledDate: string | null
}

/** Thrown in place of a transport failure, so the request (and the value in its body) never travels with the error. */
export class SecretSlotUnreachableError extends Error {
  constructor() {
    super('Squid could not be reached.')
    this.name = 'SecretSlotUnreachableError'
  }
}

const slotPath = (slotId: string) => `/v2/secret-slots/${encodeURIComponent(slotId)}`

// An axios error carries the request it failed on, body included; only the server's envelope error (which holds none) is passed on.
function withoutRequest(error: unknown): never {
  if (error instanceof ApiError) throw error

  throw new SecretSlotUnreachableError()
}

export function getSecretSlot(slotId: string): Promise<SecretSlot> {
  return apiV2.get<SecretSlot>(slotPath(slotId), { noCache: true, skipSpaceIdInjection: true }).catch(withoutRequest)
}

/** Enters (or replaces, until a plan used it) the slot's value. The answer is the slot again, never the value. */
export function saveSecretSlotValue(slotId: string, value: string): Promise<SecretSlot> {
  return apiV2.put<SecretSlot>(`${slotPath(slotId)}/value`, { value }, { skipSpaceIdInjection: true }).catch(withoutRequest)
}
