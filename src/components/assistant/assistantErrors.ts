import { ApiError } from 'utils/request'

export const GENERIC_RUN_ERROR = 'The assistant stopped because of an error. Try again.'

const RUN_FAILURE_TEXT: Record<string, string> = {
  ModelUnauthorized: "The model provider refused the API key. An administrator needs to check the assistant's settings.",
  ModelUnreachable: 'The model provider could not be reached. Try again in a moment.',
  ModelRateLimited: 'The model provider is limiting requests. Try again in a moment.',
  ModelInvalidResponse: 'The model provider answered in a way the assistant could not read.',
  ModelUnavailable: "The model provider could not answer the request. An administrator needs to check the assistant's settings.",
  LimitReached: 'The assistant reached a limit for one answer and stopped. Ask for a smaller step, or an administrator can raise the limits.',
  ToolRefused: 'The assistant tried to do something it is not allowed to do, so it stopped.',
  AssistantDisabled: 'The assistant was turned off while it was answering.',
  Internal: GENERIC_RUN_ERROR,
}

/** The AI tool that was answering on the person's computer, for the sentences about it. */
export interface FailedTool {
  id?: string | null
  name?: string | null
}

const GENERIC_TOOL = 'The AI tool on your computer'

const LOCAL_FAILURE_TEXT: Record<string, (tool: string) => string> = {
  RunnerOffline: () => 'Your computer did not pick this up in time. Check that it is on and that the window you left open is still running, then try again.',
  RunnerRevoked: () => 'This computer was removed, so it can no longer answer. Connect it again, or continue with the built-in assistant.',
  HarnessNotSignedIn: (tool) => `${tool} is not signed in for Squid yet. Sign in on your computer, then try again.`,
  HarnessCrashed: (tool) => `${tool} stopped unexpectedly on your computer. Try again.`,
  HarnessUnavailable: (tool) => `${tool} could not be started on your computer. Check that it is installed, then try again.`,
  HarnessLimitReached: (tool) => `${tool} says you have reached its usage limit for now. Try again later, or continue with the built-in assistant.`,
  HarnessFailed: (tool) => `${tool} could not finish this answer. Try again, or continue with the built-in assistant.`,
}

/** What the person can do next about a failed run. `builtin` starts a new built-in conversation with the same question, not yet sent. */
export type RunFailureAction = 'retry' | 'myComputer' | 'builtin'

const LOCAL_FAILURE_ACTIONS: Record<string, RunFailureAction[]> = {
  RunnerOffline: ['retry', 'myComputer', 'builtin'],
  RunnerRevoked: ['myComputer', 'builtin'],
  HarnessNotSignedIn: ['retry', 'myComputer'],
  HarnessCrashed: ['retry', 'builtin'],
  HarnessUnavailable: ['retry', 'myComputer', 'builtin'],
  HarnessLimitReached: ['retry', 'builtin'],
  HarnessFailed: ['retry', 'builtin'],
}

/** Whether the run failed because of the person's own computer rather than the server's model. */
export function isLocalRunFailure(kind?: string | null): boolean {
  return kind != null && kind in LOCAL_FAILURE_TEXT
}

/** A friendly sentence for the safe error kind of a failed run; a kind this version does not know gets the generic one. */
export function runFailureText(kind?: string | null, tool?: FailedTool | null): string {
  if (kind && kind in LOCAL_FAILURE_TEXT) return LOCAL_FAILURE_TEXT[kind](tool?.name?.trim() || GENERIC_TOOL)

  return (kind && RUN_FAILURE_TEXT[kind]) || GENERIC_RUN_ERROR
}

/** The next steps that fit a failure; only a failure of the person's computer has any beyond the plain retry. */
export function runFailureActions(kind?: string | null): RunFailureAction[] {
  return (kind && LOCAL_FAILURE_ACTIONS[kind]) || []
}

/** The server's machine-readable error kind (the envelope's `errorKind`), when the answer carries one. */
export function errorKindOf(error: unknown): string | undefined {
  const raw = error instanceof ApiError ? error.raw as { errorKind?: unknown } | undefined : undefined

  return typeof raw?.errorKind === 'string' ? raw.errorKind : undefined
}

