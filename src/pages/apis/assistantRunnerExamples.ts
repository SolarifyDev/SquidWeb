/**
 * Bodies captured from a running server (copies of the files in `examples/`): the `data` of each answer's envelope. Tests build on them,
 * so a change of the wire shape on the server shows up here first. What a test needs beyond what was captured is derived from a
 * captured body and says so.
 */
import availability from './examples/availability.json'
import conversationCreateLocal from './examples/conversation-create-local.json'
import engineSettingsGet from './examples/engine-settings-get.json'
import pairingCreate from './examples/pairing-create.json'
import runFailedRunnerOffline from './examples/run-failed-runner-offline.json'
import runnersList from './examples/runners-list.json'

/** One computer, online, with Antigravity ready. */
export const RUNNERS_LIST = runnersList.response.body.data

/** Derived: the captured computer, and a second one that is offline with its tool not signed in. */
export const OFFICE_DESKTOP = {
  ...RUNNERS_LIST.items[0],
  id: '9a0d6a35-2f1c-4d0b-a1c4-5c5d2d6f7e22',
  name: 'Office desktop',
  platform: 'win32-x64',
  online: false,
  lastSeenDate: '2026-12-15T17:30:00+00:00',
  harnesses: [{ id: 'antigravity', displayName: 'Antigravity', version: '1.5.30', ready: false, problem: 'Not signed in for Squid yet' }],
}
export const RUNNERS_LIST_TWO = { items: [RUNNERS_LIST.items[0], OFFICE_DESKTOP], totalCount: 2 }

/** The captured code is a placeholder, so tests use this one. */
export const PAIRING_CREATE = { ...pairingCreate.response.body.data, code: 'ABCD-1234' }

export const CONVERSATION_CREATE_LOCAL = conversationCreateLocal.response.body.data

/** Captured: the built-in assistant is not set up, computers are allowed; `available` keeps its old meaning (built-in) and is false. */
export const AVAILABILITY_ONLY_LOCAL = availability.response.body.data
/** Derived: both can answer. */
export const AVAILABILITY = { ...AVAILABILITY_ONLY_LOCAL, available: true, builtin: true }
/** A server from before computers could be paired sends `available` only. */
export const AVAILABILITY_OLD_SERVER = { available: true }

export const RUN_FAILED_RUNNER_OFFLINE = runFailedRunnerOffline.response.body.data

export const ENGINE_SETTINGS = engineSettingsGet.response.body.data
