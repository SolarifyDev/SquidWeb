import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('utils/request', () => ({ axiosInstance: { request: (...args: unknown[]) => request(...args) } }));

const {
  confirmOctopusImport, connectOctopusImport, extractOctopusImport, getOctopusImportStatus, probeOctopusServer, uploadOctopusImport, fetchOctopusImportHistory, getOctopusImportProjects, listOctopusImportSessions, listOctopusServerProjects,
  previewOctopusImport, selectOctopusImportProjects, validateOctopusImport, isRetryableAfter, confirmationFailureMessage,
  OctopusImportSessionState, OctopusImportConfirmationFailureReason,
} = await import('./octopusImport');

describe('octopusImport api', () => {
  beforeEach(() => request.mockReset());

  it('sendsTheServerTargetOnConnect_InTheBodyOnly', async () => {
    request.mockResolvedValue({ status: 200, data: { code: 200, msg: null, data: { session: { sessionId: 's' } } } });

    await connectOctopusImport(1, { serverUrl: 'https://octopus.example.com', apiKey: 'API-SECRET', octopusSpaceId: 'Spaces-1' });

    const config = request.mock.calls[0][0];
    expect(JSON.parse(config.data)).toEqual({
      spaceId: 1, serverUrl: 'https://octopus.example.com', apiKey: 'API-SECRET', octopusSpaceId: 'Spaces-1',
    });
    expect(config.params).toBeUndefined();
    expect(config.url).toBe('/v2/octopus-imports/connections');
  });

  it('connectsWithoutATarget_SendsOnlyTheSpace', async () => {
    request.mockResolvedValue({ status: 200, data: { code: 200, msg: null, data: null } });

    await connectOctopusImport(1, null);

    expect(JSON.parse(request.mock.calls[0][0].data)).toEqual({ spaceId: 1 });
  });

  it.each([
    [{ code: 400, msg: 'Restricted.', data: null, errorKind: 'KeyRestricted' }, 'KeyRestricted'],
    [{ code: 404, msg: 'Gone.', errorKind: 'SessionNotFound' }, 'SessionNotFound'],
    [{ code: 400, msg: 'Bad.', data: null }, null],
  ])('keepsTheErrorKindOfAFailure %#', async (body, kind) => {
    request.mockResolvedValue({ status: body.code, data: body });

    const envelope = await fetchOctopusImportHistory('s', 1, { serverUrl: 'u', apiKey: 'k' }, 'Spaces-1');

    expect(envelope).toMatchObject({ code: body.code, msg: body.msg, errorKind: kind });
  });

  it('listsServerProjects_WithTheKeyInThePostBodyOnly', async () => {
    request.mockResolvedValue({ status: 200, data: { code: 200, msg: null, data: { groups: [], projects: [], selectedProjectIds: null } } });

    await listOctopusServerProjects({ serverUrl: 'https://octopus.example.com', apiKey: 'API-SECRET' }, 'Spaces-1', 1);

    const config = request.mock.calls[0][0];
    expect(config.method).toBe('POST');
    expect(config.url).toBe('/octopus-import/history/projects');
    expect(config.params).toBeUndefined();
    expect(JSON.parse(config.data)).toEqual({
      spaceId: 1, serverUrl: 'https://octopus.example.com', apiKey: 'API-SECRET', octopusSpaceId: 'Spaces-1',
    });
  });

  // Pinned on both sides: OctopusImportControllerTests.SessionsAsync_IsAGetOnTheSessionsRoute_AndDispatchesTheBoundRequest.
  it('listsResumableSessions_WithAGetOnTheSessionsRoute', async () => {
    request.mockResolvedValue({ status: 200, data: { code: 200, msg: null, data: [] } });

    await listOctopusImportSessions(1);

    const config = request.mock.calls[0][0];
    expect(config.method).toBe('GET');
    expect(config.url).toBe('/octopus-import/sessions');
    expect(config.params).toEqual({ spaceId: 1 });
    expect(config.data).toBeUndefined();
  });

  it('readsTheProjectsOfASession_WithAGet', async () => {
    request.mockResolvedValue({ status: 200, data: { code: 200, msg: null, data: { groups: [], projects: [], selectedProjectIds: null } } });

    await getOctopusImportProjects('s', 1);

    const config = request.mock.calls[0][0];
    expect(config.method).toBe('GET');
    expect(config.url).toBe('/v2/octopus-imports/s/projects');
    expect(config.params).toEqual({ spaceId: 1 });
    expect(config.data).toBeUndefined();
  });

  it.each([
    [['Projects-1', 'Projects-2']],
    [null],
  ])('postsTheSelection_SerialisingWholeSpaceAsNull %#', async projectIds => {
    request.mockResolvedValue({ status: 200, data: { code: 200, msg: null, data: { sessionId: 's' } } });

    await selectOctopusImportProjects('s', 1, projectIds);

    const config = request.mock.calls[0][0];
    expect(config.method).toBe('POST');
    expect(config.url).toBe('/v2/octopus-imports/s/project-selection');
    expect(JSON.parse(config.data)).toEqual({ spaceId: 1, projectIds });
  });

  it.each([
    ['upload', () => uploadOctopusImport(new File(['x'], 'export.zip'), 'pw', 1), 'POST', '/v2/octopus-imports/uploads', undefined],
    ['extract', () => extractOctopusImport('s', 1), 'POST', '/v2/octopus-imports/s/extraction', { spaceId: 1 }],
    ['preview', () => previewOctopusImport('s', 1), 'GET', '/v2/octopus-imports/s/preview', { spaceId: 1 }],
    ['validate', () => validateOctopusImport('s', 1, { generatedAt: '', resources: [], requiredInputs: [], diagnostics: [], hasBlockers: false }), 'POST', '/v2/octopus-imports/s/validation', { spaceId: 1 }],
    ['confirm', () => confirmOctopusImport('s', 1, undefined, true), 'POST', '/v2/octopus-imports/s/confirmation', { spaceId: 1, runInBackground: true }],
    ['probe', () => probeOctopusServer({ serverUrl: 'u', apiKey: 'k' }, 1), 'POST', '/v2/octopus-imports/server-probes', undefined],
    ['fetch', () => fetchOctopusImportHistory('s', 1, { serverUrl: 'u', apiKey: 'k' }, null), 'POST', '/v2/octopus-imports/s/history-fetch', undefined],
    ['status', () => getOctopusImportStatus('s', 1), 'GET', '/v2/octopus-imports/s', { spaceId: 1 }],
  ])('sendsTheCanonicalRoute %s', async (_name, call, method, url, params) => {
    request.mockResolvedValue({ status: 200, data: { code: 200, msg: null, data: null } });

    await call();

    const config = request.mock.calls[0][0];
    expect(config.method).toBe(method);
    expect(config.url).toBe(url);
    expect(config.params).toEqual(params);
  });

  it('readsACanonical201Create_AsTheCode200CallersCheck', async () => {
    request.mockResolvedValue({ status: 201, data: { code: 201, msg: null, data: { session: { sessionId: 's' } } } });

    const envelope = await connectOctopusImport(1, null);

    expect(envelope).toEqual({ code: 200, msg: null, data: { session: { sessionId: 's' } }, errorKind: null });
  });

  it('keepsTheEnvelopeOfACanonical404_SoAMissingSessionStillReadsAsCode404', async () => {
    request.mockResolvedValue({ status: 404, data: { code: 404, msg: 'Session not found', data: null, errorKind: 'SessionNotFound' } });

    const envelope = await getOctopusImportStatus('s', 1);

    expect(envelope).toEqual({ code: 404, msg: 'Session not found', data: null, errorKind: 'SessionNotFound' });
  });

  // Extracting a 100 MB export, or planning a project with thousands of releases, outlasts the default one-minute wait.
  it.each([
    ['extract', () => extractOctopusImport('s', 1)],
    ['preview', () => previewOctopusImport('s', 1)],
    ['validate', () => validateOctopusImport('s', 1, { generatedAt: '', resources: [], requiredInputs: [], diagnostics: [], hasBlockers: false })],
  ])('waitsFiveMinutes_ForTheHeavySessionSteps %s', async (_name, call) => {
    request.mockResolvedValue({ status: 200, data: { code: 200, msg: null, data: null } });

    await call();

    expect(request.mock.calls[0][0].timeout).toBe(5 * 60 * 1000);
  });

  it.each([
    [OctopusImportSessionState.Validated, 'attempt-2', 'attempt-1', true],   // a new failure: import again
    [OctopusImportSessionState.Validated, 'attempt-1', 'attempt-1', false],  // the failure seen before confirming
    [OctopusImportSessionState.Validated, 'attempt-1', null, true],
    [OctopusImportSessionState.Validated, null, null, false],                // validated, never failed: still queued
    [OctopusImportSessionState.Importing, 'attempt-2', 'attempt-1', false],
  ])('isRetryableAfter %#', (state, attemptId, previous, expected) => {
    const session = { sessionId: 's', destinationSpaceId: 1, state, lastConfirmationFailure: attemptId ? { attemptId, reason: OctopusImportConfirmationFailureReason.RolledBack, transient: false, attempts: 1 } : null };

    expect(isRetryableAfter(session, previous)).toBe(expected);
  });

  it('confirmationFailureMessage_PrefersTheDiagnostic_ThenTheReason', () => {
    expect(confirmationFailureMessage({ attemptId: 'a', reason: OctopusImportConfirmationFailureReason.RolledBack, transient: false, attempts: 1, diagnostics: [{ message: 'Root cause.' } as never] })).toBe('Root cause.');
    expect(confirmationFailureMessage({ attemptId: 'a', reason: OctopusImportConfirmationFailureReason.Interrupted, transient: true, attempts: 1 })).toMatch(/stopped before it finished/);
  });
});