export const ERROR_KIND = {
  notEnabled: 'AssistantNotEnabled',
  runActive: 'AssistantRunActive',
  tooManyRuns: 'AssistantTooManyRuns',
  spaceDisabled: 'AssistantSpaceDisabled',
  spaceNotAccessible: 'AssistantSpaceNotAccessible',
  interactiveRequired: 'InteractiveSessionRequired',
  conversationNotFound: 'AssistantConversationNotFound',
  runNotFound: 'AssistantRunNotFound',
  modelKeyNeedsReentry: 'AssistantModelKeyNeedsReentry',
  operationNotAllowed: 'AssistantOperationNotAllowed',
  protectedEnvironment: 'AssistantProtectedEnvironment',
  modelNotTested: 'AssistantModelNotTested',
  localEnginesDisabled: 'AssistantLocalEnginesDisabled',
  engineInvalid: 'AssistantEngineInvalid',
  runnerNotFound: 'RunnerNotFound',
  runnerLimitReached: 'RunnerLimitReached',
  pairingRateLimited: 'RunnerPairingRateLimited',
} as const

export type SendProblem = 'disabled' | 'localOff' | 'spaceDisabled' | 'notMember' | 'notInteractive' | 'busy' | 'gone' | 'other'

export interface SendError {
  problem: SendProblem
  text: string
}

const SEND_PROBLEMS: Record<string, SendError> = {
  [ERROR_KIND.notEnabled]: { problem: 'disabled', text: 'The assistant is turned off on this Squid instance.' },
  [ERROR_KIND.runActive]: { problem: 'busy', text: 'The assistant is still answering the previous message. Wait for it to finish or stop it.' },
  [ERROR_KIND.tooManyRuns]: { problem: 'other', text: 'You already have the most assistant answers in progress that are allowed at once. Wait for one to finish or stop one, then send again.' },
  [ERROR_KIND.spaceDisabled]: { problem: 'spaceDisabled', text: 'The assistant is not available in this space: AI agents are disabled here.' },
  [ERROR_KIND.spaceNotAccessible]: { problem: 'notMember', text: 'You are not a member of this space, so you cannot use the assistant here.' },
  [ERROR_KIND.interactiveRequired]: { problem: 'notInteractive', text: 'The assistant is only available when you are signed in to Squid yourself, not through an API key.' },
  [ERROR_KIND.conversationNotFound]: { problem: 'gone', text: 'This conversation no longer exists.' },
  [ERROR_KIND.operationNotAllowed]: { problem: 'other', text: 'The assistant is not allowed to do that. Make the change yourself in Squid.' },
  [ERROR_KIND.protectedEnvironment]: { problem: 'other', text: 'That environment is protected, so the assistant cannot change it. Make the change yourself in Squid.' },
  [ERROR_KIND.runNotFound]: { problem: 'gone', text: 'This run no longer exists.' },
  [ERROR_KIND.localEnginesDisabled]: { problem: 'localOff', text: 'An administrator switched off answering with your own computer. Continue with the built-in assistant if it is set up.' },
  [ERROR_KIND.runnerNotFound]: { problem: 'other', text: 'That computer was removed. Choose another engine.' },
}

/** Turns a refused send (or conversation start) into a message the person can act on. A kind this version does not know shows the server's own message. */
export function classifySendError(error: unknown): SendError {
  const kind = errorKindOf(error)
  const known = kind ? SEND_PROBLEMS[kind] : undefined

  if (known) return known

  if (error instanceof ApiError && (error.status ?? error.code) === 404) return { problem: 'disabled', text: 'The assistant is not available on this server.' }

  return { problem: 'other', text: (error instanceof Error && error.message) || 'The message could not be sent. Try again.' }
}

/** Why a conversation could not be deleted, in words that say what to do. */
export function deleteFailureText(error: unknown): string {
  if (errorKindOf(error) === ERROR_KIND.runActive) return 'A run is still active in this conversation. Stop it first, then delete the conversation.'

  return (error instanceof Error && error.message) || 'The conversation could not be deleted. Try again.'
}

const PAIRING_PROBLEMS: Record<string, string> = {
  [ERROR_KIND.localEnginesDisabled]: 'An administrator switched off answering with your own computer, so no new computer can be connected.',
  [ERROR_KIND.runnerLimitReached]: 'You have connected the most computers allowed. Remove one you no longer use, then connect this one.',
  [ERROR_KIND.pairingRateLimited]: 'Too many codes were asked for in a short time. Wait a few minutes, then try again.',
  [ERROR_KIND.interactiveRequired]: 'Connecting a computer needs you to be signed in to Squid yourself, not through an API key.',
}

/** Why a code for a new computer could not be made, in words that say what to do. */
export function pairingFailureText(error: unknown): string {
  const kind = errorKindOf(error)

  return (kind && PAIRING_PROBLEMS[kind]) || (error instanceof Error && error.message) || 'A code could not be made. Try again.'
}

/** Why a computer could not be removed. A computer that is already gone (404) is not a failure. */
export function removeComputerFailureText(error: unknown): string {
  return (error instanceof Error && error.message) || 'The computer could not be removed. Try again.'
}
