import { apiV2, getPage } from 'utils/request'

/** What the person has to do on the computer to make a tool ready. A value this version does not know is treated as none. */
export type AssistantRunnerAction = 'sign-in' | 'check' | 'install-adapter'

/** One AI tool (Claude Code, Codex, Antigravity ...) a paired computer found, as the computer reports it. */
export interface AssistantRunnerHarness {
  id: string
  displayName: string
  version?: string | null
  /** Whether a conversation can start on it now. */
  ready: boolean
  /** Why it is not ready, in a few words; null when it is. */
  problem?: string | null
  /** The one thing to do to make it ready; absent on a computer from before tools said so. */
  action?: AssistantRunnerAction | string | null
}

/** A paired computer as its owner sees it. */
export interface AssistantRunner {
  id: string
  name: string
  platform?: string | null
  version?: string | null
  /** Seen within the last minute. */
  online: boolean
  lastSeenDate?: string | null
  createdDate: string
  harnesses: AssistantRunnerHarness[]
}

/** The one-time code that pairs a computer. It is shown once and is never stored: keep it in component state only. */
export interface AssistantRunnerPairing {
  code: string
  expiresAt: string
}

const BASE = '/v2/assistant-runners'
const EVERY_COMPUTER = { skip: 0, take: 100 }

/** Makes a code that works once, for ten minutes. An earlier code of the person stops working. */
export function createAssistantRunnerPairing() {
  // A computer belongs to the person, not to a space, so no space id goes along.
  return apiV2.post<AssistantRunnerPairing, Record<string, never>>(`${BASE}/pairings`, {}, { skipSpaceIdInjection: true })
}

/** The signed-in person's own computers, newest first. */
export async function listAssistantRunners() {
  const page = await getPage<AssistantRunner>(BASE, EVERY_COMPUTER, {}, { noCache: true })

  return page.items.map((runner) => ({ ...runner, harnesses: runner.harnesses ?? [] }))
}

/** Removes a computer at once; its answers in progress end as failed. 404 means it is already gone. */
export function deleteAssistantRunner(id: string) {
  return apiV2.delete<void>(`${BASE}/${id}`)
}
