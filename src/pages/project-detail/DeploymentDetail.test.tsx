import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDeployment, type DeploymentDto } from 'pages/apis/deployment';
import { getServerTaskDetails, getServerTaskInterruptions, type ServerTaskDetailsDto } from 'pages/apis/serverTask';
import { followLive, type FollowLiveRequest } from 'utils/followLive';
import DeploymentDetail from './DeploymentDetail';

vi.mock('pages/apis/deployment', () => ({ getDeployment: vi.fn() }));
vi.mock('pages/apis/project', () => ({ getProjects: vi.fn().mockResolvedValue({ projects: [] }) }));
vi.mock('pages/apis/environment', () => ({ getEnvironments: vi.fn().mockResolvedValue({ environments: [] }) }));
vi.mock('pages/apis/release', () => ({ getReleases: vi.fn().mockResolvedValue({ releases: [] }) }));
vi.mock('pages/apis/channel', () => ({ getChannels: vi.fn().mockResolvedValue({ channels: [] }) }));
vi.mock('pages/apis/lifecycle', () => ({ getLifecycles: vi.fn().mockResolvedValue({ lifecycles: [] }) }));
vi.mock('pages/apis/team', () => ({ getTeams: vi.fn().mockResolvedValue({ teams: [] }) }));
vi.mock('utils/followLive', () => ({ followLive: vi.fn(() => new Promise(() => {})), pause: vi.fn() }));
vi.mock('utils/auth', () => ({ getAuthUser: () => null }));
vi.mock('pages/apis/serverTask', async importOriginal => {
  const actual = await importOriginal<typeof import('pages/apis/serverTask')>();
  return {
    ...actual,
    cancelServerTask: vi.fn(),
    getServerTaskDetails: vi.fn(),
    getServerTaskInterruptions: vi.fn().mockResolvedValue({ interruptions: [] }),
    submitInterruption: vi.fn(),
    takeInterruptionResponsibility: vi.fn(),
  };
});

const POLL_INTERVAL_MS = 3000;

const details = (state: string, isImported: boolean, hasPendingInterruptions = false): ServerTaskDetailsDto => ({
  task: {
    id: 42,
    name: 'Deploy',
    description: 'Deploy',
    state,
    hasPendingInterruptions,
    queueTime: '2026-01-01T00:00:00Z',
    startTime: '2026-01-01T00:00:00Z',
    completedTime: null,
    lastModified: '2026-01-01T00:00:00Z',
    errorMessage: null,
    hasWarningsOrErrors: false,
    spaceId: 1,
    projectId: 1,
    environmentId: 1,
    durationSeconds: 0,
    isImported,
  },
  activityLogs: [],
  physicalLogSize: 0,
} as unknown as ServerTaskDetailsDto);

const renderPage = () => render(
  <MemoryRouter initialEntries={['/Spaces-1/projects/app/releases/1.0.0/deployments/7']}>
    <Routes>
      <Route path="/:spaceId/projects/:projectName/releases/:version/deployments/:deploymentId" element={<DeploymentDetail />} />
    </Routes>
  </MemoryRouter>,
);

const pollIntervals = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter(call => call[1] === POLL_INTERVAL_MS);

