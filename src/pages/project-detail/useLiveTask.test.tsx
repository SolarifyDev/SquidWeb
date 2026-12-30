import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getServerTaskDetails, type ServerTaskDetailsDto } from 'pages/apis/serverTask';
import { followLive, pause, type FollowLiveRequest, type LiveOutcome } from 'utils/followLive';
import { ASK_MS as POLL_INTERVAL_MS, HIDDEN_MS, RETRY_STREAM_MS } from 'utils/followWork';
import { ApiError } from 'utils/request';
import { hold } from './liveTask';
import { useLiveTask, type FirstRead } from './useLiveTask';

vi.mock('pages/apis/serverTask', () => ({ getServerTaskDetails: vi.fn(), serverTaskEventsPath: (id: number) => `/v2/tasks/${id}/events` }));
vi.mock('utils/followLive', () => ({ followLive: vi.fn(), pause: vi.fn() }));

const step = { id: 1, parentId: null, name: 'Task', nodeType: 0, status: 1, startedAt: null, endedAt: null, sortOrder: 0 };
const line = (n: number) => ({ id: n, sequenceNumber: n, category: 0, messageText: `line ${n}`, detail: null, source: null, occurredAt: `2026-01-01T00:00:0${n}Z`, activityNodeId: 1 });
const details = (state: string, last: number, more: object = {}) => ({
  task: { id: 42, state, isImported: false, ...more },
  activityLogs: [{ ...step, children: [], logElements: Array.from({ length: last }, (_, i) => line(i + 1)) }],
  lastSequenceNumber: last || undefined,
}) as unknown as ServerTaskDetailsDto;

/** With the task's own node ended too: nothing more comes. */
const ended = (state: string, last: number) => {
  const read = details(state, last);
  return { ...read, activityLogs: [{ ...read.activityLogs[0], status: 2 }] };
};

/** As a read answers it: only the last line of the step. */
const cut = (state: string, last: number) => {
  const read = details(state, last);
  return { ...read, activityLogs: [{ ...read.activityLogs[0], logElements: [line(last)] }] } as unknown as ServerTaskDetailsDto;
};

/** The streams the page opened; each stays open until the test ends it or the page leaves. */
let streams: { request: FollowLiveRequest; end: (outcome: LiveOutcome) => void }[];
const texts = (held: { details: ServerTaskDetailsDto } | null) => held?.details.activityLogs[0].logElements.map((l) => l.messageText);
const follow = (onLoadFailed = vi.fn(), tail = 50, first: FirstRead | null = null) =>
  renderHook((props: { tail: number }) => useLiveTask(42, { verbose: false, tail: props.tail }, first, onLoadFailed), { initialProps: { tail } });
const opened = async (count: number) => { await waitFor(() => expect(streams).toHaveLength(count)); return streams[count - 1]; };
const send = (stream: { request: FollowLiveRequest }, name: 'snapshot' | 'change' | 'finished', data: object) => act(async () => stream.request.onEvent(name, data));
const hide = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
};

