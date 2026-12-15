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

/** A friendly sentence for the safe error kind of a failed run; a kind this version does not know gets the generic one. */
export function runFailureText(kind?: string | null): string {
  return (kind && RUN_FAILURE_TEXT[kind]) || GENERIC_RUN_ERROR
}

export type SendProblem = 'disabled' | 'spaceDisabled' | 'notMember' | 'notInteractive' | 'busy' | 'invalid' | 'other'

export interface SendError {
  problem: SendProblem
  text: string
}

function statusOf(error: unknown) {
  return error instanceof ApiError ? error.status ?? error.code : undefined
}

function errorKindOf(error: unknown) {
  const raw = error instanceof ApiError ? error.raw as { errorKind?: unknown } | undefined : undefined

  return typeof raw?.errorKind === 'string' ? raw.errorKind : undefined
}

function conflict(message: string): SendError {
  // The server answers 409 both for "the assistant is off" and "a run is still active", with no kind to tell them apart: the message does.
  if (/not enabled/i.test(message)) return { problem: 'disabled', text: 'The assistant is turned off on this Squid instance.' }

  return { problem: 'busy', text: 'The assistant is still answering the previous message. Wait for it to finish or stop it.' }
}

function forbidden(message: string, kind?: string): SendError {
  if (kind === 'InteractiveSessionRequired' || kind === 'HumanOnlyOperation') return { problem: 'notInteractive', text: 'The assistant is only available when you are signed in to Squid yourself, not through an API key.' }
  if (/AI agents are disabled/i.test(message)) return { problem: 'spaceDisabled', text: 'The assistant is not available in this space: AI agents are disabled here.' }
  if (/not a member/i.test(message)) return { problem: 'notMember', text: 'You are not a member of this space, so you cannot use the assistant here.' }

  return { problem: 'other', text: message || "You don't have permission to use the assistant here." }
}

/** Turns a refused send (or conversation start) into a message the person can act on. */
export function classifySendError(error: unknown): SendError {
  const message = error instanceof Error ? error.message : ''
  const status = statusOf(error)

  if (status === 409) return conflict(message)
  if (status === 403) return forbidden(message, errorKindOf(error))
  if (status === 400) return { problem: 'invalid', text: message || 'The message was not accepted.' }

  return { problem: 'other', text: message || 'The message could not be sent. Try again.' }
}
