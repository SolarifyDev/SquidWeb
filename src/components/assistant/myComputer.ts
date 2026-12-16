import type { AssistantRunner, AssistantRunnerHarness } from 'pages/apis/assistantRunner'
import { relativeTime } from 'components/apiKeys/apiKeyModel'

/** Where a person's own computers are managed: their personal settings, not administration. */
export const MY_COMPUTER_PATH = '/users/me?tab=my-computer'

/** What the computer itself says when its tool is installed but not signed in for Squid. */
export const NOT_SIGNED_IN_TEXT = 'Not signed in for Squid yet'

/** The app that runs on the person's computer and the tools' answers go through. */
const CONNECT_PACKAGE = 'github:SolarifyDev/squid-agent-plugins'

export type ToolState =
  | { kind: 'ready' }
  | { kind: 'notSignedIn'; text: string; command: string }
  | { kind: 'problem'; text: string }

/** `squid-agent` is not on the PATH of somebody who started it with `npx`, so the command goes through `npx` too. */
export function signInCommand(harnessId: string): string {
  return `npx ${CONNECT_PACKAGE} sign-in ${harnessId}`
}

/** The one command that pairs a computer. `server` is this Squid's address, `code` the one-time code. */
export function connectCommand(server: string, code: string): string {
  return `npx ${CONNECT_PACKAGE} connect --server ${server.replace(/\/+$/, '')} --code ${code}`
}

/** A tool is ready, or not signed in (with the command that fixes it), or has another problem in the computer's own words. */
export function toolState(harness: AssistantRunnerHarness): ToolState {
  if (harness.ready) return { kind: 'ready' }

  const problem = harness.problem?.trim()

  if (!problem || /not signed in/i.test(problem)) return { kind: 'notSignedIn', text: NOT_SIGNED_IN_TEXT, command: signInCommand(harness.id) }

  return { kind: 'problem', text: problem }
}

/** `Online`, or when it was last seen. */
export function onlineText(runner: Pick<AssistantRunner, 'online' | 'lastSeenDate'>, now: number = Date.now()): string {
  if (runner.online) return 'Online'
  if (!runner.lastSeenDate) return 'Offline'

  return `Offline · last seen ${relativeTime(runner.lastSeenDate, now)}`
}

/** What a person calls the computer's kind, from the platform it reports (`darwin-arm64`). */
export function platformText(platform: string | null | undefined): string {
  const value = (platform ?? '').toLowerCase()

  if (value.startsWith('darwin')) return value.includes('arm') ? 'Mac (Apple silicon)' : 'Mac'
  if (value.startsWith('win')) return 'Windows'
  if (value.startsWith('linux')) return 'Linux'

  return platform?.trim() || ''
}