describe('useLiveTask', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    streams = [];
    vi.mocked(getServerTaskDetails).mockResolvedValue(details('Executing', 2));
    vi.mocked(pause).mockImplementation((_, signal) => new Promise((resolve) => signal.addEventListener('abort', () => resolve())));
    vi.mocked(followLive).mockImplementation((request) => new Promise((resolve) => {
      streams.push({ request, end: resolve });
      request.signal.addEventListener('abort', () => resolve('aborted'));
    }));
  });

  afterEach(() => {
    hide(false);
    vi.useRealTimers();
  });

  it('reads the task once and then lives on its stream alone', async () => {
    const { result } = follow();
    const stream = await opened(1);

    await send(stream, 'snapshot', { resumed: true, state: { state: 'Executing' } });
    await send(stream, 'change', { lines: [line(3)] });
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5); });
    await send(stream, 'finished', { state: { state: 'Success' } });
    await act(async () => stream.end('finished'));

    expect(stream.request).toMatchObject({ path: '/v2/tasks/42/events', after: 2 });
    expect(texts(result.current.held)).toEqual(['line 1', 'line 2', 'line 3']);
    expect(result.current.held?.details.task.state).toBe('Success');
    expect(getServerTaskDetails).toHaveBeenCalledTimes(1);
    expect(streams).toHaveLength(1);
  });

  it('goes on from a task that came with something else, and reads it only when more lines are asked for', async () => {
    const { result, rerender } = follow(vi.fn(), 50, { params: { verbose: false, tail: 50 }, held: hold(details('Executing', 7)) });
    const stream = await opened(1);

    expect(stream.request.after).toBe(7);
    expect(getServerTaskDetails).not.toHaveBeenCalled();
    await send(stream, 'change', { lines: [line(8)] });
    expect(texts(result.current.held)).toContain('line 8');

    rerender({ tail: 200 });
    await opened(2);
    expect(vi.mocked(getServerTaskDetails).mock.calls).toEqual([[42, { verbose: false, tail: 200 }]]);
  });

  it.each([['finished', ended('Success', 2)], ['imported', details('Executing', 2, { isImported: true })]])('opens no stream for a task that is %s', async (_, task) => {
    vi.mocked(getServerTaskDetails).mockResolvedValue(task);
    const { result } = follow();

    await waitFor(() => expect(result.current.held).not.toBeNull());
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2); });
    expect(streams).toHaveLength(0);
    expect(getServerTaskDetails).toHaveBeenCalledTimes(1);
  });

  it('asks every three seconds as before while no stream has spoken, and stops when the task is over', async () => {
    const { result } = follow();
    await opened(1);

    vi.mocked(getServerTaskDetails).mockResolvedValue(ended('Success', 4));
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS); });
    expect(texts(result.current.held)).toHaveLength(4);

    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3); });
    expect(getServerTaskDetails).toHaveBeenCalledTimes(2);
    expect(streams).toHaveLength(1);
  });

  it.each([[false], [true]])('goes on asking when there is no stream (it had spoken before: %s)', async (hadSpoken) => {
    const { result } = follow();
    const stream = await opened(1);
    if (hadSpoken) await send(stream, 'snapshot', { resumed: true });

    await act(async () => stream.end('unavailable'));
    expect(result.current.connection).toBe('asking');

    vi.mocked(getServerTaskDetails).mockResolvedValue(cut('Executing', 3));
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS); });
    expect(texts(result.current.held)).toEqual(['line 1', 'line 2', 'line 3']);
    expect(getServerTaskDetails).toHaveBeenCalledTimes(2);
  });

  it.each([['from the first read on', false], ['found out while it is followed', true]])('stays on the stream for the last line, written after the final state (%s)', async (_, isFollowed) => {
    if (!isFollowed) vi.mocked(getServerTaskDetails).mockResolvedValue(details('Failed', 2));
    const { result } = follow();
    const stream = await opened(1);
    if (isFollowed) await send(stream, 'change', { state: { state: 'Failed' } });

    await send(stream, 'finished', { lines: [line(3)] });
    await act(async () => stream.end('finished'));

    expect(texts(result.current.held)).toContain('line 3');
    expect(streams).toHaveLength(1);
  });

  it('reads once more after the final state when there is no stream, for the last line', async () => {
    const { result } = follow();
    await act(async () => (await opened(1)).end('unavailable'));

    vi.mocked(getServerTaskDetails).mockResolvedValueOnce(details('Failed', 2)).mockResolvedValue(details('Failed', 3));
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5); });

    expect(texts(result.current.held)).toContain('line 3');
    expect(getServerTaskDetails).toHaveBeenCalledTimes(3);
  });

  it('tries the stream again after about a minute, and goes on from what was read meanwhile', async () => {
    vi.mocked(pause).mockImplementation((ms, signal) => new Promise((resolve) => { setTimeout(resolve, ms); signal.addEventListener('abort', () => resolve()); }));
    const { result } = follow();
    await act(async () => (await opened(1)).end('unavailable'));
    vi.mocked(getServerTaskDetails).mockResolvedValue(details('Executing', 5));

    await act(async () => { await vi.advanceTimersByTimeAsync(RETRY_STREAM_MS * 0.7); });
    expect(streams).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(RETRY_STREAM_MS * 0.6); });

    const again = await opened(2);
    expect(again.request.after).toBe(5);
    await send(again, 'snapshot', { resumed: true });
    expect(result.current.connection).toBe('live');
    const reads = vi.mocked(getServerTaskDetails).mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5); });
    expect(getServerTaskDetails).toHaveBeenCalledTimes(reads);
  });

  it('goes on asking after an answer that failed', async () => {
    const { result } = follow();
    const stream = await opened(1);
    await act(async () => stream.end('unavailable'));

    vi.mocked(getServerTaskDetails).mockRejectedValueOnce(new ApiError('busy', 503)).mockResolvedValue(details('Executing', 5));
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2); });

    expect(texts(result.current.held)).toHaveLength(5);
    expect(result.current.connection).toBe('asking');
  });

  it('drops an answer that was on its way when the stream took over', async () => {
    const { result } = follow();
    const stream = await opened(1);
    let answer!: (value: ServerTaskDetailsDto) => void;
    vi.mocked(getServerTaskDetails).mockReturnValue(new Promise((resolve) => { answer = resolve; }));

    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS); });
    await send(stream, 'snapshot', { resumed: true, state: { state: 'Paused' }, lines: [line(3)] });
    await act(async () => answer(details('Executing', 2)));

    expect(texts(result.current.held)).toHaveLength(3);
    expect(result.current.held?.details.task.state).toBe('Paused');
  });

  it('shows a broken stream only when it had been live', async () => {
    const { result } = follow();
    const stream = await opened(1);

    act(() => stream.request.onLost!());
    expect(result.current.connection).toBe('live');
    await send(stream, 'snapshot', { resumed: true });
    act(() => stream.request.onLost!());
    expect(result.current.connection).toBe('reconnecting');
    await send(stream, 'snapshot', { resumed: true });
    expect(result.current.connection).toBe('live');
  });

  it('starts over when the server cannot go on from what is held', async () => {
    const { result } = follow();
    const stream = await opened(1);
    vi.mocked(getServerTaskDetails).mockResolvedValue(details('Executing', 1));

    await send(stream, 'snapshot', { resumed: false, lines: [line(9)] });

    expect((await opened(2)).request.after).toBe(1);
    expect(texts(result.current.held)).toEqual(['line 1']);
  });

  it('tries again when the task cannot be read while starting over', async () => {
    vi.mocked(pause).mockImplementation((_, signal) => (signal.aborted ? Promise.resolve() : new Promise((resolve) => { setTimeout(resolve, POLL_INTERVAL_MS); })));
    const onLoadFailed = vi.fn();
    const { result } = follow(onLoadFailed);
    const stream = await opened(1);
    vi.mocked(getServerTaskDetails).mockRejectedValueOnce(new ApiError('busy', 503)).mockResolvedValue(details('Executing', 1));

    await send(stream, 'snapshot', { resumed: false });
    expect(result.current.connection).toBe('reconnecting');
    expect(texts(result.current.held)).toHaveLength(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS); });

    expect((await opened(2)).request.after).toBe(1);
    expect(texts(result.current.held)).toEqual(['line 1']);
    expect(onLoadFailed).not.toHaveBeenCalled();
  });

  it.each([['the stream goes', false], ['it starts over', true]])('stops and says so when the task may not be read any more, found out as %s', async (_, startsOver) => {
    const { result } = follow();
    const stream = await opened(1);
    await send(stream, 'snapshot', { resumed: true });
    vi.mocked(getServerTaskDetails).mockRejectedValue(new ApiError('no', 403));

    if (startsOver) await send(stream, 'snapshot', { resumed: false });
    else await act(async () => stream.end('unavailable'));
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5); });

    expect(result.current.connection).toBe('refused');
    expect(texts(result.current.held)).toHaveLength(2);
    expect(getServerTaskDetails).toHaveBeenCalledTimes(2);
    expect(streams).toHaveLength(1);
  });

  it('gives the connection back when out of sight for a while, and goes on from there without reading again', async () => {
    follow();
    const stream = await opened(1);
    await send(stream, 'change', { lines: [line(3)] });

    act(() => hide(true));
    await act(async () => { await vi.advanceTimersByTimeAsync(HIDDEN_MS - 100); });
    expect(stream.request.signal.aborted).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(stream.request.signal.aborted).toBe(true);

    act(() => hide(false));
    expect((await opened(2)).request.after).toBe(3);
    expect(getServerTaskDetails).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['left', (page: ReturnType<typeof follow>) => page.unmount()],
    ['out of sight', () => hide(true)],
  ])('opens no stream when the page was %s before the first read was answered', async (_, go) => {
    let answer: (value: ServerTaskDetailsDto) => void = () => {};
    vi.mocked(getServerTaskDetails).mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const page = follow();

    go(page);
    await act(async () => { await vi.advanceTimersByTimeAsync(HIDDEN_MS); });
    await act(async () => answer(details('Executing', 2)));
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3); });

    expect(streams).toEqual([]);
    expect(getServerTaskDetails).toHaveBeenCalledTimes(1);
  });

  it('reads now when asked to, and the stream goes on from that answer', async () => {
    const { result } = follow();
    await opened(1);
    await send(streams[0], 'change', { lines: [line(3)] });
    vi.mocked(getServerTaskDetails).mockResolvedValue(cut('Cancelling', 4));

    await act(async () => { expect((await result.current.refresh())?.task.state).toBe('Cancelling'); });

    expect(result.current.held?.details.task.state).toBe('Cancelling');
    expect(texts(result.current.held)).toEqual(['line 1', 'line 2', 'line 3', 'line 4']);
    expect((await opened(2)).request.after).toBe(4);
    expect(streams[0].request.signal.aborted).toBe(true);
    expect(getServerTaskDetails).toHaveBeenCalledTimes(2);
  });

  it('holds no more than the last lines of each step for a page that shows no more', async () => {
    const { result } = renderHook(() => useLiveTask(42, { tail: 2 }, null, vi.fn(), { keepsOnlyTail: true }));
    const stream = await opened(1);

    await send(stream, 'change', { lines: [line(3), line(4)] });
    expect(texts(result.current.held)).toEqual(['line 3', 'line 4']);
    const { activityLogs } = result.current.held!.details;
    await send(stream, 'change', { state: { state: 'Paused' } });
    expect(result.current.held!.details.activityLogs).toBe(activityLogs);
  });

  it('reads again for another number of lines, and leaves with the page', async () => {
    const { rerender, unmount } = follow();
    await opened(1);

    rerender({ tail: 200 });
    const second = await opened(2);
    expect(getServerTaskDetails).toHaveBeenLastCalledWith(42, { verbose: false, tail: 200 });
    expect(streams[0].request.signal.aborted).toBe(true);

    unmount();
    expect(second.request.signal.aborted).toBe(true);
  });

  it.each([['refused', new ApiError('no', 403), 1], ['not answered', new Error('network'), 3]])('tells once when the first read is %s, and asks again only if that may help', async (_, failure, reads) => {
    vi.mocked(pause).mockImplementation((_ms, signal) => (signal.aborted ? Promise.resolve() : new Promise((resolve) => { setTimeout(resolve, POLL_INTERVAL_MS); })));
    vi.mocked(getServerTaskDetails).mockRejectedValue(failure);
    const onLoadFailed = vi.fn();
    follow(onLoadFailed);

    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 2 + 100); });

    expect(onLoadFailed).toHaveBeenCalledTimes(1);
    expect(getServerTaskDetails).toHaveBeenCalledTimes(reads);
    expect(streams).toHaveLength(0);
  });
});