describe('DeploymentDetail', () => {
  let setIntervalSpy: { mock: { calls: unknown[][] }; mockRestore: () => void };

  beforeEach(() => {
    vi.clearAllMocks();
    setIntervalSpy = vi.spyOn(window, 'setInterval');
  });

  afterEach(() => {
    setIntervalSpy.mockRestore();
  });

  it.each([
    // state, isImported, cancel shown, polls, loads interruptions
    ['Executing', false, true, true, false],
    ['Executing', true, false, false, false],
    ['Paused', false, true, true, true],
    ['Paused', true, false, false, false],
  ])('state=%s isImported=%s: cancel=%s polls=%s interruptions=%s', async (state, isImported, cancel, polls, interruptions) => {
    const task = details(state, isImported);
    vi.mocked(getDeployment).mockResolvedValue({
      deployment: { id: 7, taskId: 42, projectId: 1, releaseId: 1, environmentId: 1 } as unknown as DeploymentDto,
      taskDetails: task,
    });
    vi.mocked(getServerTaskDetails).mockResolvedValue(task);

    renderPage();

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Imported from Octopus (read-only)') !== null).toBe(isImported));

    expect(screen.queryByRole('button', { name: 'Cancel' }) !== null).toBe(cancel);
    expect(pollIntervals(setIntervalSpy).length > 0).toBe(polls);
    expect(vi.mocked(getServerTaskInterruptions).mock.calls.length > 0).toBe(interruptions);
  });

  it('does not read the log again when the deployment already came with it', async () => {
    vi.mocked(getDeployment).mockResolvedValue({
      deployment: { id: 7, taskId: 42, projectId: 1, releaseId: 1, environmentId: 1 } as unknown as DeploymentDto,
      taskDetails: details('Success', false),
    });

    renderPage();

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(getServerTaskDetails).not.toHaveBeenCalled();
  });

  it('reads the log itself when the deployment came without it', async () => {
    vi.mocked(getDeployment).mockResolvedValue({ deployment: { id: 7, taskId: 42, projectId: 1, releaseId: 1, environmentId: 1 } as unknown as DeploymentDto, taskDetails: null });
    vi.mocked(getServerTaskDetails).mockResolvedValue(details('Success', false));

    renderPage();

    await waitFor(() => expect(vi.mocked(getServerTaskDetails).mock.calls).toEqual([[42, { verbose: false, tail: 50 }]]));
  });

  it('keeps polling while the task waits at an interruption so a response made elsewhere shows up', async () => {
    const task = details('Executing', false, true);
    vi.mocked(getDeployment).mockResolvedValue({
      deployment: { id: 7, taskId: 42, projectId: 1, releaseId: 1, environmentId: 1 } as unknown as DeploymentDto,
      taskDetails: task,
    });
    vi.mocked(getServerTaskDetails).mockResolvedValue(task);

    renderPage();

    await waitFor(() => expect(getServerTaskInterruptions).toHaveBeenCalled());
    expect(pollIntervals(setIntervalSpy).length > 0).toBe(true);
  });

  describe('while its stream is open', () => {
    const step = (id: number, parentId: number | null, name: string, status = 1) => ({ id, parentId, name, nodeType: parentId == null ? 0 : 1, status, startedAt: '2026-01-01T00:00:00Z', endedAt: null, sortOrder: id });
    const line = (n: number, activityNodeId: number) => ({ id: n, sequenceNumber: n, category: 0, messageText: `line ${n}`, detail: null, source: null, occurredAt: '2026-01-01T00:00:00Z', activityNodeId });
    let stream: FollowLiveRequest;

    // The test page has no size: an observer would never say that a line is in sight.
    beforeEach(() => { vi.stubGlobal('IntersectionObserver', undefined); });
    afterEach(() => { vi.unstubAllGlobals(); });

    const send = (data: object) => act(async () => stream.onEvent('change', data));
    const openPage = async () => {
      const task = { ...details('Executing', false), activityLogs: [{ ...step(1, null, 'Task'), logElements: [], children: [{ ...step(2, 1, 'Build'), logElements: [line(1, 2)], children: [] }] }], lastSequenceNumber: 1 } as unknown as ServerTaskDetailsDto;
      vi.mocked(getDeployment).mockResolvedValue({ deployment: { id: 7, taskId: 42, projectId: 1, releaseId: 1, environmentId: 1 } as unknown as DeploymentDto, taskDetails: task });
      vi.mocked(getServerTaskDetails).mockResolvedValue(task);
      vi.mocked(followLive).mockImplementation((request) => { stream = request; return new Promise(() => {}); });
      renderPage();
      await waitFor(() => expect(followLive).toHaveBeenCalled());
      await screen.findByText('line 1');
    };

    it('shows lines, steps and the end as they come, and says them to a screen reader', async () => {
      await openPage();
      expect(screen.getByRole('status').textContent).toBe('Running, Step 2: Build');

      await send({ steps: [step(2, 1, 'Build', 2), step(3, 1, 'Ship')], lines: [line(2, 3)] });
      expect(screen.getByText('line 2')).toBeTruthy();
      expect(screen.getByRole('status').textContent).toBe('Running, Step 3: Ship');

      await send({ state: { state: 'Success' }, steps: [step(3, 1, 'Ship', 2)] });
      expect(screen.getByRole('status').textContent).toBe('Succeeded');
      expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    });

    it('leaves the steps a person closed closed, and opens a new one', async () => {
      await openPage();
      fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
      expect(screen.queryByText('line 1')).toBeNull();

      await send({ lines: [line(2, 2)] });
      expect(screen.queryByText('line 2')).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: /Deploy app/, expanded: false }));
      await send({ steps: [step(3, 1, 'Ship')], lines: [line(3, 3)] });
      expect(screen.queryByText('line 1')).toBeNull();
      expect(screen.getByText('line 3')).toBeTruthy();
    });

    it('loads the question again when someone else takes it on', async () => {
      await openPage();
      const asked = { id: 5, isPending: true };

      await send({ state: { state: 'Paused', hasPendingInterruptions: true }, interruptions: [{ ...asked, lastModifiedDate: 'a' }] });
      expect(getServerTaskInterruptions).toHaveBeenCalledTimes(1);
      await send({ interruptions: [{ ...asked, lastModifiedDate: 'b' }] });
      expect(getServerTaskInterruptions).toHaveBeenCalledTimes(2);
    });

    it('says quietly that it is reconnecting', async () => {
      await openPage();
      await send({});
      expect(screen.queryByText('Reconnecting…')).toBeNull();

      act(() => stream.onLost!());
      expect(screen.getByText('Reconnecting…')).toBeTruthy();
    });
  });
});
