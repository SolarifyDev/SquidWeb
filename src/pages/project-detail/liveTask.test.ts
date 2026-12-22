import { describe, expect, it } from 'vitest';
import type { ServerTaskDetailsDto } from 'pages/apis/serverTask';
import { applyUpdate, hold, isStillChanging, type TaskUpdate } from './liveTask';

const step = (id: number, parentId: number | null, status = 1) => ({ id, parentId, name: `node ${id}`, nodeType: 1, status, startedAt: '2026-01-01T00:00:00Z', endedAt: null, sortOrder: id });
const line = (n: number, activityNodeId: number | null) => ({ id: n, sequenceNumber: n, category: 0, messageText: `line ${n}`, detail: null, source: null, occurredAt: `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`, activityNodeId });
const details = () => ({
  task: { id: 42, state: 'Executing', isImported: false },
  activityLogs: [{ ...step(1, null), logElements: [], children: [{ ...step(2, 1), logElements: [line(2, 2), line(1, 2)], children: [] }, { ...step(3, 1), logElements: [], children: [] }] }],
  lastSequenceNumber: 2,
}) as unknown as ServerTaskDetailsDto;
const root = (held: ReturnType<typeof hold>) => held.details.activityLogs[0];
const texts = (node: { logElements: { messageText: string }[] }) => node.logElements.map((l) => l.messageText);

describe('a task that is followed', () => {
  it('is held in the order it is shown, from the cursor the server gave', () => {
    const held = hold(details());

    expect(texts(root(held).children[0])).toEqual(['line 1', 'line 2']);
    expect(held.cursor).toBe(2);
    expect(hold({ ...details(), lastSequenceNumber: undefined }).cursor).toBe(0);
  });

  it('takes a changed step, a new one below another new one, and new lines at their steps', () => {
    const update = { state: { state: 'Success' }, steps: [step(2, 1, 2), step(4, 1), step(5, 4)], lines: [line(3, 2), line(4, 5), line(5, null)] } as unknown as TaskUpdate;
    const next = applyUpdate(hold(details()), update);

    expect(next.details.task).toMatchObject({ id: 42, state: 'Success', isImported: false });
    expect(root(next).children.map((c) => [c.id, c.status])).toEqual([[2, 2], [3, 1], [4, 1]]);
    expect(texts(root(next).children[0])).toEqual(['line 1', 'line 2', 'line 3']);
    expect(texts(root(next).children[2].children[0])).toEqual(['line 4']);
    expect(texts(root(next))).toEqual(['line 5']);
    expect(next.cursor).toBe(5);
  });

  it('leaves what did not change as it was, so it is not drawn again', () => {
    const held = hold(details());

    expect(root(applyUpdate(held, { lines: [line(3, 2)] } as TaskUpdate)).children[1]).toBe(root(held).children[1]);
    expect(applyUpdate(held, { state: { state: 'Paused' } }).details.activityLogs).toBe(held.details.activityLogs);
  });

  it('keeps a line until its step is seen, whether it names one or none', () => {
    const empty = hold({ ...details(), activityLogs: [], lastSequenceNumber: undefined });
    const early = applyUpdate(empty, { lines: [line(1, null), line(2, 9)] } as TaskUpdate);
    const later = applyUpdate(early, { steps: [step(1, null), step(9, 1)] } as TaskUpdate);

    expect(early.details.activityLogs).toEqual([]);
    expect(texts(root(later))).toEqual(['line 1']);
    expect(texts(root(later).children[0])).toEqual(['line 2']);
    expect(later.waiting).toEqual([]);
  });

  it('takes a line that was stored late once, and never a line twice', () => {
    const held = applyUpdate(hold(details()), { lines: [{ ...line(2, 2), id: 99 }, line(2, 2)] } as TaskUpdate);

    expect(root(held).children[0].logElements.map((l) => l.id)).toEqual([1, 2, 99]);
  });

  it('tells when a person was asked, took it on or answered', () => {
    const keys = [
      { id: 7, isPending: true, lastModifiedDate: 'a' }, { id: 7, isPending: true, lastModifiedDate: 'b' }, { id: 7, isPending: false, lastModifiedDate: 'c' },
    ].reduce((held, item) => [...held, applyUpdate(held.at(-1)!, { interruptions: [item] })], [hold(details())]).map((held) => held.interruptionsKey);

    expect(new Set(keys).size).toBe(4);
    expect(applyUpdate(hold(details()), {}).interruptionsKey).toBe('');
  });

  it.each([['Executing', false, true], ['Paused', false, true], ['Success', false, false], ['TimedOut', false, false], ['Executing', true, false]])('%s (imported: %s) is still changing: %s', (state, isImported, expected) => {
    expect(isStillChanging({ state, isImported } as never)).toBe(expected);
  });
});
