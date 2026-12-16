/**
 * Bodies as the server sends them (the `data` of the envelope), written from the runner protocol's "For the person" section and the
 * server's DTOs. Tests build on them, so a change of the wire shape on either side shows up here first.
 */

export const RUNNERS_LIST = {
  items: [
    {
      id: '3f1c1a56-6f9e-4a49-8d6e-0b0d4b6a1c11',
      name: "Mars's MacBook",
      platform: 'darwin-arm64',
      version: '0.1.0',
      online: true,
      lastSeenDate: '2026-12-16T10:00:00+00:00',
      createdDate: '2026-12-10T08:00:00+00:00',
      harnesses: [{ id: 'antigravity', displayName: 'Antigravity', version: '1.5.31', ready: true, problem: null }],
    },
    {
      id: '9a0d6a35-2f1c-4d0b-a1c4-5c5d2d6f7e22',
      name: 'Office desktop',
      platform: 'win32-x64',
      version: '0.1.0',
      online: false,
      lastSeenDate: '2026-12-15T17:30:00+00:00',
      createdDate: '2026-12-01T08:00:00+00:00',
      harnesses: [{ id: 'antigravity', displayName: 'Antigravity', version: '1.5.30', ready: false, problem: 'Not signed in for Squid yet' }],
    },
  ],
  totalCount: 2,
}

export const PAIRING_CREATE = { code: 'ABCD-1234', expiresAt: '2026-12-16T10:10:00+00:00' }

export const CONVERSATION_CREATE_LOCAL = {
  id: '5e2f7c0a-1b34-4c56-9d78-0a1b2c3d4e5f',
  spaceId: 1,
  title: '',
  createdDate: '2026-12-16T10:00:00+00:00',
  updatedDate: '2026-12-16T10:00:00+00:00',
  engine: {
    kind: 'local',
    runnerId: '3f1c1a56-6f9e-4a49-8d6e-0b0d4b6a1c11',
    runnerName: "Mars's MacBook",
    harness: 'antigravity',
    harnessName: 'Antigravity',
    online: true,
  },
}

export const AVAILABILITY = { available: true, builtin: true, localEngines: true }
export const AVAILABILITY_ONLY_LOCAL = { available: true, builtin: false, localEngines: true }
/** A server from before computers could be paired. */
export const AVAILABILITY_OLD_SERVER = { available: true }

export const RUN_FAILED_RUNNER_OFFLINE = {
  id: 'b7a1c9d2-3e4f-4a5b-8c6d-7e8f9a0b1c2d',
  conversationId: CONVERSATION_CREATE_LOCAL.id,
  status: 'Failed',
  errorKind: 'RunnerOffline',
  errorMessage: 'Your computer did not pick this up in time.',
  createdDate: '2026-12-16T10:00:05+00:00',
}

export const ENGINE_SETTINGS = { allowLocalEngines: true }
