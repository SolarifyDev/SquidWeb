import { chronologicalLogs, earliestStart, elapsedSeconds, formatElapsed, interruptionButtonStyle, nodeTone, runningPaths, stepProgress, taskHeadline, taskTone } from './deploymentTaskModel';

describe('taskTone / taskHeadline', () => {
  it.each([
    ['Executing', false, 'running', 'Running'],
    ['Executing', true, 'paused', 'Waiting for someone to respond'],
    ['Suspended', false, 'paused', 'Waiting for someone to respond'],
    ['Paused', false, 'paused', 'Waiting for someone to respond'],
    ['Pending', false, 'queued', 'Queued'],
    ['Success', false, 'success', 'Succeeded'],
    ['Failed', false, 'failed', 'Failed'],
    ['TimedOut', false, 'failed', 'Timed out'],
    ['Cancelling', false, 'running', 'Cancelling'],
    ['Cancelled', false, 'cancelled', 'Cancelled'],
  ] as const)('%s (interruptions=%s) → %s "%s"', (state, pending, tone, headline) => {
    expect(taskTone(state, pending)).toBe(tone);
    expect(taskHeadline(taskTone(state, pending), state)).toBe(headline);
  });

  it('maps node statuses onto the shared tones', () => {
    expect(['Pending', 'Running', 'Success', 'Failed', 'Unknown'].map((status) => nodeTone(status as never))).toEqual(['queued', 'running', 'success', 'failed', 'unknown']);
  });
});

describe('formatElapsed', () => {
  it.each([
    [0, '0:00'],
    [7.9, '0:07'],
    [65, '1:05'],
    [3723, '1:02:03'],
    [-5, '0:00'],
  ])('%s s → %s', (seconds, expected) => {
    expect(formatElapsed(seconds)).toBe(expected);
  });
});

describe('elapsedSeconds', () => {
  const now = Date.parse('2026-11-29T10:00:30Z');

  it.each([
    ['2026-11-29T10:00:00Z', null, 30],
    ['2026-11-29T10:00:00Z', '2026-11-29T10:00:12Z', 12],
    [null, null, null],
    ['2026-11-29T10:00:00Z', '2026-11-29T09:00:00Z', null],
  ])('start=%s end=%s → %s', (start, end, expected) => {
    expect(elapsedSeconds(start, end, now)).toBe(expected);
  });
});

describe('stepProgress', () => {
  it('counts finished steps, failed included', () => {
    expect(stepProgress(['Success', 'Failed', 'Running', 'Pending'])).toEqual({ done: 2, total: 4, percent: 50 });
    expect(stepProgress([])).toEqual({ done: 0, total: 0, percent: 0 });
  });
});

describe('runningPaths', () => {
  it('returns the root→node path of every running node', () => {
    const tree = [{ id: 1, running: true, children: [{ id: 2, running: false, children: [] }, { id: 3, running: true, children: [{ id: 4, running: true, children: [] }] }] }];

    expect(runningPaths(tree, (node) => node.running)).toEqual([[1], [1, 3], [1, 3, 4]]);
  });
});

describe('interruptionButtonStyle', () => {
  it.each([
    ['Proceed', 'sq-btn sq-btn-primary'],
    ['Abort', 'sq-btn sq-btn-destructive'],
    [' retry ', 'sq-btn sq-btn-secondary'],
    ['Ignore', 'sq-btn sq-btn-neutral'],
    ['Something else', 'sq-btn sq-btn-secondary'],
  ])('%s → %s', (label, className) => {
    expect(interruptionButtonStyle(label).className).toBe(className);
  });

  it('explains what excluding a machine does', () => {
    expect(interruptionButtonStyle('Exclude machine').tooltip).toMatch(/Skip this machine/);
  });
});

describe('earliestStart', () => {
  it.each([
    [['2026-11-29T14:03:45Z', '2026-11-29T13:55:23Z'], '2026-11-29T13:55:23Z'],
    [[null, '2026-11-29T13:55:23Z'], '2026-11-29T13:55:23Z'],
    [['0001-01-01T00:00:00+00:00', '2026-11-29T13:55:23Z'], '2026-11-29T13:55:23Z'],
    [[null, undefined], null],
  ] as const)('%o → %s', (candidates, expected) => {
    expect(earliestStart(...candidates)).toBe(expected);
  });
});

describe('chronologicalLogs', () => {
  it('orders by time even when sequence numbers restarted after a resume', () => {
    const logs = [
      { id: 6, sequenceNumber: 2, occurredAt: '2026-11-29T14:03:43.857Z', messageText: 'resolved' },
      { id: 7, sequenceNumber: 3, occurredAt: '2026-11-29T14:03:43.864Z', messageText: 'completed' },
      { id: 3, sequenceNumber: 3, occurredAt: '2026-11-29T13:55:23.925Z', messageText: 'waiting' },
    ];

    expect(chronologicalLogs(logs).map((log) => log.messageText)).toEqual(['waiting', 'resolved', 'completed']);
  });
});
