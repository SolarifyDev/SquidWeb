import type { AssistantRunner, AssistantRunnerHarness } from 'pages/apis/assistantRunner'
import { relativeTime } from 'components/apiKeys/apiKeyModel'

/** Where a person's own computers are managed: their personal settings, not administration. */
export const MY_COMPUTER_PATH = '/users/me?tab=my-computer'

/** What the computer itself says when its tool is installed but not signed in for Squid. */
export const NOT_SIGNED_IN_TEXT = 'Not signed in for Squid yet'

/** The app that runs on the person's computer and the tools' answers go through. */
const CONNECT_PACKAGE = 'github:SolarifyDev/squid-agent-plugins'

export type ToolAction = 'sign-in' | 'check' | 'install-adapter'

export type ToolState =
  | { kind: 'ready' }
  /** One thing to run on the computer: `text` is the state in a few words, `intro` says what the command does. */
  | { kind: 'action'; action: ToolAction; text: string; intro: string; command: string }
  | { kind: 'problem'; text: string }

const ACTION_TEXT: Record<ToolAction, { text: string; intro: string; verb: string }> = {
  'sign-in': { text: NOT_SIGNED_IN_TEXT, intro: 'Run this on that computer to sign in:', verb: 'sign-in' },
  check: { text: 'Needs a quick safety check', intro: 'Run a quick safety check once, on that computer:', verb: 'check' },
  'install-adapter': { text: 'Needs a small add-on', intro: 'Install the small add-on for this tool on that computer:', verb: 'install' },
}

/** The command that does what the tool's `action` asks, on the computer. Goes through `npx`: `squid-agent` is not on the PATH of somebody who started it that way. */
export function actionCommand(action: ToolAction, harnessId: string): string {
  return `npx ${CONNECT_PACKAGE} ${ACTION_TEXT[action].verb} ${harnessId}`
}

export function signInCommand(harnessId: string): string {
  return actionCommand('sign-in', harnessId)
}

/** The one command that pairs a computer. `server` is this Squid's address, `code` the one-time code. */
export function connectCommand(server: string, code: string): string {
  return `npx ${CONNECT_PACKAGE} connect --server ${server.replace(/\/+$/, '')} --code ${code}`
}

function isToolAction(value: unknown): value is ToolAction {
  return value === 'sign-in' || value === 'check' || value === 'install-adapter'
}

function actionState(action: ToolAction, harnessId: string): ToolState {
  const { text, intro } = ACTION_TEXT[action]

  return { kind: 'action', action, text, intro, command: actionCommand(action, harnessId) }
}

/**
 * A tool is ready, or has one thing to do (the `action` the computer names; from a computer that names none, signing in when the problem
 * says so or says nothing), or has another problem in the computer's own words.
 */
export function toolState(harness: AssistantRunnerHarness): ToolState {
  if (harness.ready) return { kind: 'ready' }

  if (isToolAction(harness.action)) return actionState(harness.action, harness.id)

  const problem = harness.problem?.trim()

  if (!problem || /not signed in/i.test(problem)) return actionState('sign-in', harness.id)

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
